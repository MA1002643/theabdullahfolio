import { renderToString } from 'react-dom/server';
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The outcomes chapter's count-up figure (issue #31, M8). The contract this
// file pins, in every mode:
//
//   - the FINAL value is always in the DOM for screen readers and crawlers
//     (the sr-only span), including on the server and while the aria-hidden
//     visual digits are mid-tween;
//   - a figure OFF screen at mount rewinds its visual digits to zero, then
//     counts up through the locale's own Intl.NumberFormat on first viewport
//     entry (a plain rAF tween — no framer engine, the #200 measurement);
//   - a figure already ON screen at mount, or a reduced-motion visitor, never
//     sees the rewind or the tween: the digits simply stay at the value;
//   - a cleanup that interrupts the tween (StrictMode double-mount, a locale
//     change) cancels the pending frame, and the rerun replays to the end.

let reduced = false;
vi.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => reduced }));

const { default: CountFigure } = await import('@/components/case-study/CountFigure');

// useEnteredView's observer, driven by hand (the suite's global stub is inert).
let observers;
class FakeObserver {
  constructor(callback, options) {
    this.callback = callback;
    this.options = options;
    this.observed = [];
    observers.push(this);
  }

  observe(el) {
    this.observed.push(el);
  }

  disconnect() {}
}

// A manual rAF queue: the tween writes textContent per frame (never React
// state), so the test hands each callback its timestamp directly instead of
// racing real frames. Cancelled ids are honoured, exactly as a browser would.
let frames;
let cancelled;
let nextFrameId;
const pendingFrames = () => frames.filter(([id]) => !cancelled.has(id));
const flushFrame = (now) => {
  const due = frames.splice(0);
  act(() => {
    for (const [id, cb] of due) if (!cancelled.has(id)) cb(now);
  });
};

const enter = () => act(() => observers.at(-1).callback([{ isIntersecting: true }]));

const digitsOf = (container) => container.querySelector('[aria-hidden="true"]');
const srOf = (container) => container.querySelector('.sr-only');

beforeEach(() => {
  observers = [];
  frames = [];
  cancelled = new Set();
  nextFrameId = 0;
  reduced = false;
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  vi.stubGlobal('requestAnimationFrame', (cb) => {
    const id = ++nextFrameId;
    frames.push([id, cb]);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id) => cancelled.add(id));
  vi.spyOn(performance, 'now').mockReturnValue(0);
  window.innerWidth = 1440;
  window.innerHeight = 900;
});
afterEach(() => vi.unstubAllGlobals());

describe('CountFigure', () => {
  it('server-renders the final value twice: readable sr-only, aria-hidden tabular digits', () => {
    const html = renderToString(<CountFigure value={1200} locale="en" />);
    const wrap = document.createElement('div');
    wrap.innerHTML = html;
    expect(srOf(wrap).textContent).toBe('1,200');
    const digits = digitsOf(wrap);
    expect(digits.textContent).toBe('1,200');
    expect(digits.classList.contains('tabular-nums')).toBe(true);
  });

  it('rewinds only the visual digits to zero when mounted off screen', () => {
    // jsdom's zero rect reads as off screen (bottom 0 is not > 0) — the
    // honest model for a figure far down the page.
    const { container } = render(<CountFigure value={1200} locale="en" />);
    expect(digitsOf(container).textContent).toBe('0');
    // The reader's copy never rewinds: the value stays available throughout.
    expect(srOf(container).textContent).toBe('1,200');
  });

  it('counts up through the locale format on first entry, sr-only final intact mid-tween', () => {
    const { container } = render(<CountFigure value={1200} locale="en" />);
    enter();
    expect(pendingFrames()).toHaveLength(1);

    // Half way (700ms of 1400): easeOut(0.5) = 0.875 → 1,050, grouped by
    // Intl for the locale — never bare digits.
    flushFrame(700);
    expect(digitsOf(container).textContent).toBe('1,050');
    expect(srOf(container).textContent).toBe('1,200');

    flushFrame(1400);
    expect(digitsOf(container).textContent).toBe('1,200');
    // Landed: no further frame is scheduled.
    expect(pendingFrames()).toHaveLength(0);
  });

  it('does not replay once landed, even if the observer reports entry again', () => {
    const { container } = render(<CountFigure value={1200} locale="en" />);
    enter();
    flushFrame(1400);
    enter();
    expect(pendingFrames()).toHaveLength(0);
    expect(digitsOf(container).textContent).toBe('1,200');
  });

  it('never rewinds a figure already on screen at mount, and schedules no tween', () => {
    vi.spyOn(window.HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
      top: 100,
      bottom: 200,
      left: 0,
      right: 100,
      width: 100,
      height: 100,
    });
    const { container } = render(<CountFigure value={1200} locale="en" />);
    // The reader already sees the value; it is not rewound in front of them.
    expect(digitsOf(container).textContent).toBe('1,200');
    enter();
    expect(pendingFrames()).toHaveLength(0);
    expect(digitsOf(container).textContent).toBe('1,200');
  });

  it('never rewinds under prefers-reduced-motion, even off screen', () => {
    reduced = true;
    // Stubbed (not assigned) so afterEach's unstubAllGlobals restores it.
    vi.stubGlobal('matchMedia', (query) => ({
      matches: query.includes('prefers-reduced-motion'),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const { container } = render(<CountFigure value={1200} locale="en" />);
    expect(digitsOf(container).textContent).toBe('1,200');
    enter();
    expect(pendingFrames()).toHaveLength(0);
    expect(digitsOf(container).textContent).toBe('1,200');
  });

  it('shows the final value at once when the hook reports reduced motion at entry', () => {
    // Armed at mount (the media query said animate), but the hook reads
    // reduce by entry time: the figure must jump straight to its value.
    const { container } = render(<CountFigure value={1200} locale="en" />);
    expect(digitsOf(container).textContent).toBe('0');
    reduced = true;
    // The entry flips state, so the component re-renders and re-reads the hook.
    enter();
    expect(pendingFrames()).toHaveLength(0);
    expect(digitsOf(container).textContent).toBe('1,200');
  });

  it('cancels the pending frame when unmounted mid-tween', () => {
    const { unmount } = render(<CountFigure value={1200} locale="en" />);
    enter();
    flushFrame(700);
    const [pending] = pendingFrames();
    expect(pending).toBeDefined();
    unmount();
    expect(cancelled.has(pending[0])).toBe(true);
    // A cancelled frame never runs: nothing writes into a removed node.
    flushFrame(1400);
  });

  it('replays the interrupted tween after a mid-flight locale change, in the new locale', () => {
    const { container, rerender } = render(<CountFigure value={1200} locale="en" />);
    enter();
    flushFrame(700);
    const [pending] = pendingFrames();

    rerender(<CountFigure value={1200} locale="de" />);
    // The cleanup cancelled the old frame; `done` never latched, so the rerun
    // rearms (digits back to zero, German formatting) and starts over.
    expect(cancelled.has(pending[0])).toBe(true);
    expect(digitsOf(container).textContent).toBe('0');
    expect(srOf(container).textContent).toBe('1.200');

    flushFrame(1400);
    expect(digitsOf(container).textContent).toBe('1.200');
    expect(pendingFrames()).toHaveLength(0);
  });
});
