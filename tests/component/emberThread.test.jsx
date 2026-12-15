import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The /about ember thread — the scroll-forged seam down the section's start
// gutter (EmberThread.jsx).
//
// Against the REAL `m` and `LazyMotion strict` (vi.importActual), not the
// suite's m → motion double: the component's whole contract is how it behaves
// when framer's features arrive late (the lazy path) and the thread must not
// lose its choreography — plus the still ornament it renders under reduced
// motion. The never-arrive terminal fallback has its own case in
// tests/component/motionStaticFallback.test.jsx.

const actual = await vi.importActual('framer-motion');
const { LazyMotion, domAnimation } = actual;

// The real lazy `m` for the component under test.
vi.mock('framer-motion', async (importOriginal) => importOriginal());

const { default: EmberThread } = await import('@/components/about/EmberThread');

function deferred() {
  let resolve;
  const promise = new Promise((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

// The section the seam measures against, as on the page.
function Harness() {
  const ref = useRef(null);
  return (
    <section ref={ref}>
      <EmberThread targetRef={ref} />
    </section>
  );
}

const ornament = (container) => container.querySelector('[aria-hidden="true"]');
const seam = (container) =>
  container.querySelector('line[stroke="url(#abt-ember-thread)"]');
// The head rides last in the column: svg, four coals, then the head span.
const head = (container) => ornament(container).lastElementChild;

afterEach(() => {
  vi.unstubAllGlobals();
});

const reduceMotion = () =>
  vi.stubGlobal('matchMedia', (query) => ({
    matches: query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

describe('EmberThread', () => {
  it('renders an inert, decorative gutter column: no text, no pointer targets', async () => {
    const { container } = render(
      <LazyMotion features={domAnimation} strict>
        <Harness />
      </LazyMotion>,
    );
    const column = ornament(container);
    expect(column).toHaveClass('pointer-events-none');
    expect(column.textContent).toBe('');
    // Track + molten halo + seam.
    expect(container.querySelectorAll('line')).toHaveLength(3);
    // Four coals at their resting fractions.
    const tops = [...column.children]
      .filter((el) => el.tagName === 'SPAN' && el !== head(container))
      .map((el) => el.style.top);
    expect(tops).toEqual(['16%', '40%', '64%', '88%']);
  });

  it('keeps the choreography when the features chunk arrives late', async () => {
    const features = deferred();
    const { container } = render(
      <LazyMotion features={() => features.promise} strict>
        <Harness />
      </LazyMotion>,
    );
    // Pre-arrival: the markup is complete (nothing was lost to a missing
    // renderer), the seam shows its `initial` — i.e. undrawn, not a complete
    // line — and the sparks rest dark.
    expect(seam(container).getAttribute('stroke-dasharray')).toBe('0.001 1');
    const sparks = [...head(container).querySelectorAll('span')].slice(1);
    expect(sparks).toHaveLength(3);
    sparks.forEach((spark) => expect(spark.style.opacity).toBe('0'));

    await act(async () => {
      features.resolve(domAnimation);
      await features.promise;
    });
    // Post-arrival: still standing, sparks still gated on real scrolling —
    // nothing fired just because the renderer landed.
    expect(seam(container)).toBeTruthy();
    sparks.forEach((spark) => expect(spark.style.opacity).toBe('0'));
  });

  it('stills to the finished ornament under prefers-reduced-motion', () => {
    reduceMotion();
    const { container } = render(
      <LazyMotion features={domAnimation} strict>
        <Harness />
      </LazyMotion>,
    );
    // The seam rests fully drawn (pathLength travels through initial/animate
    // here — a plain number in `style` is dropped by framer, see the
    // component's seamDraw note).
    expect(seam(container).getAttribute('stroke-dasharray')).toBe('1 1');
    // Head parked and invisible — no traveling glow for these visitors.
    expect(head(container).style.opacity).toBe('0');
    expect(head(container).style.top).toBe('100%');
    // Every coal rests lit at full size (plain values, no MotionValue).
    const cores = [...ornament(container).children]
      .filter((el) => el.tagName === 'SPAN' && el !== head(container))
      .map((el) => el.lastElementChild);
    cores.forEach((core) => expect(core.style.opacity).toBe('1'));
  });
});
