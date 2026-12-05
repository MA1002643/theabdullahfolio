import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The pinned walkthrough's scroll spy (issue #31, PR #221 review). The active
// step is the one crossing a band carved at the vertical centre of the
// viewport with rootMargin. Both vertical margins at -50% collapse that band
// to zero height, and a zero-area intersection never reports isIntersecting
// in engines that require positive area — the walkthrough then never
// advances past step 1 for the whole scroll. rootMargin cannot carry calc()
// (px and % only), so the fix holds the bottom margin back instead.

vi.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));

const { default: Walkthrough } = await import('@/components/case-study/Walkthrough');

const STEPS = [
  { id: 'route', title: 'The route', body: 'a', media: { src: '/x/1.webp', alt: '' } },
  { id: 'chapters', title: 'The chapters', body: 'b', media: { src: '/x/2.webp', alt: '' } },
  { id: 'index', title: 'The index', body: 'c', media: { src: '/x/3.webp', alt: '' } },
];
const COUNTERS = ['01 / 03', '02 / 03', '03 / 03'];

// jsdom ships no IntersectionObserver: capture each construction so the test
// can read its options and drive its callback.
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

beforeEach(() => {
  observers = [];
  vi.stubGlobal('IntersectionObserver', FakeObserver);
});
afterEach(() => vi.unstubAllGlobals());

const stepSpy = () =>
  observers.find((o) => o.observed.some((el) => el.classList?.contains('cs-walk__step')));

describe('walkthrough scroll spy', () => {
  it('carves a centre band with positive height, every step observed', () => {
    render(<Walkthrough steps={STEPS} counters={COUNTERS} />);
    const io = stepSpy();
    expect(io).toBeDefined();
    expect(io.observed).toHaveLength(STEPS.length);
    const [top, , bottom] = io.options.rootMargin.split(' ').map(parseFloat);
    // The band's top edge stays pinned to the viewport's centre line…
    expect(top).toBe(-50);
    // …and the band keeps positive height: '-50% … -50%' measures 0 here.
    expect(100 + top + bottom).toBeGreaterThan(0);
    expect(io.options.threshold).toBe(0);
  });

  it('hands the panel to the step crossing the band', () => {
    const { container } = render(<Walkthrough steps={STEPS} counters={COUNTERS} />);
    const steps = container.querySelectorAll('.cs-walk__step');
    expect(steps[0]).toHaveAttribute('data-active');
    act(() => {
      stepSpy().callback([{ target: steps[1], isIntersecting: true }]);
    });
    expect(steps[1]).toHaveAttribute('data-active');
    expect(steps[0]).not.toHaveAttribute('data-active');
    expect(container.querySelector('.cs-walk__count')).toHaveTextContent('02 / 03');
  });
});
