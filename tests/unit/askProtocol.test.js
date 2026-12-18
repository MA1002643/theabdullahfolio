import { describe, expect, it } from 'vitest';

import { EVENT_TYPES, createEventDecoder, encodeEvent } from '@/lib/ask/protocol';

// The Ask wire-format VALIDATOR, at its exact boundaries (issue #92 L10).
// The fast-check property suite round-trips well-formed events, so it can
// never visit the rejection edges; the 2026-12 nightly Stryker run showed
// that as ~60 surviving mutants in src/lib/ask/protocol.js — every length
// cap, type guard and default could be flipped without a test noticing.
// Each case here pins one of those boundaries: the longest accepted value
// sits right beside the shortest rejected one, so an off-by-one mutant
// (`<=` → `<`), a deleted guard or an emptied default dies.
//
// Everything goes through the real decoder — `toEvent` is deliberately not
// exported — so these are also end-to-end over one line of the stream.

/** Decode exactly one wire line carrying `value`. */
const decode = (value) => createEventDecoder().push(`${JSON.stringify(value)}\n`);

/** The single event `value` decodes to, or null when it is dropped. */
const one = (value) => {
  const events = decode(value);
  expect(events.length).toBeLessThanOrEqual(1);
  return events[0] ?? null;
};

describe('the event-type registry', () => {
  it('names exactly the ten wire events', () => {
    // Deep equality over the exact strings: a mutant that blanks or drops a
    // member would otherwise be invisible (nothing else enumerates the set).
    expect([...EVENT_TYPES].sort()).toEqual(
      ['cite', 'done', 'error', 'fit-row', 'followups', 'meta', 'retract', 'source', 'step', 'text'].sort(),
    );
  });
});

describe('non-events are dropped, not thrown', () => {
  it.each([null, 7, 'text', true, ['type', 'text'], { type: 'unknown' }, {}])(
    'drops %j',
    (value) => {
      expect(decode(value)).toEqual([]);
    },
  );
});

describe('text and cite', () => {
  it('accepts text at the 4000-character cap and drops 4001', () => {
    const max = 'a'.repeat(4000);
    expect(one({ type: 'text', text: max })).toEqual({ type: 'text', text: max });
    expect(one({ type: 'text', text: `${max}a` })).toBeNull();
    expect(one({ type: 'text', text: 42 })).toBeNull();
  });

  it('accepts a cite id at the 64-character cap, drops 65 and the empty id', () => {
    const max = 'i'.repeat(64);
    expect(one({ type: 'cite', id: max })).toEqual({ type: 'cite', id: max });
    expect(one({ type: 'cite', id: `${max}i` })).toBeNull();
    // `str` returns the empty string (it IS a string under the cap), but the
    // cite guard is truthiness, so '' is dropped.
    expect(one({ type: 'cite', id: '' })).toBeNull();
  });
});

describe('source', () => {
  const ok = { type: 'source', id: 'P2', kind: 'project', href: '/projects/afaaqx' };

  it('requires id, href and kind together, at their caps', () => {
    expect(one(ok)).toEqual(ok);
    expect(one({ ...ok, id: 'i'.repeat(65) })).toBeNull();
    expect(one({ ...ok, href: 'h'.repeat(201) })).toBeNull();
    expect(one({ ...ok, kind: 'k'.repeat(17) })).toBeNull();
    expect(one({ ...ok, href: `/${'h'.repeat(199)}` })).toMatchObject({ href: `/${'h'.repeat(199)}` });
    expect(one({ ...ok, kind: 'k'.repeat(16) })).toMatchObject({ kind: 'k'.repeat(16) });
  });

  it('carries a label only when it is a string within 160 characters', () => {
    const label = 'l'.repeat(160);
    expect(one({ ...ok, label })).toEqual({ ...ok, label });
    expect(one({ ...ok, label: `${label}l` })).toEqual(ok);
    expect(one({ ...ok, label: 7 })).toEqual(ok);
    expect(one(ok)).not.toHaveProperty('label');
  });
});

