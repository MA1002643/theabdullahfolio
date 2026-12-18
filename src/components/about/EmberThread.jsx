"use client";

import { useEffect, useRef, useState } from "react";
import {
  m,
  useMotionValueEvent,
  useScroll,
  useSpring,
  useTransform,
} from "framer-motion";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useStaticMotion } from "@/components/motion/useStaticMotion";

// The ember thread — a molten seam the reader FORGES down the about page's
// start gutter by scrolling. Four coordinated layers, all driven by one
// scroll-linked spring:
//
//   · the seam itself draws on (SVG pathLength scrubbed by scroll, smoothed
//     by a spring so it pours rather than steps), gold at the top cooling to
//     the site ember (#ff6d05) at the bottom, over a faint full-length track
//     so the unforged remainder reads as intent, not absence;
//   · a molten HEAD rides the draw tip (`top` from the same spring), pulsing
//     while the seam is actively pouring;
//   · four coal NODES rest dim along the track and IGNITE — fade + swell —
//     as the head passes each one (per-node useTransform windows over the
//     same progress), so the thread marks how far down the page you've read;
//   · SPARKS lift off the head only while the reader is actually scrolling —
//     a velocity gate (any spring movement arms `forging`, a short cool-down
//     disarms it), so the thread works at rest and *burns* under motion.
//
// Decorative throughout: the wrapper is aria-hidden + pointer-events-none and
// carries no text, no command, no landmark. It lives in the section's inline
// padding gutter (see the mount in index.jsx), under the cards' z-order.
//
// Reduced motion: scroll-scrubbed SPATIAL drawing + a traveling glow are
// exactly the category the setting suppresses (same call as the aurora and
// the journey dial's winding — unlike RevealWord's opacity-only scrub, this
// one moves). The thread renders as a STILL ornament instead: fully drawn,
// nodes lit, head and sparks invisible, nothing animating.
//
// Static motion mode (framer's features never arrived, issue #200): nothing
// subscribes to a MotionValue there — the seam would freeze at its first
// sample (drawn ≈ 0, i.e. hidden) and the head would park wherever it was
// read. `useStaticMotion()` swaps every MotionValue style for the same plain
// values the reduced-motion ornament uses, so the fallback shows the complete
// thread rather than a frozen absence. The DOM shape is identical in all
// modes (only styles change), keeping hydration stable for reduced-motion
// visitors, whose first client render matches the server (issue #92).

const EMBER = "#ff6d05"; // title ember (site colour voices)
const GOLD = "#ffd27d"; // the years card's employment gold

// Node resting positions, as fractions of the seam. Decorative rhythm, not
// measured card anchors: card rows reflow per breakpoint and per data load,
// and a ResizeObserver chasing them would buy precision nobody can perceive
// on a hairline gutter ornament.
const NODE_FRACTIONS = [0.16, 0.4, 0.64, 0.88];

// Spark fan: inline drift (px), lift (px) and loop phase (s) per spark. The
// drift is symmetric about the seam so the fan has no reading direction and
// needs no RTL mirroring.
const SPARKS = [
  { id: "a", dx: -7, lift: -20, delay: 0 },
  { id: "b", dx: 2, lift: -26, delay: 0.22 },
  { id: "c", dx: 8, lift: -18, delay: 0.45 },
];

// NaN-safe: a zero-height measurement (the section mid-mount, or a test DOM
// with no layout) divides to NaN, which would otherwise print "NaN%" into
// the head's `top`.
const clamp01 = (v) => (Number.isFinite(v) ? Math.min(Math.max(v, 0), 1) : 0);

