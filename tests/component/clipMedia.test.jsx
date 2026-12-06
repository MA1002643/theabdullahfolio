import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ClipMedia and the entrance observer it shares with every reveal on a case
// study (issue #31, M9 + the reading-band review).
//
// Two defects pinned here:
//
//   1. `useEnteredView` once observed with a literal `-12%` bottom rootMargin.
//      rootMargin percentages resolve against the root's WIDTH on every side,
//      so a short, wide viewport (1600×180) subtracted 192px from a 180px
//      height: the band had no height, nothing ever intersected, and chapters
//      (and off-screen count figures) stayed hidden for good. The margin must
//      be pixels derived from the viewport HEIGHT, rebuilt when a resize
//      changes it (readingBand.js; defects table).
//
//   2. The media reveal: the clip must open from the READING-START edge —
//      which flips with the locale's direction — while the inner image
//      settles from 1.08 to 1, and both poses must live on INNER wrappers so
//      the observed outer element never has zero area.

vi.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
let isRtl = false;
vi.mock('@/i18n/useDirection', () => ({
  useDirection: () => ({ dir: isRtl ? 'rtl' : 'ltr', isRtl, sign: isRtl ? -1 : 1 }),
}));

const { ClipMedia } = await import('@/components/case-study/reveal');

let observers;
class FakeObserver {
  constructor(callback, options) {
    this.callback = callback;
    this.options = options;
    this.observed = [];
    this.disconnected = false;
    observers.push(this);
  }

  observe(el) {
    this.observed.push(el);
  }

  disconnect() {
    this.disconnected = true;
  }
}

beforeEach(() => {
  observers = [];
  isRtl = false;
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  window.innerWidth = 1440;
  window.innerHeight = 900;
});
afterEach(() => vi.unstubAllGlobals());

const spy = () => observers.at(-1);

describe('useEnteredView, through ClipMedia', () => {
  it('carves its entry band in pixels of the viewport HEIGHT, never a percentage', () => {
    render(
      <ClipMedia className="box">
        <img alt="" src="/x.webp" />
      </ClipMedia>,
    );
    const io = spy();
    expect(io.observed).toHaveLength(1);
    // 12% of the 900px height. As `-12%` it would have been 12% of the
    // 1440px WIDTH (-172.8px) — fatal on any viewport shorter than that.
    expect(io.options.rootMargin).toBe('-0px 0px -108px 0px');
    expect(io.options.threshold).toBe(0);
  });

  it('keeps a positive band on a short, wide viewport, and rebuilds on height change', () => {
    window.innerWidth = 1600;
    window.innerHeight = 180;
    render(
      <ClipMedia className="box">
        <img alt="" src="/x.webp" />
      </ClipMedia>,
    );
    // 12% of 180px — a band the observer can actually fire in.
    expect(spy().options.rootMargin).toBe('-0px 0px -22px 0px');
    const first = spy();
    act(() => {
      window.innerHeight = 900;
      window.dispatchEvent(new Event('resize'));
    });
    expect(first.disconnected).toBe(true);
    expect(spy().options.rootMargin).toBe('-0px 0px -108px 0px');
    expect(spy().observed).toHaveLength(1);
    // Width alone computes the same margins: no rebuild.
    const count = observers.length;
    act(() => {
      window.innerWidth = 390;
      window.dispatchEvent(new Event('resize'));
    });
    expect(observers.length).toBe(count);
  });
});

describe('ClipMedia', () => {
  it('starts closed at the reading-start edge, the image held at 1.08', () => {
    const { container } = render(
      <ClipMedia className="box">
        <img alt="" src="/x.webp" />
      </ClipMedia>,
    );
    const [clip, zoom] = container.querySelectorAll('[data-cs-clip]');
    // LTR: everything to the RIGHT is hidden; the reveal grows from the left.
    expect(clip.style.clipPath).toBe('inset(0% 100% 0% 0%)');
    expect(zoom.style.transform).toContain('1.08');
    expect(zoom.querySelector('img')).not.toBeNull();
  });

  it('mirrors the closed edge under right to left', () => {
    isRtl = true;
    const { container } = render(
      <ClipMedia className="box">
        <img alt="" src="/x.webp" />
      </ClipMedia>,
    );
    const clip = container.querySelector('[data-cs-clip]');
    // RTL: everything to the LEFT is hidden; the reveal grows from the right.
    expect(clip.style.clipPath).toBe('inset(0% 0% 0% 100%)');
  });

  it('opens fully and settles the image to 1 once its observer reports entry', async () => {
    const { container } = render(
      <ClipMedia className="box">
        <img alt="" src="/x.webp" />
      </ClipMedia>,
    );
    const io = spy();
    act(() => {
      io.callback([{ isIntersecting: true }]);
    });
    const [clip, zoom] = container.querySelectorAll('[data-cs-clip]');
    // Reduced motion (this suite's mock): duration 0, so the open pose lands
    // without choreography — the same path a keyboard-forced scope takes.
    await waitFor(() => {
      // framer serialises the open pose as its shorthand.
      expect(['inset(0%)', 'inset(0% 0% 0% 0%)']).toContain(clip.style.clipPath);
      expect(zoom.style.transform === 'none' || zoom.style.transform === '' || zoom.style.transform.includes('scale(1)')).toBe(true);
    });
  });
});
