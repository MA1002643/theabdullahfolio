// The reading band (issue #31). Both scroll spies on a case study — the
// chapter index and the pinned walkthrough — find "the element at the reading
// line" by observing targets against a horizontal band of the viewport,
// carved with IntersectionObserver's rootMargin.
//
// The margins are computed in PIXELS from the viewport height, never written
// as percentages: rootMargin percentages resolve the way CSS margins do,
// against the root's WIDTH on every side, top and bottom included. On any
// viewport wider than tall a vertical percentage overshoots — at 1440×900,
// '-50% 0px -50% 0px' subtracts 720px from each end of a 900px viewport, the
// band has negative height, nothing ever intersects, and the spy sits on its
// first target for the whole scroll (defects table).
//
// Pixel margins are a function of the viewport, so the observer is rebuilt
// whenever a resize changes the computed band; a resize that only changes the
// width computes the same margins and rebuilds nothing.

/**
 * The rootMargin carving a band from `top` to `1 - bottom` of the viewport
 * height (fractions measured from each edge). The band keeps at least 1px of
 * height however the fractions round: a zero-area intersection never reports
 * isIntersecting in engines that require positive area.
 */
export const bandRootMargin = (height, top, bottom) => {
  const topPx = Math.round(height * top);
  const bottomPx = Math.min(Math.round(height * bottom), height - topPx - 1);
  return `-${topPx}px 0px -${bottomPx}px 0px`;
};

/**
 * Observe `elements()` against the band. Returns a cleanup function, so a
 * useEffect can return it directly; without IntersectionObserver (jsdom,
 * no-JS prerender replay) it observes nothing and cleans up nothing.
 *
 * @param {{
 *   elements: () => (Element | null | undefined)[],
 *   onEntries: IntersectionObserverCallback,
 *   top: number,
 *   bottom: number,
 *   threshold?: number,
 * }} options
 * @returns {() => void}
 */
export function observeReadingBand({ elements, onEntries, top, bottom, threshold = 0 }) {
  if (typeof IntersectionObserver === 'undefined') return () => {};
  let io = null;
  let margin = null;
  const build = () => {
    const next = bandRootMargin(window.innerHeight, top, bottom);
    if (next === margin) return;
    margin = next;
    io?.disconnect();
    io = new IntersectionObserver(onEntries, { rootMargin: next, threshold });
    for (const el of elements()) if (el) io.observe(el);
  };
  build();
  window.addEventListener('resize', build);
  return () => {
    window.removeEventListener('resize', build);
    io?.disconnect();
  };
}