// One coal on the track. Ignition is a narrow window of the shared progress
// ending at the node's own position, so the swell completes exactly as the
// head arrives — the head "lights" it. Must be its own component: the
// per-node useTransform is a hook, and hooks cannot sit in the parent's map.
function ThreadNode({ fraction, drawn, still }) {
  const ignition = useTransform(
    drawn,
    [Math.max(fraction - 0.07, 0), fraction],
    [0, 1],
  );
  const swell = useTransform(ignition, [0, 1], [0.4, 1]);
  return (
    <span
      className="absolute left-1/2 h-0 w-0"
      style={{ top: `${fraction * 100}%` }}
    >
      {/* Resting coal — always present, dim, so the unlit nodes read as the
          track's graduations rather than popping from nothing. */}
      <span
        className="absolute h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{ background: "rgba(255, 210, 125, 0.25)" }}
      />
      {/* Ignited core — lit by the passing head. Still modes hold it lit. */}
      <m.span
        className="absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
        style={{
          background: EMBER,
          boxShadow: `0 0 8px ${EMBER}b3, 0 0 18px ${EMBER}59`,
          opacity: still ? 1 : ignition,
          scale: still ? 1 : swell,
        }}
      />
    </span>
  );
}

/**
 * @param {{ targetRef: import('react').RefObject<HTMLElement> }} props
 *   `targetRef` is the about <section>; the seam's progress is that
 *   element's travel through the viewport, so the thread completes as the
 *   section's end scrolls past — not at raw document end.
 */
