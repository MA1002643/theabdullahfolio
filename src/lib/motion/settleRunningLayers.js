'use client';

import { visualElementStore } from 'framer-motion';

// Shared by the /uses staged reveals (useStagedReveal.js) and the case-study
// focus reveals (case-study/reveal.jsx): when keyboard focus lands inside a
// block whose entrance is RUNNING — framer tweens in their stagger delay or
// mid-flight — a new `transition` prop alone cannot land them, because framer
// re-animates only values whose target changed and the targets have not. The
// running tweens must be settled explicitly. Lifted out of useStagedReveal.js
// on 2026-12-06 so the case study does not import the /uses plate chunk for
// one function.

/**
 * Jump every framer tween running under `root` (the root included) to its end.
 * Returns whether any was running, i.e. whether the reveal had not finished.
 *
 * Goes through framer's own visual elements, so the motion values the layers
 * render from are the ones that land: nothing writes to `style` behind framer's
 * back, and nothing can overwrite the result on the next frame.
 *
 * Where a layer comes to rest is read from the layer's own `animate` prop
 * (`restingValue`), which is framer's public API, and the value is jumped
 * there. Not from the running animation object: its shape is internal and
 * changes between majors. The first cut read `animation.resolved`, which
 * framer 11 has and framer 14 (the version this repo pins) does not, so in CI
 * the tween was merely stopped mid-way while a stale local install passed.
 * `animation.complete()` is only the fallback for a value the prop does not
 * name: framer 14 completes correctly, but framer 11 completed a tween still
 * in its delay on its FIRST keyframe.
 */
export function settleRunningLayers(root) {
  if (!root) return false;
  let running = false;
  const nodes = [root, ...root.querySelectorAll('*')];
  for (const node of nodes) {
    const visual = visualElementStore.get(node);
    if (!visual) continue;
    visual.values.forEach((value, key) => {
      if (!value.isAnimating()) return;
      running = true;
      const target = restingValue(visual, key);
      if (target == null) {
        value.animation?.complete?.();
        return;
      }
      value.jump(target);
    });
  }
  return running;
}

/**
 * The value `key` comes to rest at, from the element's `animate` prop: a
 * target object, or a variant label resolved through `variants`. A keyframe
 * list rests on its last entry (the Bench caret's `[0, 1, 1, 0]` ends dark).
 * `undefined` when the prop does not say (a function variant, or no prop).
 */
function restingValue(visual, key) {
  const props = visual.getProps?.() ?? {};
  let target = props.animate;
  if (Array.isArray(target)) target = target.at(-1);
  if (typeof target === 'string') target = props.variants?.[target];
  if (!target || typeof target !== 'object') return undefined;
  const value = target[key];
  return Array.isArray(value) ? value.at(-1) : value;
}
