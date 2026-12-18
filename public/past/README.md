# My Past — the archive (ma.codes/past)

A stand-alone, one-page restoration of the 2019–2024 portfolio
(github.com/MA1002643/muhammadabdullah-portfolio), element by element
(issue #224), and since 2026-12-13 **look-faithful to the original
stylesheets** (owner call: "copy the old portfolio byte by byte"): the
pure-black ground, the hero over its `background2.webp` backdrop (the
red-ruled HEADLINE marquee was retired on 2026-12-13, owner call; the
stat counters now stack their figure above its label on a responsive
grid), the centred teal titles over a 180px gold
underline with their `::after` captions ("Who I am" / "accomplishments" /
"my work" / "get in touch"), the bottom dock nav with the logo inside the
pill and its gold active circle, the typed roles line, Download CV and the
square social buttons, the chromeless magenta stat counters, the portrait
in its magenta-glow frame, the skills accordions with gold-track /
magenta-fill bars, the Education / Experience timelines inside the teal
glowing laptop (the old `.timeline` screen over its `.line`/`.lineone`
base), the certificate gallery with the original glass-floor
reflections, the two-face sliding neon project cards riding a scroll-snap
carousel, the teal-panel contact form with its magenta
inputs and centred `#gooey-button`, the 3D skewed magenta footer
monoliths, and the vertical gold→magenta→teal progress rail standing in
for the hidden scrollbar. It is served as plain static files from this
folder — it is **not** part of the Next.js build, has no build step, and
can be read top to bottom as it ships: `index.html`, `css/past.css`,
`js/past.js`, images in `images/` (recompressed into this folder's
900px-wide webp budget — the page images from the old repository, which
shipped them at 9.4 MB, the certificates from the current site's
`public/qualifications/` — plus the original 13 KB `background2.webp`
as shipped), plus the self-hosted animation stack in `vendor/`.

Deliberate departures from the original, each an improvement, none a
redesign: every icon the old site pulled from three icon CDNs is one inline
SVG sprite; the typed effect, counters, carousel and filters are hand-rolled
(no typed.js / jQuery / Swiper / mixitup); the contact form composes a
`mailto:` instead of posting to formsubmit.co; the
displayed email is the public contact address and the phone row is gone;
Download CV points at the present CV (`ma.codes/cv`); and the skills
accordions carry honest numbers (2026-12-13, owner's request) — the old
hand-typed proficiency bars (85% HTML, 60% Java never pushed anywhere, 0%
rows for languages never started) are replaced by two language groups
showing each language's live share of code across the owner's GitHub
repositories, forks excluded, re-targeted on load from `/api/github-stats`
over the static snapshot baked into the markup; the Designer group has no
GitHub signal and keeps its 2024 claims. On the same reasoning (2026-12-13,
owner's request), the Education / Experience timelines, the hero lede and
the about years figure carry the current, owner-verified record from the
main site's journey data (`src/app/data.js` `journeyData`, the
LinkedIn-sourced, CV-cross-checked record) rather than the timeline as it
last stood — the Adullam Homes Housing Association roles, C365Cloud,
Independent Projects, Student Ambassador and the corrected date spans
included. Keep the two in step: a role added to `journeyData` is added
here too. And on the same reasoning again (2026-12-14, owner's request),
the certificate gallery carries the main site's qualifications set
verbatim — the 49 cards of `src/components/qualifications/Carousel.jsx`
(`CARDS`), in its order, with its titles under each certificate and its
category tree (Education › School / College / University, Employment ›
Security / Tech) as filter bars over the coverflow (the images
recompressed from `public/qualifications/` to this folder's 900px-wide
budget) — rather than the 36 images the old site last showed. Keep these
in step too: a card added to `CARDS` is added here
(`tests/fitness/pastSite.test.js` enforces the match). And once more on
the same reasoning (2026-12-14, owner's request), the project cards carry
the CURRENT projects of ma.codes — one card per entry of
`src/app/data.js` `projectsData`, in its order — rather than the era's
four, riding a scroll-snap carousel paged like the certificate gallery.
Since 2026-12-15 each card opens an era-styled detail page at
`/past/projects/<slug>` (`projects/<slug>.html`, shared
`css/project.css` + `js/project.js`): the present-day project presented
exactly as the old site's `Projects/Project<n>.html` pages presented
theirs — the floating logo pill, the teal glowing laptop frame with its
rounded chin lines, the magenta `Role:` line, the centred uppercase
articles fading in on scroll — with every fact lifted from
`projectsData`. The card links stay INSIDE the frame (no
`target="_top"`: the pages answer `frame-ancestors 'self'`, so the
`/my-past` laptop browses into them); on the detail pages, every link
that leaves `/past/*` carries `target="_top"` instead. The
old filter bar returned a day later in the main site's own categories
(All / Web / System / AI / Mobile — each button a `category` value the
data declares, the era's Web / UI·UX / App tags having fit only its four
cards), and the projects the data marks `private: true` — in
development, no public repo or demo yet — wear an under-development
state: a decorative `images/under-development.svg` (gold dashed frame,
magenta gear, drawn in the archive's own palette) on the front face in
place of the icon, and the era Multisync card's dashed badge voice as
real text ("Under development") on the back. The old "Read More" case
files (Personal Website, SE Chatroom, IK Website) left with the era
cards — their stories live on in git history. Keep these in step too: a
project added to `projectsData` is added here, under its category, with
the in-development state tracking its `private` flag and its own
`projects/<slug>.html` detail page
(`tests/fitness/pastSite.test.js` enforces all of it). And one sizing
departure (2026-12-14, owner's call — the form was too big): the Message
Me panel is compacted — a 4-row message, tighter gaps and padding, Send
as a label-sized pill sharing a row with its mailto note, and the
contact grid split 1.15fr/1fr instead of the original 50/50 — keeping
the teal panel, glow and magenta inputs as shipped.

## How it is served

- `https://ma.codes/past` — an `afterFiles` rewrite in `next.config.mjs` maps
  the clean URL onto `public/past/index.html`, and `src/proxy.js` excludes
  `past` from the i18n middleware so the locale router never swallows it.
- Asset URLs inside the page are absolute (`/past/css/past.css`) so the page
  works identically at `/past` and `/past/index.html`.

## Dependencies, each justified in one sentence

| Dependency                                                                  | Why it earns its place                                                                                                                                                                                                                                                                                                                                                     |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Space Grotesk (`fonts/space-grotesk-latin.woff2`, self-hosted, OFL licence) | The display FALLBACK: the font stacks declare the original's own `"Ubuntu", sans-serif` (which the old site also never loaded — visitors without it installed fell through), and this single 22 KB variable woff2 (latin subset) is what the hero's variable-weight recede runs on wherever Ubuntu is absent, served same-origin so the page makes no third-party request. |
| GSAP 3.15 (`vendor/gsap.min.js`, self-hosted, GSAP standard licence)        | The animation engine behind every scroll scene — timelines, staggers and eases that CSS alone cannot sequence per section.                                                                                                                                                                                                                                                 |
| ScrollTrigger (`vendor/ScrollTrigger.min.js`, part of GSAP)                 | Binds each section's timeline to the scroll position: triggered scenes that reverse on the way back up, and scrubbed effects (the progress rule, the hero recede, the journey spine).                                                                                                                                                                                      |
| SplitText (`vendor/SplitText.min.js`, part of GSAP)                         | Splits the hero headline and section titles into masked characters for the typographic reveals, with its built-in `aria` handling keeping the text readable to assistive tech.                                                                                                                                                                                             |
| Lenis 1.3 (`vendor/lenis.min.js`, MIT)                                      | Inertial smooth scrolling fed into ScrollTrigger, so the scenes and the scroll feel like one instrument; it is not created under reduced motion. (The scroll bar — the old                                                                                                                                                                                                 |
| `#progressBarContainer`/`#progressBar`, restored exactly: `scale(1,         |
| progress)`squashing its`to top`gradient,`opacity = progress`, a             |
| click on the channel jumping there — is NOT a scene: it is a plain          |
| scroll listener that runs for every visitor, reduced motion included,       |
| because with the native scrollbar hidden it is the only scroll              |
| indicator the page has.)                                                    |

No CSS framework (a component kit would fight the hand-made design), and no
CDN — every file above is served from this folder. Scroll choreography is
GSAP + ScrollTrigger scenes built in `js/past.js`: the hero name
splitting in character by character and then thinning
toward weight 300 as it recedes, headings inked character by
character, the project cards dealing onto the table, and the certificate gallery
re-deriving the old Swiper coverflow (rotate 20°·offset, 200px depth,
inner-edge slide shadows, one shared 1200px perspective on the track)
from its own scroll position. The
interactive controls — accordions, tabs, filters, gallery paging, the typed
roles, the counters, the form — are plain vanilla JavaScript and work with
or without GSAP. If GSAP ever fails to load, `js/past.js` falls back to a
hand-rolled `IntersectionObserver` reveal; the nav scrollspy is an
`IntersectionObserver` in every mode, and anchor scrolling is CSS
`scroll-behavior` until Lenis takes it over.

## Accessibility and motion

- Skip link, landmarks, one `h1`, keyboard-reachable everything,
  `:focus-visible` styles, scrollspy via `aria-current`.
- All animation stops under `prefers-reduced-motion` (CSS gates the hidden
  initial state on `no-preference`; the script also stands down, including on
  a mid-visit settings change).
- Content is never hidden without JavaScript: the reveal styles apply only
  under an `html.js` class the script adds.

## Privacy

The page loads no analytics, sets no cookies, stores nothing, submits nothing
and makes no third-party request — the contact form composes a `mailto:` in
the visitor's own mail app, and every font, image and script is served from
this folder. The only network calls the script makes are three same-origin
reads of the main site's own API (`/api/github-stats`, `/api/github-skills`
and `/api/experience-summary`) to retarget the hero's stat counters — and,
from the first of them, the skills accordions' language shares — to
today's figures; all return public data about the site owner's GitHub account,
cached server-side and identical for every visitor — nothing about the
visitor is sent or looked up, and the figures endpoint is already disclosed
in `src/lib/privacy/inventory.js` ("The live build and repository figures").
Nothing here changes what the site collects, so the inventory needed no new
entry.
