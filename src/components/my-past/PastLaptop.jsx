import { getTranslations } from 'next-intl/server';

// ── The /my-past laptop preview (issue #224) ────────────────────────────────
// The university-era archive, shown LIVE inside a CSS MacBook frame: the
// screen is an <iframe src="/past">, so the visitor scrolls the real page —
// Lenis, GSAP reveals and all — without leaving /my-past. This works only
// because next.config.mjs sends `frame-ancestors 'self'` on /past (the
// site-wide CSP is 'none', which makes the browser render any embedding of
// /past as an empty screen).
//
// Server component on purpose: the frame is static markup and the iframe
// scrolls natively, so there is no client JS to ship. `loading="lazy"` (§5):
// the frame sits below the page title, and the archive is a whole document —
// it should not compete with this page's own first paint.
//
// The frame is deliberately in the ARCHIVE's palette, not this site's: the
// old portfolio's magenta-pink (#e033a5 / #c22085 on black — see
// public/past/css/past.css), with the outer glow carried by a drop-shadow
// FILTER on the wrapper so the shadow follows the lid + deck silhouette as
// one object instead of two stacked box-shadows.
//
// Layout is symmetric (centred flex / -mx-*), so there is nothing directional
// to mirror under RTL; the embedded document declares its own lang/dir.
export default async function PastLaptop({ locale }) {
  const t = await getTranslations({ locale, namespace: 'MyPast' });
  return (
    <figure className="mx-auto mt-12 w-full max-w-4xl px-4 sm:px-6">
      <div className="[filter:drop-shadow(0_30px_45px_rgba(224,51,165,0.30))_drop-shadow(0_4px_18px_rgba(224,51,165,0.22))]">
        {/* Lid: bezel around the screen, camera dot on the top edge. */}
        <div className="rounded-t-2xl border border-[#e033a5]/50 bg-[#150310] p-2 pt-1 sm:p-3 sm:pt-1.5">
          <div
            aria-hidden="true"
            className="mb-1 flex justify-center sm:mb-1.5"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#e033a5]/70 ring-1 ring-[#c22085]/40" />
          </div>
          <div className="aspect-[16/10] w-full overflow-hidden rounded-md border border-[#e033a5]/30 bg-black">
            {/* tabIndex={-1}: the framed archive is a pointer/scroll PREVIEW.
                A negative tabindex on an iframe removes the frame AND its
                browsing context from sequential focus, so Tab never dives
                into the archive's dozens of links here — which read as a
                2.1.2 keyboard trap with no 2.4.7 indicator on the frame
                (tests/a11y/keyboard.spec.js). The keyboard route into the
                archive is the "Enter" link right under this figure, which
                opens /past as a full page with its own focus order. */}
            <iframe
              src="/past"
              title={t('frameTitle')}
              loading="lazy"
              tabIndex={-1}
              className="h-full w-full border-0"
            />
          </div>
        </div>
        {/* Deck: the base, a touch wider than the lid, with the thumb notch. */}
        <div className="-mx-3 flex justify-center rounded-b-xl border border-t-0 border-[#e033a5]/50 bg-gradient-to-b from-[#31092a] via-[#1d0517] to-[#0d020a] pb-1.5 sm:-mx-5 sm:pb-2">
          <span
            aria-hidden="true"
            className="h-1.5 w-20 rounded-b-lg border-x border-b border-[#e033a5]/25 bg-black/70 sm:w-28"
          />
        </div>
      </div>
      {/* Caption in the archive's magenta family, not this site's #fc83ff
          pink — the page carries the OLD theme's trio (#2d9687 /
          #c22085+#e033a5 / #e9b171), so the main site's palette stays out
          of it. Lightened one step from the archive's #e033a5 hover
          magenta: axe resolves this text against the page's --background
          (#1b1b1b, not pure black), where #e033a5 measures 4.25:1 — under
          the 4.5:1 AA line for 14px text. #e84dab is the same hue at
          ~5.0:1 there (axe-verified on the a11y layer, 2026-12-18). */}
      <figcaption className="mt-5 text-center text-sm font-light tracking-wide text-[#e84dab]">
        {t('frameHint')}
      </figcaption>
    </figure>
  );
}
