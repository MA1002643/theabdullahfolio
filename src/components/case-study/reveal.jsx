'use client';

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { m } from 'framer-motion';
import { settleRunningLayers } from '@/lib/motion/settleRunningLayers';
import { usePageTransition } from '@/components/pageTransition/PageTransitionProvider';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useDirection } from '@/i18n/useDirection';
import { distance, dur, ease, riseTransition } from '@/lib/motion/caseStudy';
import { observeReadingBand } from './readingBand';

// The case study's entrance primitives (issue #31, M3 + M9).
//
// One rule from CLAUDE.md §6 shapes all of them: a trigger is STATE bound to
// `animate`, never a control started from an effect. `shown` flips once, and
// every element below re-renders to its `animate` target. That is what keeps
// the page whole in framer's static mode (the features chunk never arrived):
// there the elements render at the target from props, with no renderer.
//
// The server renders the hidden pose (`initial`). Two things undo it for a
// reader who never runs this code: the <noscript> rule CaseStudy.jsx emits,
// keyed on the data attributes set here, and static mode as above.

const RevealContext = createContext({ shown: true, forced: false });

/** Whether the nearest reveal scope has fired. Outside one, always true. */
export const useRevealShown = () => useContext(RevealContext).shown;

/**
 * Whether the nearest reveal scope was opened BY KEYBOARD FOCUS rather than
 * the viewport (a jump from the index or the ⌘K palette focuses the chapter
 * heading before the observer fires). While set, every entrance in the scope
 * collapses its delays and durations to zero, exactly like reduced motion:
 * the focused element must be visible the same frame, not after a cascade.
 */
export const useRevealForced = () => useContext(RevealContext).forced;

/**
 * True once `ref` first enters the viewport, then latched.
 *
 * An IntersectionObserver with `threshold: 0` and a bottom margin of 12 % of
 * the viewport HEIGHT, not a fraction of the element: a chapter taller than a
 * phone viewport can never show 30 % of itself at once, so a fractional
 * threshold would never fire there (the /uses Stack plate defect). The margin
 * goes through the reading-band helper, never a `-12%` literal: rootMargin
 * percentages resolve against the root's WIDTH on every side, so on a short,
 * wide viewport (1600×180) `-12%` is -192px of a 180px viewport — the band
 * has no height, nothing ever intersects, and the chapters stay hidden
 * (readingBand.js, defects table). The helper computes the margin in px and
 * rebuilds the observer when a resize changes it. The observed node is always
 * the OUTER wrapper; anything clipped to zero area lives inside it, because an
 * observer target that starts with a zero-area clip-path never intersects in
 * Chromium.
 */
export function useEnteredView(ref) {
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || entered) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setEntered(true);
      return undefined;
    }
    return observeReadingBand({
      elements: () => [el],
      onEntries: (entries) => {
        if (entries.some((e) => e.isIntersecting)) setEntered(true);
      },
      top: 0,
      bottom: 0.12,
    });
  }, [ref, entered]);
  return entered;
}

/**
 * Keyboard safety for a revealable block that holds a focusable element (the
 * facts plate's repository/demo anchors, a note card's read link). The links
 * stay in the tab order — tabbing is how a keyboard user reaches and scrolls
 * to them at all — but a Tab can land before the block's observer fires, or
 * mid-cascade, which would put focus on an element still at its hidden pose:
 * a focus ring on nothing (the /uses Bench defect, WCAG 2.4.11).
 *
 * Pass the block's own gate (`shown` WITHOUT `forced`), and spread the
 * returned `onFocus` on the wrapper: React's onFocus has focusin semantics,
 * so focus anywhere inside bubbles to it. Focus lands in one of the three
 * windows the /uses fix mapped (useStagedReveal.js, review 2026-11-08):
 *   · pending — the gate is shut: `forced` opens it, and the caller collapses
 *     every delay/duration to zero while it is set, so the focused element is
 *     visible the same frame;
 *   · running — the gate is open but tweens sit in their stagger delay or
 *     mid-flight: a new transition prop alone never reaches a running tween
 *     (its target has not changed), so they are settled explicitly
 *     (`settleRunningLayers`), and `forced` keeps any later change at 0s;
 *   · finished — nothing to do.
 * The entrance is choreography for readers, never a wait for the keyboard.
 */
export function useFocusReveal(revealed) {
  const [forced, setForced] = useState(false);
  // Layout effect, not passive, for the same reason as the /uses hook: updated
  // passively the ref trails `revealed` by a tick, so a focus landing just
  // after the reveal committed reads as "pending" on a block already playing.
  const revealedRef = useRef(revealed);
  useLayoutEffect(() => {
    revealedRef.current = revealed;
  }, [revealed]);
  const onFocus = useCallback((event) => {
    if (!revealedRef.current) {
      setForced(true);
      return;
    }
    if (settleRunningLayers(event.currentTarget)) setForced(true);
  }, []);
  return { forced, onFocus };
}

