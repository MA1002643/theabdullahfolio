'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { m, useScroll, useTransform } from 'framer-motion';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useStaticMotion } from '@/components/motion/useStaticMotion';
import { useDirection } from '@/i18n/useDirection';
import { ClipMedia } from './reveal';

// M6: the gallery strip (issue #31).
//
// The server renders, and every visitor first gets, a NATIVE horizontal
// scroll-snap strip: it works on touch, with a keyboard (the strip is a
// focusable region, arrow keys scroll it), without JS, and it never traps
// vertical scrolling.
//
// After mount, and only on a hovering fine pointer at desktop width without
// reduced motion, it upgrades to the pinned version: the section grows tall,
// the strip sticks to the viewport, and vertical scroll moves it sideways in
// the reading direction. Branching AFTER mount, never in the first render,
// keeps the server and client markup identical (the PageTitle hydration
// lesson). Static mode never upgrades: a scroll-linked `x` would freeze at 0
// there and strand every screen past the first.
//
// The upgrade must not MOVE the reader: growing the section shifts every
// following chapter down, and the browser has already honoured a deep link
// or restored a scroll position against the native layout. So the pinned
// section starts at the native strip's measured height (captured at the
// flip, so the flow is stable before any measurement), and when the real
// height lands — in a layout effect, pre-paint — the scroll position is
// shifted by the same delta whenever the section's end sat above the fold,
// which is exactly when the shift would have carried the reader's chapter
// away. The downgrade compensates the shrink the same way — and a downgrade
// has TWO triggers, each of which must re-capture the mounted strip's
// geometry first: a resize back under the breakpoint, and reduced motion
// turning on while pinned. The second arrives through its own media query,
// not the breakpoint one, so it gets its own listener below; without it,
// `swap` still described the original native strip, the delta computed to
// zero, and a reader below the gallery lost their place when the pinned
// section collapsed.

const DESKTOP = '(hover: hover) and (pointer: fine) and (min-width: 1024px)';
const REDUCED = '(prefers-reduced-motion: reduce)';

export default function Gallery({ items, label }) {
  const reduced = useReducedMotion();
  const isStatic = useStaticMotion();
  const [desktop, setDesktop] = useState(false);
  // Whichever strip is mounted. `swap` holds its geometry from just before a
  // mode flip: the pinned strip's first height, and the downgrade's delta.
  // State, not a ref: the pinned strip's initial height is read in render.
  const rootRef = useRef(null);
  const [swap, setSwap] = useState(null);

  useEffect(() => {
    const mql = window.matchMedia(DESKTOP);
    const reducedMql = window.matchMedia(REDUCED);
    // Reads the CURRENT strip, whichever is mounted, in the same task the
    // media event fires — before React re-renders on the preference change
    // (the capture's setState and useReducedMotion's update batch together),
    // so the swap geometry is always the strip the flip is leaving.
    const capture = () => {
      const el = rootRef.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        setSwap({ height: rect.height, bottom: rect.bottom });
      }
    };
    const update = () => {
      capture();
      setDesktop(mql.matches);
    };
    update();
    mql.addEventListener?.('change', update);
    reducedMql.addEventListener?.('change', capture);
    return () => {
      mql.removeEventListener?.('change', update);
      reducedMql.removeEventListener?.('change', capture);
    };
  }, []);

  const pinned = desktop && !reduced && !isStatic;

  // The upgrade's compensation lives in PinnedStrip's own measure (which
  // knows the final height); the downgrade's lives here, because the pinned
  // section is already gone when the native strip returns.
  const wasPinned = useRef(false);
  useLayoutEffect(() => {
    const was = wasPinned.current;
    wasPinned.current = pinned;
    if (!was || pinned) return;
    const el = rootRef.current;
    if (!el || !swap) return;
    const delta = el.getBoundingClientRect().height - swap.height;
    if (delta !== 0 && swap.bottom < window.innerHeight) window.scrollBy(0, delta);
  }, [pinned, swap]);

  return pinned ? (
    <PinnedStrip
      items={items}
      label={label}
      sectionRef={rootRef}
      initialHeight={swap?.height ?? null}
    />
  ) : (
    <NativeStrip items={items} label={label} innerRef={rootRef} />
  );
}

