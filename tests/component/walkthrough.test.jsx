import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The pinned walkthrough's scroll spy (issue #31, PR #221 review, and the
// reading-band review). The active step is the one crossing a band carved at
// the vertical centre of the viewport with rootMargin. Two ways that band has
// died: both vertical margins at -50% collapse it to zero height (a zero-area
// intersection never reports isIntersecting in engines that require positive
// area), and — the deeper defect — vertical PERCENTAGE margins resolve
// against the root's WIDTH, so on any viewport wider than tall they overshoot
// the height and leave no band at all (at 1440×900, -50% is -720px of a 900px
// root). The spy must observe with pixel margins derived from the viewport
// height (readingBand.js) and rebuild them when the height changes.

vi.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => true }));
// ClipMedia (the M9 media reveal, now wrapping the inline images and the
// panel frame) reads the locale's direction; this suite renders outside an
// intl provider.
vi.mock('@/i18n/useDirection', () => ({ useDirection: () => ({ dir: 'ltr', isRtl: false, sign: 1 }) }));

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
  vi.stubGlobal('IntersectionObserver', FakeObserver);
  // The defect's own shape: wider than tall, where a -50% vertical margin
  // (resolved against the width) would eat the whole 900px height.
  window.innerWidth = 1440;
  window.innerHeight = 900;
});
afterEach(() => vi.unstubAllGlobals());

const stepSpies = () =>
  observers.filter((o) => o.observed.some((el) => el.classList?.contains('cs-walk__step')));
const stepSpy = () => stepSpies().at(-1);

describe('walkthrough scroll spy', () => {
  it('carves a 1px centre band in pixels of the viewport HEIGHT, every step observed', () => {
    render(<Walkthrough steps={STEPS} counters={COUNTERS} />);
    const io = stepSpy();
    expect(io).toBeDefined();
    expect(io.observed).toHaveLength(STEPS.length);
    // Never %: a vertical percentage resolves against the 1440px width and
    // leaves no band in this 900px-tall viewport.
    expect(io.options.rootMargin).toBe('-450px 0px -449px 0px');
    expect(io.options.threshold).toBe(0);
  });

  it('rebuilds the band from the new height on resize, and not for width alone', () => {
    render(<Walkthrough steps={STEPS} counters={COUNTERS} />);
    const first = stepSpy();
    act(() => {
      window.innerHeight = 700;
      window.dispatchEvent(new Event('resize'));
    });
    expect(stepSpies()).toHaveLength(2);
    expect(first.disconnected).toBe(true);
    expect(stepSpy().options.rootMargin).toBe('-350px 0px -349px 0px');
    expect(stepSpy().observed).toHaveLength(STEPS.length);
    act(() => {
      window.innerWidth = 390;
      window.dispatchEvent(new Event('resize'));
    });
    expect(stepSpies()).toHaveLength(2);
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

  // The panel's frame is sticky and inactive slides are hidden only by
  // opacity and clipping, which never stops an intersection: a mounted
  // slide's image downloads as soon as the panel nears the viewport. So the
  // mount itself is the download gate — a slide mounts when its step is
  // visited (plus one warmed ahead), and a visited slide stays mounted so
  // its image never reloads.
  it('mounts only the first slide and the warmed next, not the whole walkthrough', () => {
    const { container } = render(<Walkthrough steps={STEPS} counters={COUNTERS} />);
    const slides = container.querySelectorAll('.cs-walk__slide');
    expect(slides).toHaveLength(2);
    const sources = [...container.querySelectorAll('.cs-walk__slide img')].map((img) =>
      decodeURIComponent(img.getAttribute('src')),
    );
    expect(sources.some((src) => src.includes('/x/1.webp'))).toBe(true);
    expect(sources.some((src) => src.includes('/x/3.webp'))).toBe(false);
  });

  it('mounts the next slide when a step activates, and retains visited slides', () => {
    const { container } = render(<Walkthrough steps={STEPS} counters={COUNTERS} />);
    const steps = container.querySelectorAll('.cs-walk__step');
    act(() => {
      stepSpy().callback([{ target: steps[1], isIntersecting: true }]);
    });
    expect(container.querySelectorAll('.cs-walk__slide')).toHaveLength(3);
    // Scrolling back up unmounts nothing: the images keep their mounts.
    act(() => {
      stepSpy().callback([{ target: steps[0], isIntersecting: true }]);
    });
    expect(container.querySelectorAll('.cs-walk__slide')).toHaveLength(3);
  });

  // M9: both faces of the walkthrough's media carry the clip reveal — the
  // inline image (narrow screens, reduced motion) and the sticky panel's
  // frame (wide screens). The slides' own clip+fade is the step SWITCH, not
  // the entrance, so the slides must sit INSIDE the frame's clip.
  it('wraps the inline media and the panel frame in the M9 clip reveal', () => {
    const { container } = render(<Walkthrough steps={STEPS} counters={COUNTERS} />);
    expect(container.querySelector('.cs-walk__inline [data-cs-clip]')).not.toBeNull();
    expect(container.querySelector('.cs-walk__inline [data-cs-clip] img')).not.toBeNull();
    expect(container.querySelector('.cs-walk__frame [data-cs-clip]')).not.toBeNull();
    expect(container.querySelector('.cs-walk__frame [data-cs-clip] .cs-walk__slide')).not.toBeNull();
  });

  it('clamps the warm-up at the last step', () => {
    const { container } = render(
      <Walkthrough steps={STEPS.slice(0, 1)} counters={COUNTERS.slice(0, 1)} />,
    );
    expect(container.querySelectorAll('.cs-walk__slide')).toHaveLength(1);
  });
});
