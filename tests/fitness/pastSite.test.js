import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// The static university-era archive (issue #224) — public/past/ — is OUTSIDE
// the Next build, so none of the app's gates (routeRegistry, axe, the
// pseudo-locale run) ever see it. These are the structural promises the
// archive makes, as executable rules:
//
//   • one page, one <h1>, and every nav anchor lands on a real section id;
//   • fully self-contained: no third-party script, style or font — every
//     asset it references lives in public/past/ and is root-absolute (the
//     page is served at BOTH /past and /past/index.html, so a relative URL
//     would break at one of them);
//   • content is never hidden from no-JS readers, and all animation stands
//     down under prefers-reduced-motion;
//   • the clean URL stays wired: the afterFiles rewrite in next.config.mjs
//     and the `past` exclusion in the proxy matcher (the half asserted here;
//     tests/unit/i18nProxy.test.js asserts the matcher's behaviour).

const ROOT = process.cwd();
const PAST = join(ROOT, 'public', 'past');
const html = readFileSync(join(PAST, 'index.html'), 'utf8');
const css = readFileSync(join(PAST, 'css', 'past.css'), 'utf8');
const js = readFileSync(join(PAST, 'js', 'past.js'), 'utf8');

// &amp; must decode LAST: a literal `&amp;lt;` is the text "&lt;", and
// decoding the ampersand first would unescape it twice, into "<".
const decode = (s) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

