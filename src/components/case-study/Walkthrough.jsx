'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { m } from 'framer-motion';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { dur, ease } from '@/lib/motion/caseStudy';
import { observeReadingBand } from './readingBand';
import { ClipMedia, Rise } from './reveal';

// M5: pinned walkthrough (issue #31). On a wide screen a sticky media panel
// sits at the reading END, and the steps scroll past at the start; the step
// crossing the middle of the viewport owns the panel. Grid order alone puts
// the panel on the left under right to left, with no extra rule.
//
// The panel switches which slide is shown with `animate` bound to the active
// index: a crossfade plus a clip opening from the top. Slides mount as they
// are needed — the active step's and, as a warm-up, the next step's — and a
// slide once mounted stays mounted, so an image that has loaded never
// reloads. Mounting is the download gate: the frame is sticky and inactive
// slides are hidden only by opacity and clipping, neither of which stops an
// intersection, so native lazy loading would fetch every mounted slide the
// moment the panel nears the viewport. In static mode (features never
// arrived) a slide mounted later still renders at its `animate` target,
// recomputed from props on every render; a slide that mounts already active
// also starts `initial` at SHOWN, so it is visible even while the features
// chunk is late.
//
// On a narrow screen, and under reduced motion at any width, the panel is
// hidden by CSS and each step shows its own image inline above its text
// (`.cs-walk` in globals.css): no pinning, nothing to follow.

const SHOWN = { opacity: 1, clipPath: 'inset(0% 0% 0% 0%)' };
const HIDDEN = { opacity: 0, clipPath: 'inset(0% 0% 100% 0%)' };

export default function Walkthrough({ steps, counters }) {
  const [active, setActive] = useState(0);
  // Panel slides whose image may download: visited steps plus one warmed
  // ahead. Grows only — a visited slide keeps its mount so it never reloads.
  const [mounted, setMounted] = useState(() => new Set(steps.length > 1 ? [0, 1] : [0]));
  const stepRefs = useRef([]);
  const reduced = useReducedMotion();

  useEffect(() => {
    // A 1px band at the vertical centre: exactly one step crosses it. The
    // band helper computes the margins in px from the viewport height and
    // rebuilds the observer on resize — a vertical percentage rootMargin
    // resolves against the root's WIDTH and carves no band at all on a
    // viewport wider than tall (readingBand.js, defects table).
    return observeReadingBand({
      elements: () => stepRefs.current,
      onEntries: (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const index = Number(entry.target.dataset.step);
          setActive(index);
          setMounted((prev) => {
            const last = Math.min(index + 1, steps.length - 1);
            if (prev.has(index) && prev.has(last)) return prev;
            const next = new Set(prev);
            next.add(index);
            next.add(last);
            return next;
          });
        }
      },
      top: 0.5,
      bottom: 0.5,
    });
  }, [steps.length]);

  const transition = reduced ? { duration: 0 } : { duration: dur.slow, ease: ease.out };

  return (
    <div className="cs-walk">
      <ol className="cs-walk__steps">
        {steps.map((step, i) => (
          <li
            key={step.id}
            ref={(el) => (stepRefs.current[i] = el)}
            data-step={i}
            data-active={i === active ? '' : undefined}
            className="cs-walk__step"
          >
            {step.media ? (
              // M9: the inline image opens from its reading-start edge while
              // the picture settles from 1.08 to 1 (ClipMedia). The bordered
              // box stays the observed OUTER element; the animated clip lives
              // inside it. The box's own `overflow: clip` + radius round the
              // corners, so the image needs no radius of its own.
              <ClipMedia className="cs-walk__inline">
                <Image
                  src={step.media.src}
                  alt={step.media.alt}
                  width={1440}
                  height={900}
                  sizes="(min-width: 1024px) 60vw, 100vw"
                  className="h-auto w-full"
                />
              </ClipMedia>
            ) : null}
            <Rise order={0}>
              <p className="cs-eyebrow" aria-hidden="true">
                {counters[i]}
              </p>
              <h3 className="cs-walk__title">{step.title}</h3>
              <p className="cs-body">{step.body}</p>
            </Rise>
          </li>
        ))}
      </ol>

      <div className="cs-walk__panel" aria-hidden="true">
        {/* M9 again: the frame — the walkthrough's media on a wide screen —
            opens from its reading-start edge with the 1.08 settle when it
            first scrolls in. The slides' own clip+fade is the SWITCH between
            steps, not the entrance, so the two compose: ClipMedia plays once
            around the whole plate, the crossfade keeps running inside it.
            (The scale wrapper is a containing block, so the absolute slides
            anchor to it; it fills the frame, so their inset is unchanged.) */}
        <ClipMedia className="cs-walk__frame">
          {steps.map((step, i) =>
            step.media && mounted.has(i) ? (
              <m.div
                key={step.id}
                className="cs-walk__slide"
                initial={i === active ? SHOWN : HIDDEN}
                animate={i === active ? SHOWN : HIDDEN}
                transition={transition}
              >
                <Image
                  src={step.media.src}
                  alt=""
                  width={1440}
                  height={900}
                  sizes="50vw"
                  className="h-full w-full object-cover object-top"
                />
              </m.div>
            ) : null,
          )}
          <p className="cs-walk__count">
            {counters[active]}
          </p>
        </ClipMedia>
      </div>
    </div>
  );
}
