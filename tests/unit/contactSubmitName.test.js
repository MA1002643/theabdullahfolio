import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// WCAG 2.5.3 (label in name) on the contact submit button, for every locale.
//
// The button's visible text (`submit.label`, rendered by SliceLabel) and its
// accessible name (`submit.ariaLabel`) are two different catalogue strings,
// and axe 4.14 counts the aria-hidden slice text as the visible label — so
// the name must contain the visible text as one contiguous run, punctuation
// aside, or the button fails the scan. CI's axe layer only renders Arabic and
// Japanese; this test holds the rule in all twenty catalogues (the /ja defect
// it encodes shipped exactly because the other eighteen were never scanned —
// PR #229, 2026-12-11, defects table).

const MESSAGES_DIR = join(process.cwd(), 'messages');

// Mirror axe's text sanitisation closely enough for this one check: lowercase,
// then drop punctuation and symbols (the label's "!" and "¡" must not count).
function normalise(text) {
  return [...text.toLowerCase()].filter((ch) => !/[\p{P}\p{S}]/u.test(ch)).join('').trim();
}

// `en-XA` is the generated pseudo-locale: gitignored, present locally but not
// in CI, and including it would make the collected test count differ between
// the two (the published vitest-cases.json figure must be machine-independent).
const locales = readdirSync(MESSAGES_DIR, { withFileTypes: true })
  .filter((e) => e.isDirectory() && e.name !== '_notes' && e.name !== 'en-XA')
  .map((e) => e.name)
  .filter((loc) => existsSync(join(MESSAGES_DIR, loc, 'Contact.json')));

describe('contact submit button name contains its visible label (WCAG 2.5.3)', () => {
  it('found the locale catalogues', () => {
    expect(locales.length).toBeGreaterThanOrEqual(20);
  });

  for (const loc of locales) {
    it(`${loc}: submit.ariaLabel contains submit.label`, () => {
      const { submit } = JSON.parse(readFileSync(join(MESSAGES_DIR, loc, 'Contact.json'), 'utf8'));
      expect(submit.label, `${loc} has no submit.label`).toBeTruthy();
      expect(submit.ariaLabel, `${loc} has no submit.ariaLabel`).toBeTruthy();
      expect(
        normalise(submit.ariaLabel),
        `${loc}: the visible "${submit.label}" must appear contiguously inside the accessible name "${submit.ariaLabel}"`,
      ).toContain(normalise(submit.label));
    });
  }
});