describe('the archive page (public/past/index.html)', () => {
  it('has exactly one <h1>', () => {
    expect(html.match(/<h1[\s>]/g)).toHaveLength(1);
  });

  it('declares lang, a title, a meta description and the canonical /past URL', () => {
    expect(html).toMatch(/<html lang="en"/);
    expect(html).toMatch(/<title>[^<]+<\/title>/);
    expect(html).toMatch(/<meta\s+name="description"/);
    expect(html).toContain(
      '<link rel="canonical" href="https://ma.codes/past" />',
    );
  });

  it('gives every nav anchor a matching section id', () => {
    const anchors = [...html.matchAll(/class="nav-links"[\s\S]*?<\/ul>/g)]
      .flatMap((block) => [...block[0].matchAll(/href="#([^"]+)"/g)])
      .map((m) => m[1]);
    expect(anchors.length).toBeGreaterThanOrEqual(5);
    for (const id of anchors) {
      expect(html, `nav anchor #${id} needs a section with that id`).toMatch(
        new RegExp(`id="${id}"`),
      );
    }
  });

  it('starts with a skip link', () => {
    expect(html).toMatch(/<a class="skip-link" href="#/);
  });

  it('references no cross-origin script, stylesheet or font', () => {
    // Every executable or style resource must be same-origin: the page's
    // promise is "no framework, no CDN, no third-party request".
    expect(html).not.toMatch(/<script[^>]+src="(?!\/past\/)/);
    expect(html).not.toMatch(
      /<link[^>]+rel="stylesheet"[^>]+href="(?!\/past\/)/,
    );
    expect(html).not.toMatch(
      /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\./,
    );
    expect(css).not.toMatch(/url\(\s*['"]?https?:/);
  });

  it('references only assets that exist, by root-absolute /past/ paths', () => {
    const refs = [
      ...[...html.matchAll(/(?:src|href)="(\/past\/[^"]+)"/g)].map((m) => m[1]),
      ...[...css.matchAll(/url\(['"]?(\/past\/[^'")]+)['"]?\)/g)].map(
        (m) => m[1],
      ),
    ];
    expect(refs.length).toBeGreaterThanOrEqual(3); // css, js, font at least
    for (const ref of refs) {
      // A clean era-page URL (/past/projects/<slug>) is served by the
      // afterFiles rewrite from its literal .html file.
      const file = /^\/past\/projects\/[a-z0-9-]+$/.test(ref)
        ? `${ref}.html`
        : ref;
      expect(existsSync(join(ROOT, 'public', file)), `${ref} must exist`).toBe(
        true,
      );
    }
  });
});

describe('the live stat counters stay wired to the same-origin API', () => {
  // The four hero counters carry the era's hard-coded figures in data-count
  // (the no-JS / offline / API-failure fallback) and a data-live key naming
  // the GitHub-derived metric past.js retargets them to. Both halves must
  // agree: a key in the HTML that the script never reads is a counter that
  // silently stops updating, and the script must only ever call the site's
  // own /api/ (the page's promise is "no third-party request").
  it('gives every data-live counter a hard-coded data-count fallback', () => {
    const liveCounts = [
      ...html.matchAll(/<dd[^>]*data-live="([^"]+)"[^>]*>/g),
    ].map((m) => m[0]);
    expect(liveCounts.length).toBeGreaterThanOrEqual(4);
    for (const tag of liveCounts) {
      expect(tag, `${tag} needs a data-count fallback`).toMatch(
        /data-count="\d+"/,
      );
    }
  });

  it('has past.js handle every data-live key the HTML declares', () => {
    const keys = [...html.matchAll(/data-live="([^"]+)"/g)].map((m) => m[1]);
    expect(new Set(keys).size).toBe(keys.length); // keys are unique
    for (const key of keys) {
      expect(js, `past.js must read liveEls.${key}`).toContain(
        `liveEls.${key}`,
      );
    }
  });

  it('fetches only same-origin /api/ URLs', () => {
    const fetched = [...js.matchAll(/fetch\(\s*(['"`])([^'"`]*)\1/g)].map(
      (m) => m[2],
    );
    const fetchedVar = [...js.matchAll(/getJSON\(\s*'([^']+)'/g)].map(
      (m) => m[1],
    );
    const urls = [...fetched, ...fetchedVar].filter(Boolean);
    expect(urls.length).toBeGreaterThanOrEqual(2);
    for (const url of urls) {
      expect(url, `${url} must be a same-origin /api/ path`).toMatch(
        /^\/api\//,
      );
    }
  });
});

describe('the archive stands down for no-JS and reduced-motion visitors', () => {
  it('only hides reveal targets under html.js AND no-preference', () => {
    // The hidden initial state must sit inside the no-preference media query
    // and behind the .js class the script adds — remove either gate and a
    // no-JS or reduced-motion reader gets an invisible page.
    const gate = css.match(
      /@media \(prefers-reduced-motion: no-preference\)\s*{[\s\S]*?html\.js \[data-reveal\]\s*{[\s\S]*?opacity: 0/,
    );
    expect(
      gate,
      'reveal hiding must be gated on html.js inside no-preference',
    ).not.toBeNull();
    // And nowhere outside that gate may [data-reveal] start hidden.
    expect(css.match(/\[data-reveal\]/g).length).toBe(
      css.match(/html\.js \[data-reveal\]/g).length,
    );
  });

  it('disables smooth scrolling under prefers-reduced-motion', () => {
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*{\s*html\s*{\s*scroll-behavior: auto/,
    );
  });

  it('has the script add the js class and respect reduced motion', () => {
    expect(js).toContain("documentElement.classList.add('js')");
    expect(js).toContain('prefers-reduced-motion: reduce');
    // The mid-visit settings change is honoured too.
    expect(js).toMatch(/addEventListener\('change'/);
  });

  it('refreshes the trigger map as lazy images land', () => {
    // Defect (2026-12-14): the only ScrollTrigger.refresh() after setup ran
    // on window 'load' — but the archive's ~50 loading="lazy" images land
    // (and re-shape the page) only as the visitor nears them, long after
    // 'load'. The trigger map then went stale: a visitor restored deep into
    // the document (a reload mid-page, the /my-past laptop frame) could sit
    // PAST the certificate gallery's cached reveal start, and the whole
    // Qualification carousel stayed at autoAlpha 0 — a blank hole between
    // the section head and Projects, healed only by scrolling back and
    // forth. The script must subscribe to late image loads and refresh.
    const handler = js.indexOf('var onLateImage');
    const subscribe = js.indexOf("addEventListener('load', onLateImage");
    expect(
      handler,
      'past.js must define the late-image handler',
    ).toBeGreaterThan(-1);
    expect(
      subscribe,
      'late images must be subscribed to the handler',
    ).toBeGreaterThan(handler);
    expect(
      js.slice(handler, subscribe),
      'the late-image handler must refresh ScrollTrigger',
    ).toContain('ScrollTrigger.refresh()');
  });

  it('builds the hero scrub only after the entrance reveals the name', () => {
    // Defect (2026-12-13): the hero's scroll-scrub recede (the fontWeight
    // tween) was created at scene setup, OUTSIDE the font-gated runHero.
    // A scrub tween captures its start values on its first render, so a
    // visitor who scrolled before document.fonts.ready resolved had it
    // capture the h1 while the entrance still held it at autoAlpha: 0 —
    // the name then scrubbed 0 → 0.2 and NEVER appeared. The tween must
    // be declared inside runHero (between its definition and the
    // fonts.ready call that schedules it), after the autoAlpha: 1 set.
    const runHero = js.indexOf('var runHero');
    const scrub = js.indexOf('fontWeight: 300');
    const fontsGate = js.indexOf('document.fonts.ready');
    expect(runHero).toBeGreaterThan(-1);
    expect(scrub).toBeGreaterThan(runHero);
    expect(fontsGate).toBeGreaterThan(scrub);
  });
});

describe('the scroll bar is the old #progressBar, restored (owner call, 2026-12-14)', () => {
  // The native scrollbar is hidden; the old site's #progressBarContainer/
  // #progressBar pair is the scroll indicator, restored verbatim: the
  // full-height `to top` gradient squashed by scale(1, progress) from the
  // top edge (gold always at the growing edge), fading in with progress,
  // and a click on the channel jumps the page to that point.
  it('keeps the old container/fill pair in the HTML', () => {
    expect(html).toContain('id="progressBarContainer"');
    expect(html).toContain('id="progressBar"');
  });

  it('paints the old to-top gradient, squashed from the top edge', () => {
    const fill = css.match(/#progressBar\s*\{[^}]*\}/);
    expect(fill).not.toBeNull();
    expect(fill[0]).toMatch(
      /linear-gradient\(to top, var\(--accent\), var\(--btn\), var\(--teal\)\)/,
    );
    expect(fill[0]).toContain('transform-origin: top center');
    expect(fill[0]).toContain('opacity: 0');
  });

  it('drives it for every visitor, outside the motion gate', () => {
    // The updater (transform + opacity = progress, click-to-jump) must sit
    // in the interactive half, before the gsap.matchMedia no-preference
    // gate: inside it, reduced-motion visitors — whose native scrollbar is
    // hidden too — would have no scroll indicator at all.
    const updater = js.indexOf("getElementById('progressBar')");
    const gate = js.indexOf('prefers-reduced-motion: no-preference');
    expect(updater).toBeGreaterThan(-1);
    expect(updater).toBeLessThan(gate);
    expect(js).toMatch(/'scale\(1,' \+ progress/);
    expect(js).toContain('progressBar.style.opacity');
    expect(js).toMatch(/progressRail\.addEventListener\('click'/);
  });
});

describe('the clean /past URL stays wired', () => {
  it('next.config.mjs rewrites /past onto the static file', () => {
    const config = readFileSync(join(ROOT, 'next.config.mjs'), 'utf8');
    expect(config).toMatch(
      /afterFiles:\s*\[\s*{\s*source: '\/past', destination: '\/past\/index\.html' }/,
    );
  });

  it('the proxy matcher excludes the past segment', () => {
    const proxy = readFileSync(join(ROOT, 'src', 'proxy.js'), 'utf8');
    expect(proxy).toMatch(/\(\?:api\|og\|past\)/);
  });
});

describe('the era laptop screens scroll under Lenis', () => {
  it('every .era-screen carries data-lenis-prevent', () => {
    // Lenis listens for wheel on the whole page and preventDefaults it to
    // drive its own smooth scroll — so a nested overflow scroller never
    // receives the browser's native default action, and content inside the
    // laptop screen simply does not move under a mouse wheel. The attribute
    // is Lenis's own escape hatch: events inside it are left to the browser.
    const screens = html.match(/class="era-screen"[^>]*/g) ?? [];
    expect(screens.length).toBeGreaterThanOrEqual(2);
    const openTags = [...html.matchAll(/<div\s+class="era-screen"[\s\S]*?>/g)];
    expect(openTags.length).toBe(screens.length);
    for (const [tag] of openTags) {
      expect(
        tag,
        'an era-screen without data-lenis-prevent cannot be wheel-scrolled',
      ).toContain('data-lenis-prevent');
    }
  });
});

describe('the certificate gallery mirrors the main site (owner call, 2026-12-14)', () => {
  // The archive shows the qualifications as the main site keeps them:
  // the CARDS of src/components/qualifications/Carousel.jsx, in order,
  // under its category tree. Like the journey timelines, the two are kept
  // in step by hand — this block is the gate that notices when they drift.
  const carousel = readFileSync(
    join(ROOT, 'src', 'components', 'qualifications', 'Carousel.jsx'),
    'utf8',
  );
  const cards = [
    ...carousel
      .match(/export const CARDS = \[([\s\S]*?)\n\];/)[1]
      .matchAll(
        /\{\s*id:\s*\d+,\s*title:\s*'((?:[^'\\]|\\.)*)',\s*category:\s*'([^']+)',\s*sub:\s*'([^']+)',\s*img:\s*'([^']+)',\s*\}/g,
      ),
  ].map((m) => ({
    title: m[1].replace(/\\'/g, "'"),
    category: m[2].toLowerCase(),
    sub: m[3].toLowerCase(),
    file: m[4].split('/').pop(),
  }));

  const certs = [
    ...html.matchAll(
      // Prettier may break a long <span> across lines ('…"\n>'), so the
      // tag ends are matched loosely.
      /<li class="cert" data-cat="([^"]+)" data-sub="([^"]+)">[\s\S]*?\/past\/images\/qualifications\/([^"]+)"[\s\S]*?<span class="cert-name"\s*>([^<]+)<\/span/g,
    ),
  ].map((m) => ({
    category: m[1],
    sub: m[2],
    file: m[3],
    title: decode(m[4]).replace(/\s+/g, ' ').trim(),
  }));

  it('parses both sources (the regexes stay honest)', () => {
    expect(cards.length).toBeGreaterThanOrEqual(45);
    expect(certs.length).toBe(cards.length);
  });

  it('shows exactly the main site cards, in its order, under its tree', () => {
    expect(certs).toEqual(cards);
  });

  it('offers a filter for every category and sub the cards declare', () => {
    for (const cat of new Set(cards.map((c) => c.category))) {
      expect(html).toContain(`data-cat="${cat}"`);
    }
    for (const sub of new Set(cards.map((c) => c.sub))) {
      expect(html).toContain(`data-sub="${sub}"`);
    }
  });
});

describe('the project shelf mirrors the main site (owner call, 2026-12-14)', () => {
  // The archive shows the CURRENT projects of ma.codes: one flip card per
  // entry of src/app/data.js `projectsData`, in its order, each opening the
  // project's era-styled detail page at /past/projects/<slug> (owner call,
  // 2026-12-15 — the restored Projects/Project<n>.html presentation). Like
  // the certificate gallery, the two are kept in step by hand — this block
  // notices when they drift.
  const data = readFileSync(join(ROOT, 'src', 'app', 'data.js'), 'utf8');
  // Each entry runs id → … → category (the `private: true` flag, when
  // present, sits between them); the lazy chunk capture lets the flag and
  // the name/description be read out of one match.
  const projects = [
    ...data
      .match(/export const projectsData = \[([\s\S]*?)\n\];/)[1]
      .matchAll(/^ {4}id: (\d+),([\s\S]*?)^ {4}category: '([^']+)',/gm),
  ].map((m) => {
    const chunk = m[2];
    const [, name] = chunk.match(/^ {4}name: '((?:[^'\\]|\\.)*)',$/m);
    const [, description] = chunk.match(
      /^ {4}description: '((?:[^'\\]|\\.)*)',$/m,
    );
    const cleanName = name.replace(/\\'/g, "'");
    return {
      // The card links the project's public URL: an explicit `slug` in the
      // record, else the lowercased name (src/lib/projects/paths.js).
      slug:
        chunk.match(/^ {4}slug: '([^']+)',$/m)?.[1] ?? cleanName.toLowerCase(),
      name: cleanName,
      description: description.replace(/\\'/g, "'"),
      category: m[3],
      inDevelopment: /^ {4}private: true,$/m.test(chunk),
    };
  });

  const cards = [
    ...html.matchAll(
      /<li class="flip-card" data-category="([^"]+)">([\s\S]*?)<\/li>/g,
    ),
  ].map(([, category, chunk]) => ({
    slug: chunk.match(/href="\/past\/projects\/([a-z0-9-]+)"/)?.[1],
    name: decode(chunk.match(/<h3>([^<]+)<\/h3>/)[1])
      .replace(/\s+/g, ' ')
      .trim(),
    description: decode(chunk.match(/<p>([\s\S]*?)<\/p>/)[1])
      .replace(/\s+/g, ' ')
      .trim(),
    category,
    inDevelopment:
      chunk.includes('/past/images/under-development.svg') &&
      chunk.includes('class="in-dev"'),
  }));

  it('parses both sources (the regexes stay honest)', () => {
    expect(projects.length).toBeGreaterThanOrEqual(10);
    expect(cards.length).toBe(projects.length);
  });

  it('shows exactly the main site projects, in its order, linked by slug', () => {
    expect(cards).toEqual(projects);
  });

  it('marks under development exactly the projects the data holds private', () => {
    // A `private: true` project has no public data yet: its card wears the
    // under-development image on the front AND the real-text badge on the
    // back (the image stays empty-alt because the badge carries the words).
    const flagged = projects.filter((p) => p.inDevelopment).length;
    expect(flagged).toBeGreaterThanOrEqual(1);
    expect(html.match(/under-development\.svg/g)).toHaveLength(flagged);
    expect(html.match(/class="in-dev"/g)).toHaveLength(flagged);
  });

  it('offers a filter for every category the projects declare', () => {
    const projectsSection = html.slice(
      html.indexOf('id="projects"'),
      html.indexOf('id="contact"'),
    );
    expect(projectsSection).toContain('data-filter="all"');
    for (const category of new Set(projects.map((p) => p.category))) {
      expect(projectsSection).toContain(`data-filter="${category}"`);
    }
    // …and past.js wires them, scoped so the certificate bars stay apart.
    expect(js).toContain("document.querySelectorAll('#projects .filter')");
    expect(js).toMatch(/getAttribute\('data-category'\)/);
  });

  it('keeps every card link inside the archive frame', () => {
    // The era pages answer frame-ancestors 'self' (the /past/:path* headers
    // entry), so the /my-past laptop can browse INTO them: a card link must
    // NOT carry target="_top" — escaping the iframe here would yank the
    // visitor out of the laptop for a page that frames fine.
    const anchors = [
      ...html.matchAll(/<a\b[^>]*href="\/past\/projects\/[a-z0-9-]+"[^>]*>/g),
    ];
    expect(anchors.length).toBe(projects.length);
    for (const [tag] of anchors) {
      expect(tag).not.toContain('target="_top"');
    }
  });

  it('has an era detail page for every card', () => {
    for (const { slug } of projects) {
      expect(
        existsSync(join(PAST, 'projects', `${slug}.html`)),
        `public/past/projects/${slug}.html must exist`,
      ).toBe(true);
    }
  });

  it('wires the carousel paging to the project track', () => {
    expect(html).toMatch(/class="flip-track"[\s\S]{0,200}aria-label/);
    expect(html).toContain('class="btn square-btn project-prev"');
    expect(html).toContain('class="btn square-btn project-next"');
    expect(js).toContain(".querySelector('.flip-track')");
    expect(js).toContain(".querySelector('.project-prev')");
    expect(js).toContain(".querySelector('.project-next')");
    expect(js).toMatch(/projectTrack\.scrollBy\(/);
  });
});

describe('the coverflow paint stays feedback-free (defect, 2026-12-14)', () => {
  // Two rules, learned when the wall span without end at the deep end of
  // the track. The paint must derive its offset from LAYOUT geometry —
  // getBoundingClientRect returns the post-transform box, so the previous
  // frame's tilt would contaminate the next frame's input. And the tilt
  // must land on the slide's children, never on .cert itself: the li is
  // the scroll-snap child, a snap area is the TRANSFORMED border box, and
  // `x mandatory` chasing a moving snap point loops forever.
  const coverflow = js.slice(js.indexOf('Swiper coverflow'));

  it('derives the slide offset from offsetLeft/scrollLeft, never rects', () => {
    expect(coverflow).toContain('track.scrollLeft');
    expect(coverflow).toContain('slide.offsetLeft');
    const paintBody = coverflow.slice(0, coverflow.indexOf('cleanups.push'));
    // The comment above the paint names the API as the thing NOT to use;
    // what must never return is a call to it.
    expect(paintBody).not.toContain('getBoundingClientRect()');
  });

  it('tilts the slide children, keeping the snap areas untransformed', () => {
    expect(coverflow).toMatch(/gsap\.set\(slide\.children,\s*\{\s*rotationY/);
    expect(coverflow).not.toMatch(/gsap\.set\(slide,\s*\{\s*rotationY/);
    // …and the CSS hands the track's perspective down to them, measuring
    // offsets in the track's own space.
    expect(css).toMatch(/\.cert\s*\{[^}]*transform-style:\s*preserve-3d/);
    expect(css).toMatch(/\.cert-track\s*\{[^}]*position:\s*relative/);
  });
});

describe('the /my-past laptop preview stays wired', () => {
  // The preview is three coupled pieces: the iframe in PastLaptop, the page
  // mounting it, and the frame-ancestors override in next.config.mjs (whose
  // CSP shape tests/unit/cspAnalytics.test.js pins in detail). Any one
  // missing shows a visitor an empty laptop screen, or no laptop at all.
  const laptop = readFileSync(
    join(ROOT, 'src', 'components', 'my-past', 'PastLaptop.jsx'),
    'utf8',
  );

  it('embeds /past lazily, with a translated accessible name', () => {
    expect(laptop).toContain('src="/past"');
    expect(laptop).toContain('loading="lazy"');
    expect(laptop).toMatch(/title=\{t\('frameTitle'\)\}/);
  });

  it('the /my-past page mounts the laptop', () => {
    const page = readFileSync(
      join(ROOT, 'src', 'app', '[locale]', '(sub pages)', 'my-past', 'page.js'),
      'utf8',
    );
    expect(page).toContain('<PastLaptop');
  });

  it('next.config.mjs lets /past be framed by this origin (and only this origin)', () => {
    const config = readFileSync(join(ROOT, 'next.config.mjs'), 'utf8');
    expect(config).toMatch(/source: '\/past',\s*\n\s*headers:/);
    expect(config).toMatch(/buildCsp\("'self'"\)/);
  });
});

describe('the framed preview keeps the frame rules (defect, 2026-12-18)', () => {
  // /my-past's laptop iframe carries tabindex="-1" (its keyboard route is
  // the "Enter the archive" link, and the keyboard layer reads a focusable
  // frame's many inner stops as a trap). WCAG then requires that nothing
  // INSIDE the frame is focusable either (axe frame-focusable-content), and
  // a user-scrollable region nothing can focus is its own violation (axe
  // scrollable-region-focusable; the era screens hold plain text, so no
  // focusable child can stand in). The contract is three coupled pieces —
  // the iframe's tabindex, the embed guard in BOTH archive scripts, and the
  // framed-mode CSS standing the era screens down — and the axe layer only
  // sees it in browser CI, so each piece is pinned here.
  const FRAMED_GUARD = /window\.self\s*!==\s*window\.top/;
  const NEUTRALIZE =
    /a\[href\], button, input, select, textarea, \[tabindex\]/;

  it('the laptop iframe stays out of the Tab order', () => {
    const laptop = readFileSync(
      join(ROOT, 'src', 'components', 'my-past', 'PastLaptop.jsx'),
      'utf8',
    );
    expect(laptop).toMatch(/tabIndex=\{-1\}/);
  });

  it('past.js neutralizes every focusable and marks html.framed when framed', () => {
    expect(js).toMatch(FRAMED_GUARD);
    expect(js).toMatch(NEUTRALIZE);
    expect(js).toContain("classList.add('framed')");
  });

  it('project.js honours the same guard (cards link into the era pages)', () => {
    const projectJs = readFileSync(join(PAST, 'js', 'project.js'), 'utf8');
    expect(projectJs).toMatch(FRAMED_GUARD);
    expect(projectJs).toMatch(NEUTRALIZE);
  });

  it('framed mode stands the era screens down from user scrolling', () => {
    expect(css).toMatch(
      /html\.framed \.era-screen\s*\{\s*overflow-y:\s*hidden;\s*\}/,
    );
  });
});

describe('the era project pages (public/past/projects/, owner call, 2026-12-15)', () => {
  // Each card's detail page is a present-day project presented as the old
  // site's Projects/Project<n>.html pages presented theirs: the teal glowing
  // laptop frame, the magenta role line, the centred uppercase articles.
  // They make the archive's own promises — self-contained, no third-party
  // request, nothing hidden from no-JS or reduced-motion readers — and this
  // block holds them to it.
  const pagesDir = join(PAST, 'projects');
  const pages = readdirSync(pagesDir)
    .filter((f) => f.endsWith('.html'))
    .map((f) => ({
      slug: f.replace(/\.html$/, ''),
      html: readFileSync(join(pagesDir, f), 'utf8'),
    }));
  const projectCss = readFileSync(join(PAST, 'css', 'project.css'), 'utf8');
  const projectJs = readFileSync(join(PAST, 'js', 'project.js'), 'utf8');

  it('exist only for projects the shelf shows (no orphans)', () => {
    const cardSlugs = [
      ...html.matchAll(/href="\/past\/projects\/([a-z0-9-]+)"/g),
    ].map((m) => m[1]);
    expect(new Set(cardSlugs).size).toBe(cardSlugs.length);
    expect(pages.map((p) => p.slug).sort()).toEqual([...cardSlugs].sort());
  });

  it.each(pages.map((p) => [p.slug, p]))(
    '%s: one h1, lang, title, description and its canonical URL',
    (slug, page) => {
      expect(page.html.match(/<h1[\s>]/g)).toHaveLength(1);
      expect(page.html).toMatch(/<html lang="en"/);
      expect(page.html).toMatch(/<title>[^<]+<\/title>/);
      expect(page.html).toMatch(/<meta\s+name="description"/);
      // Prettier may break the long tag across lines, so whitespace is loose.
      expect(page.html).toMatch(
        new RegExp(
          `<link\\s+rel="canonical"\\s+href="https://ma\\.codes/past/projects/${slug}"\\s*/>`,
        ),
      );
    },
  );

  it.each(pages.map((p) => [p.slug, p]))(
    '%s: no cross-origin script, stylesheet or font; /past/ assets exist',
    (slug, page) => {
      expect(page.html).not.toMatch(/<script[^>]+src="(?!\/past\/)/);
      expect(page.html).not.toMatch(
        /<link[^>]+rel="stylesheet"[^>]+href="(?!\/past\/)/,
      );
      expect(page.html).not.toMatch(
        /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\./,
      );
      const refs = [
        ...page.html.matchAll(/(?:src|href)="(\/past\/[^"]+)"/g),
      ].map((m) => m[1]);
      expect(refs.length).toBeGreaterThanOrEqual(3); // css, js, logo at least
      for (const ref of refs) {
        expect(existsSync(join(ROOT, 'public', ref)), `${ref} must exist`).toBe(
          true,
        );
      }
    },
  );

  it.each(pages.map((p) => [p.slug, p]))(
    '%s: escapes the laptop iframe exactly where the target will not frame',
    (slug, page) => {
      // /projects/<slug> and the external hosts answer frame-ancestors
      // 'none' (or are another origin entirely): every link that leaves
      // /past/* must carry target="_top", and no link that stays under
      // /past/* may — in-archive browsing stays inside the laptop.
      const anchors = [...page.html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>/g)];
      expect(anchors.length).toBeGreaterThanOrEqual(3);
      for (const [tag, href] of anchors) {
        if (href.startsWith('/past') || href.startsWith('#')) {
          expect(tag, `${href} must stay in-frame`).not.toContain(
            'target="_top"',
          );
        } else {
          expect(tag, `${href} must escape the laptop iframe`).toContain(
            'target="_top"',
          );
        }
      }
      expect(page.html).toContain(`href="/projects/${slug}"`);
    },
  );

  it('hide reveal targets only under html.js AND no-preference', () => {
    // The same double gate as past.css: remove either and a no-JS or
    // reduced-motion reader gets an invisible page.
    const gate = projectCss.match(
      /@media \(prefers-reduced-motion: no-preference\)\s*{[\s\S]*?html\.js \[data-reveal\]\s*{[\s\S]*?opacity: 0/,
    );
    expect(gate, 'reveal hiding must be double-gated').not.toBeNull();
    expect(projectCss.match(/\[data-reveal\]/g).length).toBe(
      projectCss.match(/html\.js \[data-reveal\]/g).length,
    );
    expect(projectCss).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*{\s*html\s*{\s*scroll-behavior: auto/,
    );
  });

  it('project.js adds the js class and honours reduced motion, live', () => {
    expect(projectJs).toContain("documentElement.classList.add('js')");
    expect(projectJs).toContain('prefers-reduced-motion: reduce');
    expect(projectJs).toMatch(/addEventListener\('change'/);
    expect(projectJs).not.toMatch(/fetch\(/); // these pages call nothing
  });

  it('drive the progress bar for every visitor, like the archive', () => {
    expect(projectJs).toContain("getElementById('progressBar')");
    expect(projectJs).toMatch(/'scale\(1,' \+ progress/);
    expect(projectJs).toMatch(/progressRail\.addEventListener\('click'/);
  });

  it('next.config.mjs rewrites the clean /past/projects/<slug> URLs', () => {
    const config = readFileSync(join(ROOT, 'next.config.mjs'), 'utf8');
    expect(config).toMatch(
      /source: '\/past\/projects\/:slug',\s*\n\s*destination: '\/past\/projects\/:slug\.html',/,
    );
  });
});
