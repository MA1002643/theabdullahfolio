import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bandRootMargin, observeReadingBand } from '@/components/case-study/readingBand';

// The case-study reading band (issue #31 review). rootMargin percentages
// resolve like CSS margins — against the root's WIDTH on every side — so a
// vertical percentage carves no band on a viewport wider than tall: at
// 1440×900, '-50% 0px -50% 0px' subtracts 720px from each end of a 900px
// viewport and nothing ever intersects. The helper must therefore write
// pixel margins derived from the viewport HEIGHT, keep the band at least
// 1px tall, and rebuild the observer when a resize changes the band.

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
  window.innerWidth = 1440;
  window.innerHeight = 900;
});
afterEach(() => vi.unstubAllGlobals());

const resizeTo = (width, height) => {
  window.innerWidth = width;
  window.innerHeight = height;
  window.dispatchEvent(new Event('resize'));
};

describe('bandRootMargin', () => {
  it('derives every margin from the height, in px, never in %', () => {
    expect(bandRootMargin(900, 0.35, 0.6)).toBe('-315px 0px -540px 0px');
    expect(bandRootMargin(900, 0.35, 0.6)).not.toContain('%');
  });

  it('keeps at least 1px of band when the fractions meet (the centre line)', () => {
    // 0.5/0.5 would be a zero-height band, which never intersects in engines
    // that require positive area: the bottom margin yields the pixel.
    expect(bandRootMargin(900, 0.5, 0.5)).toBe('-450px 0px -449px 0px');
    expect(bandRootMargin(901, 0.5, 0.5)).toBe('-451px 0px -449px 0px');
  });
});

describe('observeReadingBand', () => {
  const targets = () => [document.createElement('div'), document.createElement('div')];

  it('observes every element against the height-derived band', () => {
    const els = targets();
    const onEntries = vi.fn();
    const stop = observeReadingBand({ elements: () => els, onEntries, top: 0.5, bottom: 0.5 });
    expect(observers).toHaveLength(1);
    expect(observers[0].options).toEqual({ rootMargin: '-450px 0px -449px 0px', threshold: 0 });
    expect(observers[0].observed).toEqual(els);
    stop();
  });

  it('rebuilds on a resize that changes the height, with fresh margins', () => {
    const els = targets();
    const stop = observeReadingBand({ elements: () => els, onEntries: vi.fn(), top: 0.5, bottom: 0.5 });
    resizeTo(1024, 700);
    expect(observers).toHaveLength(2);
    expect(observers[0].disconnected).toBe(true);
    expect(observers[1].options.rootMargin).toBe('-350px 0px -349px 0px');
    expect(observers[1].observed).toEqual(els);
    stop();
  });

  it('does not rebuild for a width-only resize: the band is unchanged', () => {
    const stop = observeReadingBand({
      elements: targets,
      onEntries: vi.fn(),
      top: 0.35,
      bottom: 0.6,
    });
    resizeTo(390, 900);
    expect(observers).toHaveLength(1);
    stop();
  });

  it('cleanup disconnects and stops listening to resize', () => {
    const stop = observeReadingBand({
      elements: targets,
      onEntries: vi.fn(),
      top: 0.35,
      bottom: 0.6,
    });
    stop();
    expect(observers[0].disconnected).toBe(true);
    resizeTo(1024, 700);
    expect(observers).toHaveLength(1);
  });
});
