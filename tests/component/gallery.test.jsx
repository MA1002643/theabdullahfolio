import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The gallery strip's desktop upgrade (issue #31). The server renders the
// natural-height native strip; after hydration a desktop visitor's section
// grows to the viewport plus the strip's horizontal travel. That growth
// shifts every following chapter down AFTER the browser has already honoured
// a deep link or a restored scroll position against the native layout — so
// the upgrade must carry the reader with it: the pinned section starts at
// the native strip's captured height, and when the measured height lands the
// scroll position shifts by the same delta whenever the section's end sat
// above the fold (the reader below the gallery). A reader above the gallery
// sees nothing move and must not be scrolled.

// Togglable, so the reduced-motion downgrade can be exercised: the component
// re-renders on the capture listener's setState in the same act(), and this
// mock hands the new preference to that render.
let reducedMotion = false;
vi.mock('@/hooks/useReducedMotion', () => ({ useReducedMotion: () => reducedMotion }));
vi.mock('@/components/motion/useStaticMotion', () => ({ useStaticMotion: () => false }));
vi.mock('@/i18n/useDirection', () => ({ useDirection: () => ({ sign: 1 }) }));

const { default: Gallery } = await import('@/components/case-study/Gallery');

const ITEMS = [
  { id: 'a', src: '/x/a.webp', alt: 'A' },
  { id: 'b', src: '/x/b.webp', alt: 'B' },
];

// jsdom does no layout: rects are looked up by class so each test can place
// the strip relative to the viewport.
let rects;
const rect = (height, bottom) => ({
  height,
  bottom,
  top: bottom - height,
  left: 0,
  right: 0,
  width: 0,
});

let media;
class FakeMql {
  constructor(query) {
    this.query = query;
    this.matches = media.matches;
    media.instances.push(this);
    this.listeners = [];
  }

  addEventListener(_, cb) {
    this.listeners.push(cb);
  }

  removeEventListener() {}

  fire(matches) {
    this.matches = matches;
    this.listeners.forEach((cb) => cb());
  }
}

beforeEach(() => {
  rects = new Map();
  reducedMotion = false;
  media = { matches: false, instances: [] };
  vi.stubGlobal('matchMedia', (query) => new FakeMql(query));
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}

      disconnect() {}
    },
  );
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function measured() {
    for (const [cls, r] of rects) if (this.classList?.contains(cls)) return r;
    return rect(0, 0);
  });
  window.innerHeight = 900;
  window.scrollBy = vi.fn();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// The component registers two queries: the desktop breakpoint and the
// reduced-motion preference. Address each by its query text.
const mqlFor = (part) => media.instances.find((i) => i.query.includes(part));
const upgrade = () => act(() => mqlFor('min-width').fire(true));

describe('gallery desktop upgrade', () => {
  it('renders the native strip first, and only upgrades on the desktop media flip', () => {
    const { container } = render(<Gallery items={ITEMS} label="Screens" />);
    expect(container.querySelector('.cs-gallery__native')).not.toBeNull();
    rects.set('cs-gallery__native', rect(400, -1200));
    rects.set('cs-gallery__pinned', rect(400, -1200));
    upgrade();
    expect(container.querySelector('.cs-gallery__native')).toBeNull();
    expect(container.querySelector('.cs-gallery__pinned')).not.toBeNull();
  });

  it('compensates the scroll by the growth delta when the reader is below the gallery', () => {
    const { container } = render(<Gallery items={ITEMS} label="Screens" />);
    // The native strip sits 400px tall, fully scrolled past (end above the fold).
    rects.set('cs-gallery__native', rect(400, -1200));
    rects.set('cs-gallery__pinned', rect(400, -1200));
    upgrade();
    const section = container.querySelector('.cs-gallery__pinned');
    // Measured height: viewport (900) + travel (0 in jsdom's zero-width layout).
    expect(section.style.height).toBe('900px');
    // The section grew by 500px above the reader; they are carried with it.
    expect(window.scrollBy).toHaveBeenCalledTimes(1);
    expect(window.scrollBy).toHaveBeenCalledWith(0, 500);
  });

  it('never scrolls a reader who is above the gallery', () => {
    const { container } = render(<Gallery items={ITEMS} label="Screens" />);
    // The strip's end sits below the fold: the growth happens off-screen.
    rects.set('cs-gallery__native', rect(400, 2000));
    rects.set('cs-gallery__pinned', rect(400, 2000));
    upgrade();
    expect(container.querySelector('.cs-gallery__pinned').style.height).toBe('900px');
    expect(window.scrollBy).not.toHaveBeenCalled();
  });

  it('compensates the shrink on the downgrade for a reader below the gallery', () => {
    const { container } = render(<Gallery items={ITEMS} label="Screens" />);
    rects.set('cs-gallery__native', rect(400, -1200));
    rects.set('cs-gallery__pinned', rect(400, -1200));
    upgrade();
    window.scrollBy.mockClear();
    // The pinned section now stands at 900px, fully scrolled past.
    rects.set('cs-gallery__pinned', rect(900, -1200));
    rects.set('cs-gallery__native', rect(400, -1200));
    act(() => mqlFor('min-width').fire(false));
    expect(container.querySelector('.cs-gallery__native')).not.toBeNull();
    expect(window.scrollBy).toHaveBeenCalledWith(0, 400 - 900);
  });

  // M9: every screen opens through the clip reveal, in whichever strip is
  // mounted — the clip lives INSIDE the bordered media box, which stays the
  // observed outer element (a zero-area clip-path target never intersects).
  it('wraps each screen in the M9 clip reveal, in both strips', () => {
    const { container } = render(<Gallery items={ITEMS} label="Screens" />);
    const clipped = () =>
      [...container.querySelectorAll('.cs-gallery__media')].every(
        (box) => box.querySelector('[data-cs-clip] img') !== null,
      );
    expect(container.querySelectorAll('.cs-gallery__media')).toHaveLength(ITEMS.length);
    expect(clipped()).toBe(true);
    rects.set('cs-gallery__native', rect(400, -1200));
    rects.set('cs-gallery__pinned', rect(400, -1200));
    upgrade();
    expect(container.querySelector('.cs-gallery__pinned')).not.toBeNull();
    expect(clipped()).toBe(true);
  });

  it('compensates the shrink when reduced motion turns on while pinned', () => {
    // The second downgrade trigger: the preference flips while the reader is
    // below the pinned gallery. It arrives through its own media query, not
    // the breakpoint one, so without the dedicated capture listener `swap`
    // still described the original native strip (height 400), the delta
    // computed to zero, and the reader lost their place by 500px.
    const { container } = render(<Gallery items={ITEMS} label="Screens" />);
    rects.set('cs-gallery__native', rect(400, -1200));
    rects.set('cs-gallery__pinned', rect(400, -1200));
    upgrade();
    window.scrollBy.mockClear();
    // The pinned section now stands at 900px, fully scrolled past.
    rects.set('cs-gallery__pinned', rect(900, -1200));
    rects.set('cs-gallery__native', rect(400, -1200));
    reducedMotion = true;
    act(() => mqlFor('prefers-reduced-motion').fire(true));
    expect(container.querySelector('.cs-gallery__native')).not.toBeNull();
    expect(window.scrollBy).toHaveBeenCalledTimes(1);
    expect(window.scrollBy).toHaveBeenCalledWith(0, 400 - 900);
  });
});