describe('step', () => {
  const ok = { type: 'step', id: 't1', tool: 'get_github_activity', status: 'running' };

  it('requires id ≤ 80, tool ≤ 40 and a known status', () => {
    expect(one(ok)).toEqual(ok);
    expect(one({ ...ok, id: 'i'.repeat(80) })).toMatchObject({ id: 'i'.repeat(80) });
    expect(one({ ...ok, id: 'i'.repeat(81) })).toBeNull();
    expect(one({ ...ok, tool: 't'.repeat(40) })).toMatchObject({ tool: 't'.repeat(40) });
    expect(one({ ...ok, tool: 't'.repeat(41) })).toBeNull();
    expect(one({ ...ok, status: 'paused' })).toBeNull();
    expect(one({ ...ok, status: 'done' })).toMatchObject({ status: 'done' });
    expect(one({ ...ok, status: 'failed' })).toMatchObject({ status: 'failed' });
  });

  it('attaches data only for a plain object', () => {
    expect(one({ ...ok, data: ['a'] })).toEqual(ok);
    expect(one({ ...ok, data: 'flat' })).toEqual(ok);
    expect(one({ ...ok, data: null })).toEqual(ok);
    // An empty record is still a record: the panel renders no rows from it,
    // but the shape survives the wire.
    expect(one({ ...ok, data: {} })).toEqual({ ...ok, data: {} });
  });

  it('keeps numbers, booleans, strings ≤ 120 and short string lists — nothing else', () => {
    const data = {
      commits: 12,
      live: false,
      note: 'n'.repeat(120),
      tooLong: 'n'.repeat(121),
      nan: Number.NaN,
      nested: { a: 1 },
      langs: ['JS', '', 'x'.repeat(80), 'x'.repeat(81), { no: true }],
    };
    expect(one({ ...ok, data }).data).toEqual({
      commits: 12,
      live: false,
      note: 'n'.repeat(120),
      // '' and over-80 entries filtered; non-strings filtered.
      langs: ['JS', 'x'.repeat(80)],
    });
  });

  it('keeps at most 16 data keys and 5 items per string list', () => {
    const wide = Object.fromEntries(Array.from({ length: 17 }, (_, i) => [`k${String(i).padStart(2, '0')}`, i]));
    expect(Object.keys(one({ ...ok, data: wide }).data)).toHaveLength(16);
    const list = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(one({ ...ok, data: { list } }).data.list).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});

describe('followups', () => {
  it('coerces a missing or malformed list to [] and trims to 3 × 120', () => {
    expect(one({ type: 'followups' })).toEqual({ type: 'followups', questions: [] });
    expect(one({ type: 'followups', questions: 'one?' })).toEqual({ type: 'followups', questions: [] });
    const q = 'q'.repeat(120);
    expect(one({ type: 'followups', questions: [q, '', `${q}q`, 7, 'ok', 'spill'] })).toEqual({
      type: 'followups',
      questions: [q, 'ok', 'spill'],
    });
  });
});

describe('meta', () => {
  it('defaults facts to 0 and model to the empty string', () => {
    expect(one({ type: 'meta', facts: 42, model: 'anthropic/claude-haiku-5.5' })).toEqual({
      type: 'meta',
      facts: 42,
      model: 'anthropic/claude-haiku-5.5',
    });
    expect(one({ type: 'meta', facts: Number.NaN, model: 'm'.repeat(81) })).toEqual({
      type: 'meta',
      facts: 0,
      model: '',
    });
    expect(one({ type: 'meta' })).toEqual({ type: 'meta', facts: 0, model: '' });
  });
});

describe('fit-row', () => {
  const row = { requirement: 'Ships tested code', verdict: 'strong', evidence: 'e', sources: ['P2'] };

  it('requires a requirement ≤ 200 and a known verdict', () => {
    expect(one({ type: 'fit-row', row })).toEqual({ type: 'fit-row', row });
    expect(one({ type: 'fit-row' })).toBeNull();
    expect(one({ type: 'fit-row', row: { ...row, requirement: 'r'.repeat(201) } })).toBeNull();
    expect(
      one({ type: 'fit-row', row: { ...row, requirement: 'r'.repeat(200) } }).row.requirement,
    ).toBe('r'.repeat(200));
    expect(one({ type: 'fit-row', row: { ...row, verdict: 'maybe' } })).toBeNull();
    for (const verdict of ['partial', 'gap']) {
      expect(one({ type: 'fit-row', row: { ...row, verdict } }).row.verdict).toBe(verdict);
    }
  });

  it('defaults evidence to "" past 400 characters and trims sources to 3 × 64', () => {
    const r = one({
      type: 'fit-row',
      row: { ...row, evidence: 'e'.repeat(401), sources: ['s'.repeat(64), 's'.repeat(65), '', 'b', 'c', 'd'] },
    }).row;
    expect(r.evidence).toBe('');
    expect(r.sources).toEqual(['s'.repeat(64), 'b', 'c']);
    expect(one({ type: 'fit-row', row: { ...row, evidence: 'e'.repeat(400) } }).row.evidence).toBe('e'.repeat(400));
    expect(one({ type: 'fit-row', row: { requirement: 'r', verdict: 'gap' } }).row).toEqual({
      requirement: 'r',
      verdict: 'gap',
      evidence: '',
      sources: [],
    });
  });
});

describe('done and error', () => {
  it('carries ms and steps only as finite numbers — 0 included', () => {
    expect(one({ type: 'done', ms: 0, steps: 0 })).toEqual({ type: 'done', ms: 0, steps: 0 });
    expect(one({ type: 'done', ms: Number.POSITIVE_INFINITY, steps: '2' })).toEqual({ type: 'done' });
    expect(one({ type: 'done' })).toEqual({ type: 'done' });
  });

  it('falls back to the "failed" code past 40 characters or off-type', () => {
    expect(one({ type: 'error', code: 'budget' })).toEqual({ type: 'error', code: 'budget' });
    expect(one({ type: 'error', code: 'c'.repeat(40) })).toEqual({ type: 'error', code: 'c'.repeat(40) });
    expect(one({ type: 'error', code: 'c'.repeat(41) })).toEqual({ type: 'error', code: 'failed' });
    expect(one({ type: 'error' })).toEqual({ type: 'error', code: 'failed' });
  });
});

describe('the stream around the validator', () => {
  it('skips a malformed line and decodes its neighbours', () => {
    const d = createEventDecoder();
    const events = d.push(`${encodeEvent({ type: 'retract' })}{nope\n${encodeEvent({ type: 'done' })}`);
    expect(events).toEqual([{ type: 'retract' }, { type: 'done' }]);
  });

  it('flushes a final line that never got its newline', () => {
    const d = createEventDecoder();
    expect(d.push('{"type":"retract"}')).toEqual([]);
    expect(d.end()).toEqual([{ type: 'retract' }]);
  });
});