/**
 * A chapter's reveal scope: everything inside rises once the chapter enters.
 * The wrapper flags `data-cs-entered` on entry, which is what ignites the
 * chapter's ember divider (`.cs-chapter:has([data-cs-entered])::before`) —
 * a CSS transition keyed on state, so it needs no framer features at all.
 *
 * The scope is also a focus gate. A jump from the chapter index or the ⌘K
 * palette focuses the chapter's heading (tabIndex -1, Chapter.jsx) the same
 * tick it scrolls, which can land before the observer fires — focus on a
 * heading whose words still sit clipped at their hidden pose. Focus anywhere
 * inside (React's onFocus has focusin semantics) opens the gate THAT FRAME:
 * `forced` joins the flip, the scope's consumers collapse every delay and
 * duration to zero while it is set, and a focus landing mid-cascade settles
 * the running tweens instead (useFocusReveal maps the three windows).
 */
export function ChapterReveal({ className, children }) {
  const ref = useRef(null);
  const entered = useEnteredView(ref);
  const { forced, onFocus } = useFocusReveal(entered);
  const shown = entered || forced;
  return (
    <div ref={ref} onFocus={onFocus} data-cs-entered={shown ? '' : undefined} className={className}>
      <RevealContext.Provider value={{ shown, forced }}>{children}</RevealContext.Provider>
    </div>
  );
}

/**
 * The hero's reveal scope. It does not wait for the viewport (the hero is the
 * viewport); it waits for the Ember Passage to lift, so the entrance is not
 * played underneath the overlay (§5). After a direct load there is no
 * passage, and it fires on the first client render after hydration.
 *
 * It is a focus gate like ChapterReveal: the hero's outbound links are real
 * anchors, tabbable while the gate waits for the passage or sits in the
 * links' entrance delay, so a Tab could land focus on a link still at its
 * hidden pose. Focus anywhere inside (focusin on the `display: contents`
 * wrapper, which changes no layout) opens the gate that frame with the
 * scope's delays collapsed, or settles an entrance already running.
 */
export function HeroReveal({ children }) {
  const { transitioning } = usePageTransition();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const revealed = mounted && !transitioning;
  const { forced, onFocus } = useFocusReveal(revealed);
  const shown = revealed || forced;
  return (
    <div onFocus={onFocus} data-cs-revealed={shown ? '' : undefined} className="contents">
      <RevealContext.Provider value={{ shown, forced }}>{children}</RevealContext.Provider>
    </div>
  );
}

const RISE = {
  hidden: { opacity: 0, y: distance.rise },
  shown: { opacity: 1, y: 0 },
};

/**
 * One element of a choreographed entrance: it rises `distance.rise` px and
 * fades in when its scope fires, `order` steps after the scope's first
 * element (eyebrow → heading → body → media → secondary, §5).
 * Under reduced motion it is simply shown.
 */
export function Rise({ as = 'div', order = 0, delay, className, children, ...rest }) {
  const shown = useRevealShown();
  const forced = useRevealForced();
  const reduced = useReducedMotion();
  const Tag = m[as];
  const transition = reduced || forced
    ? { duration: 0 }
    : delay != null
      ? { duration: dur.slow, ease: ease.out, delay }
      : riseTransition(order);
  return (
    <Tag
      data-cs-rise=""
      className={className}
      initial="hidden"
      animate={shown ? 'shown' : 'hidden'}
      variants={RISE}
      transition={transition}
      {...rest}
    >
      {children}
    </Tag>
  );
}

/**
 * M9: media that opens from its reading-start edge while the image inside
 * settles from 1.08 to 1. The clip is on an INNER wrapper, so the outer
 * element, which is what the observer watches, always has its full area.
 */
export function ClipMedia({ className, innerClassName, order = 0, children }) {
  const ref = useRef(null);
  const entered = useEnteredView(ref);
  const scoped = useRevealShown();
  const forced = useRevealForced();
  // A forced scope (keyboard focus opened the gate) overrides the media's own
  // observer too: the jump scrolled the chapter into place, and a clip still
  // waiting on its own intersection would leave a visible hole in a chapter
  // whose text is already settled.
  const shown = (entered || forced) && scoped;
  const reduced = useReducedMotion();
  const { isRtl } = useDirection();
  const closed = isRtl ? 'inset(0% 0% 0% 100%)' : 'inset(0% 100% 0% 0%)';
  const transition = reduced || forced
    ? { duration: 0 }
    : { duration: dur.hero, ease: ease.out, delay: order * 0.08 };
  return (
    <div ref={ref} className={className}>
      <m.div
        data-cs-clip=""
        className="h-full w-full overflow-clip"
        initial={{ clipPath: closed }}
        animate={{ clipPath: shown ? 'inset(0% 0% 0% 0%)' : closed }}
        transition={transition}
      >
        <m.div
          data-cs-clip=""
          className={innerClassName ?? 'h-full w-full'}
          initial={{ scale: 1.08 }}
          animate={{ scale: shown ? 1 : 1.08 }}
          transition={transition}
        >
          {children}
        </m.div>
      </m.div>
    </div>
  );
}