function Figure({ item, onFocus, focusable }) {
  return (
    // In the pinned strip the page scroll moves the slides sideways, so each
    // slide takes focus and focusing it scrolls it into view: Tab walks the
    // strip. The native strip leaves this off (the region itself is focusable).
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- keyboard path through a scroll-driven strip
    <figure className="cs-gallery__item" tabIndex={focusable ? 0 : undefined} onFocus={onFocus}>
      {/* M9: each screen opens from its reading-start edge while the image
          settles from 1.08 to 1 (ClipMedia). The bordered box is the observed
          OUTER element; horizontal visibility counts too, so a slide off the
          strip's far end reveals as scrolling brings it in. */}
      <ClipMedia className="cs-gallery__media">
        <Image
          src={item.src}
          alt={item.alt}
          width={1440}
          height={900}
          sizes="(min-width: 1024px) 50vw, 85vw"
          className="h-full w-full object-cover object-top"
        />
      </ClipMedia>
      {item.caption ? <figcaption className="cs-gallery__caption">{item.caption}</figcaption> : null}
    </figure>
  );
}

function NativeStrip({ items, label, innerRef }) {
  return (
    // A scrollable region must be reachable by keyboard (axe
    // `scrollable-region-focusable`), and a focusable region needs a name.
    // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- a scrollable region must be keyboard-focusable (axe scrollable-region-focusable)
    <div ref={innerRef} className="cs-gallery__native" role="region" aria-label={label} tabIndex={0}>
      {items.map((item) => (
        <Figure key={item.id} item={item} />
      ))}
    </div>
  );
}

function PinnedStrip({ items, label, sectionRef, initialHeight }) {
  const stripRef = useRef(null);
  const travel = useRef(0);
  // Starts at the native strip's height so the flow never jumps before the
  // first measurement; the layout effect below replaces it pre-paint.
  const [height, setHeight] = useState(initialHeight);
  const { sign } = useDirection();
  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ['start start', 'end end'] });
  const x = useTransform(scrollYProgress, (p) => -sign * p * travel.current);

  useLayoutEffect(() => {
    const strip = stripRef.current;
    const section = sectionRef.current;
    if (!strip || !section) return undefined;
    const measure = () => {
      // The track is `width: max-content`; it travels until its far edge
      // meets the far edge of the sticky viewport it sits in.
      const viewport = strip.parentElement?.clientWidth ?? strip.clientWidth;
      travel.current = Math.max(0, strip.scrollWidth - viewport);
      const next = window.innerHeight + travel.current;
      const rect = section.getBoundingClientRect();
      const prev = rect.height;
      if (next === prev) return;
      // Apply directly so the scroll shift lands in the same pre-paint pass;
      // the state keeps React's render in agreement on the next commit.
      section.style.height = `${next}px`;
      setHeight(next);
      // The section grows (or shrinks) at its end. If that end sat above the
      // fold, everything on and above the reader's screen shifts by the
      // delta — move with it so a deep link or restored position holds.
      // While the reader is INSIDE the pin the end sits below the fold, so
      // their progress is never yanked.
      if (rect.bottom < window.innerHeight) window.scrollBy(0, next - prev);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(strip);
    window.addEventListener('resize', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [sectionRef]);

  // A keyboard user tabbing onto a screen scrolls the page to where that
  // screen is in view, so focus is never on something off to the side.
  const focusItem = (i) => {
    const section = sectionRef.current;
    if (!section || items.length < 2) return;
    const top = section.getBoundingClientRect().top + window.scrollY;
    const range = section.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + (i / (items.length - 1)) * range, behavior: 'auto' });
  };

  return (
    <div ref={sectionRef} className="cs-gallery__pinned" style={height ? { height } : undefined}>
      <div className="cs-gallery__sticky" role="region" aria-label={label}>
        <m.div ref={stripRef} className="cs-gallery__track" style={{ x }}>
          {items.map((item, i) => (
            <Figure key={item.id} item={item} focusable onFocus={() => focusItem(i)} />
          ))}
        </m.div>
      </div>
    </div>
  );
}