export default function EmberThread({ targetRef }) {
  const prefersReducedMotion = useReducedMotion();
  const staticMotion = useStaticMotion();
  const still = prefersReducedMotion || staticMotion;

  // Progress 0 → 1 as the section travels the viewport. The 0.85/0.55
  // offsets put the "forge line" in the reader's natural focus band: the
  // seam starts pouring as the section clears the fold and completes while
  // its tail is still comfortably on screen.
  const { scrollYProgress } = useScroll({
    target: targetRef,
    offset: ["start 0.85", "end 0.55"],
  });
  // One spring smooths the scrub for every subscriber (seam, glow, head,
  // nodes), so a flick of the wheel pours rather than teleports.
  const drawn = useSpring(scrollYProgress, {
    stiffness: 85,
    damping: 24,
    mass: 0.5,
  });

  // Velocity gate for the sparks + head pulse: any movement of the spring
  // arms `forging`; a short cool-down after the last movement disarms it.
  // State (not a MotionValue) on purpose — the spark loops are described by
  // `animate` PROPS bound to it (§6: triggers reach `m.*` through props, so
  // a trigger that fires before the features chunk lands is replayed when
  // they arrive instead of lost). React bails out of the repeated
  // `setForging(true)` writes while already true.
  const [forging, setForging] = useState(false);
  const coolTimer = useRef(null);
  useMotionValueEvent(drawn, "change", () => {
    if (still) return;
    setForging(true);
    clearTimeout(coolTimer.current);
    coolTimer.current = setTimeout(() => setForging(false), 220);
  });
  useEffect(() => () => clearTimeout(coolTimer.current), []);

  // Head placement + appearance. Plain values in the still modes — a
  // MotionValue in `style` would freeze at its first reading there (§6).
  const headTopScrubbed = useTransform(drawn, (v) => `${clamp01(v) * 100}%`);
  const headOpacityScrubbed = useTransform(drawn, [0, 0.015], [0, 1]);
  const headTop = still ? "100%" : headTopScrubbed;
  const headOpacity = still ? 0 : headOpacityScrubbed;

  // The seam's draw-on. framer only honours `pathLength` as a MotionValue in
  // `style` (a plain number there is dropped, in static mode and out of it —
  // measured in tests/component/emberThread.test.jsx's history), so the two
  // channels split: live mode scrubs a MotionValue through `style`, the still
  // modes describe the finished seam through `initial`/`animate`, which both
  // the real renderer and the static fallback honour. `initial` in live mode
  // is a hair above 0 so the server render and the pre-features paint show no
  // seam, not a complete one (an `m.*` shows its `initial` until the features
  // chunk lands, §6).
  const seamDraw = still
    ? { initial: { pathLength: 1 }, animate: { pathLength: 1 } }
    : { initial: { pathLength: 0.001 }, style: { pathLength: drawn } };

  return (
    // The mount (index.jsx) owns position + visibility; this column is a
    // fixed 24px wide so node halos and spark drift stay inside the gutter.
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-y-0 hidden w-6 sm:block"
      style={{
        // Centre the column on the midline of the section's inline padding:
        // half the section's own fluid inset (see the <section> padding note
        // in index.jsx), pulled back by half this column's width. Logical
        // inset + logical margin, so the thread mirrors to the right gutter
        // under RTL by itself.
        insetInlineStart:
          "calc((2.5rem + 4.5rem * var(--abt-t, 1)) * var(--fluid-scale, 1) / 2)",
        marginInlineStart: "-0.75rem",
      }}
    >
      {/* The seam. preserveAspectRatio="none" stretches the 100-unit viewBox
          over the section's full height; non-scaling strokes keep the line a
          true 2px however tall the section renders. pathLength is framer's
          normalised draw-on, scrubbed by the spring. */}
      <svg
        className="h-full w-full"
        viewBox="0 0 24 100"
        preserveAspectRatio="none"
        fill="none"
      >
        <defs>
          <linearGradient id="abt-ember-thread" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={GOLD} />
            <stop offset="0.55" stopColor="#ffaa2a" />
            <stop offset="1" stopColor={EMBER} />
          </linearGradient>
        </defs>
        {/* Full-length track: the cold, unforged seam. */}
        <line
          x1="12"
          y1="0"
          x2="12"
          y2="100"
          stroke="rgba(255, 210, 125, 0.12)"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
        {/* Molten halo under the drawn seam — a fatter, blurred twin drawn
            first so the seam reads as heat, not a wire. */}
        <m.line
          x1="12"
          y1="0"
          x2="12"
          y2="100"
          stroke={EMBER}
          strokeWidth="5"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          {...seamDraw}
          style={{ ...seamDraw.style, filter: "blur(3px)", opacity: 0.3 }}
        />
        {/* The seam itself, gold cooling to ember down the page. */}
        <m.line
          x1="12"
          y1="0"
          x2="12"
          y2="100"
          stroke="url(#abt-ember-thread)"
          strokeWidth="2"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
          {...seamDraw}
        />
      </svg>

      {/* The coals. */}
      {NODE_FRACTIONS.map((fraction) => (
        <ThreadNode key={fraction} fraction={fraction} drawn={drawn} still={still} />
      ))}

      {/* The molten head + its sparks, riding the draw tip. Rendered in every
          mode (DOM parity for hydration) but invisible when still. */}
      <m.span
        className="absolute left-1/2 h-0 w-0"
        style={{ top: headTop, opacity: headOpacity }}
      >
        <m.span
          className="absolute h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            background: GOLD,
            boxShadow: `0 0 10px ${EMBER}, 0 0 22px ${EMBER}99`,
          }}
          // Pulse only while pouring; at rest the head settles to a steady
          // glow. Keyframes described by props, so a late features chunk
          // picks the loop up instead of losing it (§6).
          animate={forging ? { scale: [1, 1.35, 1] } : { scale: 1 }}
          transition={
            forging
              ? { duration: 0.5, repeat: Infinity, ease: "easeInOut" }
              : { duration: 0.3, ease: "easeOut" }
          }
        />
        {SPARKS.map(({ id, dx, lift, delay }) => (
          <m.span
            key={id}
            className="absolute h-[3px] w-[3px] -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ background: GOLD, boxShadow: `0 0 6px ${EMBER}` }}
            initial={{ opacity: 0 }}
            animate={
              forging
                ? { opacity: [0, 0.9, 0], y: [0, lift], x: [0, dx] }
                : { opacity: 0, y: 0, x: 0 }
            }
            transition={
              forging
                ? { duration: 0.8, repeat: Infinity, delay, ease: "easeOut" }
                : { duration: 0.2 }
            }
          />
        ))}
      </m.span>
    </div>
  );
}
