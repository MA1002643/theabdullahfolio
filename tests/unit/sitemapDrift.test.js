import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { projectsData } from '@/app/data';
import { absoluteUrl } from '@/lib/seo/canonical';
import { projectPath } from '@/lib/projects/paths';
import { CV_ASSET, ROUTES } from '@/lib/seo/site';

// ── The test that keeps the sitemap honest ──────────────────────────────────
// Issue #32, W5. P1 says "generated, never hand-maintained", and the sitemap IS
// generated — but generation alone does not stop it going stale. It is generated
// from the route REGISTRY, so a new page added to `src/app` with no registry
// entry is silently absent from the sitemap, from llms.txt, and from the
// canonical helper, and nothing anywhere complains.
//
// This test walks the app-router tree on disk, converts every `page.js` into the
// URL it serves, and asserts each one is either declared in the registry or
// listed in `EXCLUDED` below WITH A WRITTEN REASON. Adding a route without doing
// one of those two things fails CI.
//
// It is the single test that makes P1 real rather than aspirational, which is
// why it walks the FILESYSTEM rather than importing a list. A test that read the
// same registry the sitemap reads could only ever agree with it.

const APP_DIR = path.join(process.cwd(), 'src', 'app');

// Routes that exist on disk and are deliberately NOT in the sitemap. Every entry
// needs a reason, and the reason is the point: an unexplained exclusion is
// indistinguishable from an oversight, which is the failure this test exists to
// catch. Adding a key here is a reviewable decision.
const EXCLUDED = {
  '/[...rest]':
    'The catch-all that turns an unknown path inside a locale into the localised ' +
    '404 (issue #82). It only ever calls notFound(), so it has no URL of its own.',
  '/not-found':
    "Next's 404 boundary. It is not a URL anyone can navigate to, and Next " +
    'marks it noindex on its own (pinned by notFoundMetadata.test.js).',
};

/**
 * Convert an app-router directory path into the URL path it serves.
 *
 * The two transformations that matter:
 *   • Route GROUPS — `(sub pages)` — are organisational only and contribute
 *     nothing to the URL, so they are stripped. Every content route on this site
 *     lives inside one, so getting this wrong would make the test compare
 *     `/(sub pages)/about` against `/about` and fail on all nine.
 *   • DYNAMIC segments — `[id]` — are kept in bracket form. They are expanded
 *     separately below, from the same `projectsData` the sitemap uses.
 *
 * @param {string} relativeDir Directory path relative to `src/app`.
 * @returns {string} The URL path, leading slash, no trailing slash.
 */
function routePathFor(relativeDir) {
  const segments = relativeDir
    .split(path.sep)
    .filter(Boolean)
    // A route group is any segment wrapped in parentheses.
    .filter((segment) => !(segment.startsWith('(') && segment.endsWith(')')))
    // The LOCALE segment (issue #82) is the language prefix, not a path: the
    // registry describes `/about`, and `/ar/about` is the same route in
    // another language. English is served unprefixed by the proxy.
    .filter((segment) => segment !== '[locale]');
  return segments.length === 0 ? '/' : `/${segments.join('/')}`;
}

/**
 * Every route served by a `page.js` under `src/app`.
 *
 * `not-found.js` is not a `page.js` but IS a rendered route boundary, so it is
 * surfaced here too — to force a decision about it rather than letting it fall
 * outside the test's view entirely.
 *
 * It is found BY THE WALK, like everything else, and that is the whole point.
 * An earlier cut appended `/not-found` unconditionally after the walk, which
 * made "keeps every EXCLUDED entry real" below vacuous for the single entry
 * that map holds: the assertion that something on disk still serves the
 * excluded route passed whether or not the file existed. A guard against stale
 * exclusions that cannot observe its own subject is not a guard.
 *
 * @returns {string[]} URL paths, `[id]` segments left in bracket form.
 */
function discoverRoutes() {
  const found = [];

  const walk = (absoluteDir, relativeDir) => {
    for (const entry of readdirSync(absoluteDir)) {
      const absolute = path.join(absoluteDir, entry);
      if (statSync(absolute).isDirectory()) {
        // `@`-prefixed directories are parallel-route slots and `_`-prefixed
        // ones are Next's private-folder convention (this repo uses `_utils`
        // under api/). Neither produces a URL.
        if (entry.startsWith('@') || entry.startsWith('_')) continue;
        walk(absolute, path.join(relativeDir, entry));
      } else if (entry === 'page.js' || entry === 'page.jsx') {
        found.push(routePathFor(relativeDir));
      } else if (entry === 'not-found.js' || entry === 'not-found.jsx') {
        // Nested boundaries are named for the segment they cover, so a future
        // `(sub pages)/projects/[id]/not-found.js` surfaces as its own route
        // and has to be declared or excluded on its own terms. Only the root
        // one exists today, and it is the `/not-found` EXCLUDED names.
        const segment = routePathFor(relativeDir);
        found.push(segment === '/' ? '/not-found' : `${segment}/not-found`);
      }
    }
  };

  walk(APP_DIR, '');
  return found;
}

/**
 * Module specifiers a file imports, as repo-relative paths.
 *
 * Handles the three shapes that matter here, and skipping any of them breaks
 * the walk in a way that is quiet rather than loud:
 *
 *   • `@/…` — the alias, resolved against `src/`.
 *   • `./…` and `../…` — resolved against the IMPORTING file's directory.
 *     Not optional: `schema.js` and `canonical.js` both reach the registry as
 *     `from './site'`, so a walker that followed only the alias declares
 *     `src/lib/seo/site.js` unreachable from a route that publishes it on
 *     every page. That is precisely the false negative this walk exists for.
 *   • dynamic `import("…")` — `scene-loader.jsx` pulls the whole WebGL scene
 *     in through `dynamic(() => import("@/components/project-detail/scene"))`,
 *     and a walker blind to it stops at the loader.
 *
 * Bare specifiers (`next/image`, `three`) are dropped: they are dependencies,
 * not sources, and a commit to this repository cannot touch them.
 *
 * Deliberately regex over the source text rather than a real parse: the
 * alternative is a parser dependency to read a handful of import lines, and a
 * specifier this misses shows up as a MISSING edge (a walker that
 * under-reports cannot raise a false failure, only stay quiet) — which the
 * vacuity guards below are there to catch.
 *
 * @param {string} relativeFile Repo-relative path to a source file.
 * @returns {string[]} Repo-relative module paths, extension as written.
 */
function importsFrom(relativeFile) {
  // A `.json` source is a LEAF: it is reachable and therefore watchable, but it
  // has no imports of its own. Returning early is not merely an optimisation —
  // the regex below is deliberately loose, and a data file containing the
  // string `import "…"` inside a value would otherwise invent an edge out of a
  // string literal.
  if (relativeFile.endsWith('.json')) return [];

  const source = readFileSync(path.join(process.cwd(), relativeFile), 'utf8');
  const directory = path.posix.dirname(relativeFile);

  return [...source.matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)]
    .map((match) => match[1])
    .map((specifier) => {
      if (specifier.startsWith('@/')) return `src/${specifier.slice(2)}`;
      if (specifier.startsWith('.'))
        return path.posix.join(directory, specifier);
      return null;
    })
    .filter(Boolean);
}

/**
 * Resolve a `@/…` specifier to the file on disk it actually loads.
 *
 * Webpack's resolver is not available here, so this reproduces the only two
 * shapes this repository uses: an extensionless file (`@/lib/seo/site` →
 * `src/lib/seo/site.js`) and a directory index (`@/components/projects` →
 * `src/components/projects/index.jsx`).
 *
 * @param {string} specifier Repo-relative module path, extension optional.
 * @returns {string|null} The file's repo-relative path, or null if unresolved.
 */
function resolveModule(specifier) {
  const candidates = [
    specifier,
    `${specifier}.js`,
    `${specifier}.jsx`,
    `${specifier}.json`,
    `${specifier}/index.js`,
    `${specifier}/index.jsx`,
  ];
  for (const candidate of candidates) {
    // Source files only. The detail page also imports its background image by
    // relative path, and that resolves to a real file whose bytes are not
    // JavaScript — following it would mean running the import regex over a
    // WebP.
    //
    // `.json` is admitted alongside them because a committed data file IS a
    // published source: `src/data/project-languages.json` is imported by
    // projectLanguages.js and its contents are serialised straight into every
    // project page's JSON-LD, so a refresh of it changes eleven documents. It
    // resolves as a LEAF — `importsFrom` returns nothing for it rather than
    // running the import regex over JSON — so admitting it costs one `statSync`
    // and buys the drift check a real edge it was otherwise blind to.
    if (!/\.(jsx?|json)$/.test(candidate)) continue;
    try {
      if (statSync(path.join(process.cwd(), candidate)).isFile())
        return candidate;
    } catch {
      // Not this shape; try the next.
    }
  }
  return null;
}

/**
 * Every `src/…` module a route publishes from, following imports TRANSITIVELY.
 *
 * Direct imports are not the right question, and assuming they were is what
 * made the first cut of the stray check below wrong. A route publishes
 * whatever ends up in its HTML, and the most consequential inputs arrive
 * indirectly: `[id]/page.js` never imports `@/lib/seo/site`, yet the registry's
 * `ORIGIN` and `IDENTITY` reach every one of its eleven documents through
 * `canonical.js` (the self-declared canonical URL) and `schema.js` (the
 * JSON-LD `@id`s and the `Person` the page credits). A depth-1 walk calls that
 * file unreachable and reports watching it as a mistake.
 *
 * Bare specifiers (`next/image`, `three`) are not followed: they are
 * dependencies, not sources, and a commit cannot touch them.
 *
 * @param {string} entryFile Repo-relative path to the route's page file.
 * @returns {Set<string>} Resolved repo-relative paths, entry file included.
 */
function publishedFrom(entryFiles, barriers = []) {
  const entries = [entryFiles].flat();
  const reached = new Set(entries);
  const queue = [...entries];

  while (queue.length > 0) {
    const current = queue.pop();
    // A BARRIER is reported as reached but never traversed THROUGH, which is
    // how "does this route consume the module itself?" is asked separately from
    // "can the module be reached at all?". Every route can reach
    // `src/app/data.js`, because the registry imports it to count builds for the
    // `/projects` description — but a route that reaches it ONLY that way
    // renders nothing from it, and dating that route by a project record would
    // be an over-stamp. Barring the registry is what separates the two.
    if (barriers.includes(current)) continue;

    for (const specifier of importsFrom(current)) {
      const resolved = resolveModule(specifier);
      // An unresolvable specifier is skipped rather than thrown on: it means
      // this walker does not understand a shape, and going quiet is the safe
      // direction (see `importsFrom`).
      if (!resolved || reached.has(resolved)) continue;
      reached.add(resolved);
      queue.push(resolved);
    }
  }

  return reached;
}

/**
 * The files a route renders from: its `page.js`, plus its `layout.js` if it has
 * one.
 *
 * Both, because on this site the layout is where several routes' published
 * metadata and JSON-LD actually live — `/about`, `/qualifications` and
 * `/guestbook` have client-component pages that cannot export `metadata`, so a
 * pass-through layout owns it. A walk from `page.js` alone would miss the half
 * of `/qualifications` that reads `journeyData` and publishes it as credentials.
 *
 * @param {string} routePath Registry route path (`/`, `/about`, …).
 * @returns {string[]} Repo-relative entry files that exist on disk.
 */
/**
 * Whether a `sources` entry accounts for an imported module.
 *
 * Three shapes, because `sources` entries are written as they are committed
 * and imports as they are written: an exact file path, a directory the module
 * sits under, or a file whose extension the specifier omits (`@/app/data`
 * resolving to `src/app/data.js`).
 *
 * Module-scoped rather than local to one describe: the shared-source checks need
 * the same three shapes now that a shared list can name a DIRECTORY
 * (`src/components/footer`), and a second copy of this is a second thing to keep
 * in step.
 */
/**
 * The first argument of every `readFile` / `readFileSync` call in a source file.
 *
 * Returned as raw expression text, balanced rather than regex-matched, because
 * the argument that matters here is itself a call — `path.join(process.cwd(),
 * '…')` — and a lazy `\(([^)]*)\)` stops at the inner closing paren.
 *
 * @param {string} source File contents.
 * @returns {string[]} One expression per read call, in source order.
 */
function readCallArguments(source) {
  const args = [];
  // `fs.readFileSync`, `promises.readFile`, a bare imported `readFile`. The
  // `\b` keeps it off `myReadFile`, and a helper that WRAPS a read (`/uses`'s
  // `readText(root, rel)`) is deliberately not followed — see below.
  const callSite = /\b(?:[A-Za-z_$][\w$]*\s*\.\s*)*readFile(?:Sync)?\s*\(/g;
  for (const match of source.matchAll(callSite)) {
    let depth = 1;
    let quote = null;
    let index = match.index + match[0].length;
    const start = index;
    for (; index < source.length && depth > 0; index += 1) {
      const char = source[index];
      if (quote) {
        if (char === '\\') index += 1;
        else if (char === quote) quote = null;
        continue;
      }
      if (char === "'" || char === '"' || char === '`') quote = char;
      else if (char === '(' || char === '[' || char === '{') depth += 1;
      else if (char === ')' || char === ']' || char === '}') depth -= 1;
      // Top-level comma ends the FIRST argument — the encoding (`'utf8'`) and
      // any options object are not paths and must not be scraped.
      else if (char === ',' && depth === 1) break;
    }
    if (depth > 0 || index > start) args.push(source.slice(start, index));
  }
  return args;
}

/**
 * Repo-relative paths a module READS off disk, as opposed to importing.
 *
 * The escape hatch for inputs no dependency walk can find: `readFile` against a
 * font, a PNG, a manifest. `src/lib/og/assets.js` is the case that needs it —
 * two woff files and the monogram reach every OG card through no import edge at
 * all, and `SHARED_ROUTE_SOURCES` watches the directories they sit in.
 *
 * Read ARGUMENTS, not every quoted literal in the file. The earlier version
 * scraped any 2–80 character string that contained a slash and happened to stat,
 * on the reasoning that over-reporting is the safe direction: this only ever
 * ADDS reachability to checks asking whether a watched path is genuinely
 * published, so a spurious hit can only make one of those checks pass. That is
 * the correct reading of the risk and the wrong conclusion about the cost —
 * passing IS the failure mode for those two checks. Both exist to catch an
 * over-stamp (a `<lastmod>` claiming a change the HTML never saw), and a stray
 * entry that no longer corresponds to anything is exactly what they are looking
 * for. A literal that satisfies the check without being read makes the stray
 * invisible.
 *
 * It is not a hypothetical shape in this repository, either: the house comment
 * style names repo paths in prose, in backticks — `src/lib/seo/site.js`,
 * `src/app/data.js` — and the old regex accepted backticks as quotes, so any
 * reached file whose comments mention a watched path vouched for it.
 *
 * What this does NOT do is follow a read helper. `/uses` opens its build facts
 * through `readText(root, rel)`, so its paths appear as that helper's arguments
 * and not as any `readFile` call's — which is why the `uses build facts` suite
 * below keeps its own blunt scraper, pointed at one known file, and why this
 * narrowing is not the same change applied there.
 *
 * Deliberately narrow in the other dimension too: only files the walk has
 * already reached are scraped, so a read in an unrelated module widens nothing.
 */
function onDiskReadPathsIn(relativeFile) {
  let source;
  try {
    source = readFileSync(path.join(process.cwd(), relativeFile), 'utf8');
  } catch {
    return [];
  }

  const paths = [];
  for (const argument of readCallArguments(source)) {
    // The literal segments of the expression, joined the way `path.join` would.
    // `process.cwd()` contributes none, which is what leaves the result
    // repo-relative; a fully dynamic argument contributes none either and is
    // skipped rather than guessed at.
    const segments = [...argument.matchAll(/['"`]([^'"`\n]*)['"`]/g)]
      .map((match) => match[1])
      .filter((segment) => segment.length > 0);
    if (segments.length === 0) continue;
    const joined = path.join(...segments);
    // Existence stays the final filter: a read of a path built at runtime, or
    // of something since deleted, is not a published source.
    try {
      statSync(path.join(process.cwd(), joined));
      paths.push(joined);
    } catch {
      // Not a real path from the repository root.
    }
  }
  return paths;
}

/**
 * The `public/` files a module loads by URL: a quoted, root-relative string
 * such as `<Environment files="/hdri/dikhololo_night_1k.hdr" />`.
 *
 * Neither an import nor a read reaches these, because the browser fetches them,
 * yet replacing one changes what every page using it shows. Matched only as a
 * whole quoted string that starts with `/` and names an extension, and kept
 * only when `public/<url>` exists, so a route path such as `'/projects'` or a
 * URL built at runtime is never mistaken for one.
 */
function publicAssetPathsIn(relativeFile) {
  let source;
  try {
    source = readFileSync(path.join(process.cwd(), relativeFile), 'utf8');
  } catch {
    return [];
  }
  const paths = [];
  for (const [, url] of source.matchAll(/['"](\/[\w./-]+\.\w+)['"]/g)) {
    const asset = path.join('public', url);
    try {
      if (statSync(path.join(process.cwd(), asset)).isFile()) paths.push(asset);
    } catch {
      // Not a file under public/.
    }
  }
  return paths;
}

const covers = (source, specifier) =>
  specifier === source ||
  specifier.startsWith(`${source}/`) ||
  `${specifier}.js` === source ||
  `${specifier}.jsx` === source;

// The layouts Next wraps around a route. Both have to be named explicitly
// because there is NO import edge to find: a page does not import its layout,
// Next composes the two. Every walker in this file follows imports, so without
// these the layouts — and everything they render — read as unreachable from the
// documents they actually appear in, and watching them would look like a
// mistake.
//
// The root layout is the deceptive one. `entryFilesFor('/')` happens to return
// it, because the homepage's own directory IS `src/app` — so it looked reachable
// and watched while being invisible from every other route, which is how it
// stayed in the homepage's per-route list for so long.
// The DOCUMENT shell, which since issue #82 lives in the locale segment; the
// root `src/app/layout.js` is a pass-through that renders nothing.
const ROOT_LAYOUT = 'src/app/[locale]/layout.js';
const SUB_PAGE_LAYOUT = 'src/app/[locale]/(sub pages)/layout.js';

/**
 * Everything Next renders for a route: its own page/layout, plus the ancestor
 * layouts it is composed inside.
 *
 * Deliberately separate from `entryFilesFor` rather than folded into it. That
 * function feeds the shared-data-module check below, whose whole mechanism is a
 * BARRIER at the registry — widening its entry set would change which routes
 * count as rendering from `src/app/data.js` and quietly rewrite an unrelated
 * assertion.
 */
// The homepage's card handlers. Every other route declares its cards by file
// convention — a sibling of its `page.js`, found by `imageHandlersFor` below —
// while `/` declares two route handlers through `openGraph.images` in the root
// layout, so they live nowhere near the page that publishes them.
const HOME_CARD_ROUTES = [
  'src/app/og/home/route.js',
  'src/app/og/home-square/route.js',
];

/**
 * The metadata image renderers Next composes for a route.
 *
 * A THIRD kind of file with no import edge, alongside the two layouts above and
 * for the same reason: a page does not import its `opengraph-image.js`, Next
 * pairs them by convention. Every walker here follows imports, so without this
 * the card renderers — and `src/lib/og/card.js` behind them — read as
 * unreachable from the documents whose previews they draw, and watching them
 * would look like a mistake rather than the fix for one.
 *
 * @param {string} routePath Registry route path (`/`, `/about`, …).
 * @returns {string[]} Repo-relative handler paths that exist on disk.
 */
function imageHandlersFor(routePath) {
  const candidates =
    routePath === '/'
      ? HOME_CARD_ROUTES
      : ['opengraph-image.js', 'twitter-image.js'].map(
          (file) => `src/app/[locale]/(sub pages)${routePath}/${file}`,
        );
  return candidates.filter((file) => {
    try {
      return statSync(path.join(process.cwd(), file)).isFile();
    } catch {
      return false;
    }
  });
}

function renderedEntriesFor(routePath) {
  const entries = [...entryFilesFor(routePath), ...imageHandlersFor(routePath)];
  return routePath === '/'
    ? [...entries, ROOT_LAYOUT]
    : [...entries, ROOT_LAYOUT, SUB_PAGE_LAYOUT];
}

function entryFilesFor(routePath) {
  const directory =
    routePath === '/'
      ? 'src/app/[locale]/(home)'
      : `src/app/[locale]/(sub pages)${routePath}`;
  return ['page.js', 'layout.js']
    .map((file) => `${directory}/${file}`)
    .filter((file) => {
      try {
        return statSync(path.join(process.cwd(), file)).isFile();
      } catch {
        return false;
      }
    });
}

describe('sitemap drift', () => {
  const discovered = discoverRoutes();

  it('finds the routes we expect to find (the walker itself works)', () => {
    // Guard on the guard. Every assertion below is of the form "everything
    // discovered is declared", which passes vacuously if the walker discovers
    // NOTHING — a broken path or a changed Next convention would turn this
    // whole suite green while proving nothing. So: assert the walker found a
    // plausible number of routes, and spot-check two it must always see.
    expect(discovered.length).toBeGreaterThanOrEqual(10);
    expect(discovered).toContain('/');
    expect(discovered).toContain('/projects/[id]');
  });

  it('declares every page.js on disk in the registry or in EXCLUDED', () => {
    const declared = new Set(ROUTES.map((route) => route.path));
    // The two dynamic routes are declared by being GENERATED — sitemap.js
    // expands `/projects/[id]` from `projectsData` and `/notes/[slug]` from
    // `readNotes()`, each from the same source its own `generateStaticParams`
    // enumerates. Both are legitimately absent from the registry, which holds
    // static patterns only.
    declared.add('/projects/[id]');
    declared.add('/notes/[slug]');

    const undeclared = discovered.filter(
      (route) => !declared.has(route) && !(route in EXCLUDED),
    );

    expect(
      undeclared,
      `These routes exist on disk but are in neither src/lib/seo/site.js's ROUTES ` +
        `nor the EXCLUDED map in this test:\n  ${undeclared.join('\n  ')}\n\n` +
        `Add a registry entry (so the route gets a sitemap URL, a canonical and ` +
        `a line in llms.txt), or add it to EXCLUDED with a written reason.`,
    ).toEqual([]);
  });

  it('declares no registry route that does not exist on disk', () => {
    // The other direction, and it matters just as much: a sitemap URL for a
    // deleted page is a declared 404, which Search Console reports as a
    // coverage error. A deletion that left the registry entry behind would not
    // be caught by the test above.
    const orphaned = ROUTES.map((route) => route.path).filter(
      (route) => !discovered.includes(route),
    );

    expect(
      orphaned,
      `These registry routes have no page.js on disk, so the sitemap declares ` +
        `URLs that answer 404:\n  ${orphaned.join('\n  ')}`,
    ).toEqual([]);
  });

  it('keeps every declared source a real path on disk', () => {
    // The two shared lists are checked further down, and the project source set
    // has its own case — which left the PER-ROUTE lists, the largest and most
    // frequently edited of the three, unchecked.
    //
    // A typo or a rename there fails SILENTLY, and silently in the worst
    // direction: `lastModifiedFor` dates a route by `git log` over its
    // pathspecs, and git reports no commits for a path that matches nothing.
    // So a misspelled entry does not error — it contributes no date, and if it
    // was the newest input the route's `<lastmod>` quietly rewinds to whatever
    // the surviving entries say. The sitemap then swears a page has not changed
    // since a date that is simply wrong, which is precisely the claim P1 says
    // it must never make, and the suite stays green while it does.
    //
    // `statSync` rather than a file check: directory entries are legitimate
    // here (`src/components/about`, `tests/unit`) and are how most of the list
    // is written.
    const missing = [];
    for (const route of ROUTES) {
      for (const source of route.sources) {
        try {
          statSync(path.join(process.cwd(), source));
        } catch {
          missing.push(`${route.path} → ${source}`);
        }
      }
    }

    expect(
      missing,
      'These declared sources do not exist, so `git log` returns no date for ' +
        `them and the routes below silently lose <lastmod> inputs:\n  ${missing.join(
          '\n  ',
        )}`,
    ).toEqual([]);
  });

  it('watches the card renderer of every route that publishes one', async () => {
    // The share card is the part of a URL most people see FIRST — an unfurl in
    // a message, a result card — and it is drawn by a file the page does not
    // import. Next pairs `opengraph-image.js` with the route by convention, so
    // every dependency walk in this file goes straight past it, and four
    // separate lists ended up not naming one: `/`'s two live handlers under
    // `src/app/og/`, `/projects`' two (its entry names `page.js` rather than
    // its directory, because the eleven detail routes live under it), and the
    // detail route's own two.
    //
    // The failure is the quiet one this suite exists for: redraw a card and
    // every preview changes while `<lastmod>` swears the page has not. Asserted
    // from DISK rather than from a list, so a route that gains a handler
    // tomorrow is covered by this the day it does.
    const unwatched = [];
    for (const route of ROUTES) {
      for (const handler of imageHandlersFor(route.path)) {
        if (!route.sources.some((source) => covers(source, handler)))
          unwatched.push(`${route.path} does not watch ${handler}`);
      }
    }

    // The dynamic routes are not in `ROUTES` — `sitemap.js` expands them from
    // `projectsData` and from `readNotes()` against their own source lists — so
    // a loop over the registry alone leaves the routes carrying the MOST URLs
    // behind exactly this kind of handler unchecked. Found the first time this
    // case was mutation-tested, by the mutation that was supposed to prove it.
    //
    // KEYED AND CROSS-CHECKED AGAINST THE WALK, because the first cut hardcoded
    // the project pair — and `/notes/[slug]` then shipped with neither of its
    // handlers watched, since nothing here was looking for a second dynamic
    // route. A hardcoded list cannot fail for a route it does not mention; the
    // assertion below is what makes a THIRD one fail this case on the day it
    // appears rather than silently inherit the same gap.
    const { PROJECT_SOURCES, NOTE_SHARED_SOURCES } = await import(
      '@/app/sitemap'
    );
    const dynamicSources = {
      '/projects/[id]': PROJECT_SOURCES,
      '/notes/[slug]': NOTE_SHARED_SOURCES,
    };

    expect(
      Object.keys(dynamicSources).sort(),
      'A dynamic route exists on disk that this case cannot date — add it to ' +
        '`dynamicSources` with the list sitemap.js expands it against, or its ' +
        'share cards go unwatched the way /notes/[slug] did.',
    ).toEqual(
      discovered
        .filter((route) => route.includes('[') && !(route in EXCLUDED))
        .sort(),
    );

    for (const [route, sources] of Object.entries(dynamicSources)) {
      const handlers = imageHandlersFor(route);
      // Vacuity guard, per route: a pair that stops existing must be noticed
      // here rather than turning this half of the case into a no-op.
      expect(
        handlers,
        `${route} publishes no card handler on disk — update this case rather ` +
          `than letting it pass on an empty list.`,
      ).toHaveLength(2);
      for (const handler of handlers) {
        if (!sources.some((source) => covers(source, handler)))
          unwatched.push(`${route} does not watch ${handler}`);
      }
    }

    // Guard on the guard: if `imageHandlersFor` ever stops finding anything,
    // every route passes vacuously. The site publishes cards at every URL.
    const found = ROUTES.flatMap((route) => imageHandlersFor(route.path));
    expect(found.length).toBeGreaterThanOrEqual(16);

    expect(
      unwatched,
      `These routes publish a share card from a handler no source list names, ` +
        `so redrawing it changes what every crawler and unfurler displays ` +
        `while the sitemap reports the page unchanged:\n  ` +
        `${unwatched.join('\n  ')}`,
    ).toEqual([]);
  });

  it('keeps every EXCLUDED entry real, and explained', () => {
    for (const [route, reason] of Object.entries(EXCLUDED)) {
      // A stale exclusion is clutter that outlives the thing it described, and
      // it weakens the test: the next person reads it as precedent.
      expect(
        discovered,
        `EXCLUDED lists "${route}" but nothing on disk serves it — remove it.`,
      ).toContain(route);
      // Enough words to actually be a reason rather than a shrug.
      expect(
        reason.length,
        `The reason given for excluding "${route}" is too short to be one.`,
      ).toBeGreaterThan(30);
    }
  });
});

describe('sitemap contents', () => {
  // The sitemap module is imported lazily inside the tests rather than at the
  // top of the file because it shells out to git on import (lastModified.js).
  // Keeping that off the module-load path means a failure there reports against
  // the test that caused it.

  it('covers every indexable route, project and note — and not the CV PDF', async () => {
    const { default: sitemap } = await import('@/app/sitemap');
    const { readNotes } = await import('@/lib/notes/readNotes');
    const entries = sitemap();
    const urls = entries.map((entry) => entry.url);
    const notes = readNotes();

    // Registry routes + project pages + notes.
    // Computed from the same sources the sitemap reads rather than typed, for
    // the reason the whole file exists: a hardcoded total is a second place to
    // update, and the update that gets forgotten is the one that matters.
    //
    // Since issue #82 a TRANSLATED page is one <url> per locale (Google's
    // sitemap form of hreflang); an English-only document — the privacy
    // policy — is one <url>, at its English address. The notes are translated
    // (2026-11-10), so each is a cluster like a project page.
    const { LOCALES } = await import('@/i18n/locales');
    const { isTranslated } = await import('@/lib/seo/site');
    const indexable = ROUTES.filter((route) => route.indexable);
    const expectedCount =
      indexable.filter((route) => isTranslated(route.path)).length * LOCALES.length +
      indexable.filter((route) => !isTranslated(route.path)).length +
      projectsData.length * LOCALES.length +
      notes.length * LOCALES.length;
    expect(urls).toHaveLength(expectedCount);

    // No duplicates. Two entries for one URL is not an error a validator
    // catches, and it is how a hand-edited sitemap usually first goes wrong.
    expect(new Set(urls).size).toBe(urls.length);

    for (const route of ROUTES) {
      if (!route.indexable) continue;
      expect(urls).toContain(absoluteUrl(route.path));
    }
    for (const project of projectsData) {
      expect(urls).toContain(absoluteUrl(projectPath(project)));
    }
    // Vacuity guard: an empty corpus would satisfy the loop below while the
    // count check above silently absorbed the difference.
    expect(notes.length).toBeGreaterThan(0);
    for (const note of notes) {
      expect(urls).toContain(absoluteUrl(`/notes/${note.slug}`));
    }
    // The PDF canonicalises to /cv (next.config.mjs), and a sitemap lists only
    // canonical URLs — this entry is what Search Console flagged 2026-09-26.
    expect(urls).not.toContain(absoluteUrl(CV_ASSET.path));
  });

  it('emits absolute URLs on the canonical origin, with no trailing slashes', async () => {
    const { default: sitemap } = await import('@/app/sitemap');

    for (const { url } of sitemap()) {
      expect(url.startsWith('https://')).toBe(true);
      // The root is the bare origin (`https://ma.codes`); nothing else may end
      // in a slash, because the site serves no trailing slashes and a sitemap
      // URL that differs from the canonical is a second URL for one page.
      expect(url.endsWith('/')).toBe(false);
    }
  });

  it('takes every lastModified from git, never from the clock (P4)', async () => {
    const { default: sitemap, MESSAGE_SOURCES } = await import('@/app/sitemap');
    const { lastModifiedFor } = await import('@/lib/seo/lastModified');
    const { isTranslated } = await import('@/lib/seo/site');

    // Absent is allowed and expected on Vercel, where the build has no `.git`
    // — see src/lib/seo/lastModified.js. What is NOT allowed is a date stamped
    // at build time, which is the reflex implementation P4 forbids.
    //
    // This is asserted by IDENTITY, not by age. An earlier cut required every
    // date to be more than 60s old, on the reasoning that `new Date()` lands
    // within milliseconds of now — which is true, and still made the test fail
    // whenever someone committed a source file and ran the suite inside a
    // minute. Comparing against `lastModifiedFor` instead is exact, has no
    // timing in it at all, and is a stricter statement: the entry must be the
    // value the git module produced for that route's own sources. (The module
    // memoises, so this is the same cached instance sitemap() received — and
    // whether the module itself invents dates is settled separately, against
    // controlled git output, in lastModified.test.js.)
    const entries = sitemap();
    const byUrl = new Map(entries.map((entry) => [entry.url, entry]));

    for (const route of ROUTES) {
      if (!route.indexable) continue;
      const entry = byUrl.get(absoluteUrl(route.path));
      // A translated route also renders its catalogues, so `messages/` is one
      // of its sources (MESSAGE_SOURCES in sitemap.js) — the same list here.
      const sources = isTranslated(route.path)
        ? [...route.sources, ...MESSAGE_SOURCES]
        : route.sources;
      expect(entry.lastModified).toBe(lastModifiedFor(sources));
    }

    // All eleven project pages share ONE lookup by design (they are one
    // template over one data file), so they must also share one value —
    // a per-entry `new Date()` is the shape that would break this.
    const projectStamps = new Set(
      projectsData.map(
        (project) =>
          byUrl.get(absoluteUrl(projectPath(project))).lastModified,
      ),
    );
    expect(projectStamps.size).toBe(1);

    // And nothing may claim to have been modified in an implausible future.
    //
    // NOTE: this asserts the eleven share ONE value, not that the value is the
    // right one. Which sources produce it is settled by `project detail
    // sources` below — the two together are what make the date correct rather
    // than merely consistent.
    //
    // The tolerance is the point. A committer date comes from the clock of the
    // machine that made the commit, so a bare `<= Date.now()` is the same
    // wall-clock trap the age check was: a commit authored on a machine running
    // a little fast, checked out and tested inside that skew, would fail on
    // data that is entirely correct. A day absorbs any realistic skew while
    // still catching the thing actually worth catching — a date years out,
    // which would put a nonsense `<lastmod>` in front of a crawler.
    const SKEW_TOLERANCE_MS = 24 * 60 * 60 * 1000;
    const ceiling = Date.now() + SKEW_TOLERANCE_MS;
    for (const entry of entries) {
      if (entry.lastModified === undefined) continue;
      expect(
        new Date(entry.lastModified).getTime(),
        `${entry.url} carries a lastModified more than a day in the future, ` +
          `which is past any clock skew and into bad data.`,
      ).toBeLessThanOrEqual(ceiling);
    }
  });
});

// ── The sources behind those eleven dates ───────────────────────────────────
// `PROJECT_SOURCES` named `src/components/projects` — the /projects LISTING
// directory — while the detail route renders out of the sibling
// `src/components/project-detail`. Nothing failed, because a source list that
// points somewhere real always produces a well-formed date; it was simply the
// wrong file's date. Wrong in both directions, too: a change to the detail
// scene moved no `<lastmod>`, and a change to a listing card moved all eleven.
//
// The suite above could not have caught it. It asserts the eleven entries all
// equal `lastModifiedFor(PROJECT_SOURCES)` and all share one value — both of
// which stayed true with the wrong directory in the list, because they check
// the plumbing rather than what is plumbed to.
//
// So this reads the detail route's REAL imports off disk and checks the list
// against them, the same way `sitemap drift` above walks the real route tree
// rather than trusting a list someone maintains.
describe('project detail sources', () => {
  // Written with forward slashes, not `path.join`, because it is compared by
  // string equality against a PROJECT_SOURCES entry — and those are repo paths
  // in git's spelling, which is `/` on every platform.
  const DETAIL_PAGE = 'src/app/[locale]/(sub pages)/projects/[id]/page.js';
  // The detail route's file-convention card renderers — composed by Next, so
  // they are entries to the walk rather than anything it can reach.
  const DETAIL_CARDS = [
    'src/app/[locale]/(sub pages)/projects/[id]/opengraph-image.js',
    'src/app/[locale]/(sub pages)/projects/[id]/twitter-image.js',
  ];
  // Read through a helper — `readJson(root, 'package.json')` in
  // src/lib/caseStudy/versions.js — so neither the import walk nor
  // `onDiskReadPathsIn`, which deliberately does not follow read helpers,
  // can reach them. Exempted from the stray check below and pinned instead
  // by the `case-study version sources` suite, which derives both from the
  // reader's own source so the exemption cannot outlive the read.
  const HELPER_READ_INPUTS = ['package.json', 'package-lock.json'];

  // Public assets the walk reaches that are deliberately NOT watched for the
  // project pages. Same contract as UNWATCHED_COMPONENTS: every entry carries
  // a written reason, because an unexplained omission is indistinguishable
  // from the oversight the asset case below exists to catch. Both arrive
  // through the site-wide chrome (the root layout's footer), not through
  // anything these eleven documents say about themselves, so watching them
  // here would re-stamp every project URL for a change that reaches every
  // route equally — the over-stamp this suite fights. If either is ever worth
  // dating, it belongs in SHARED_ROUTE_SOURCES, where a change moves all
  // twenty-plus URLs honestly rather than electing eleven.
  const UNWATCHED_ASSETS = {
    // The footer's ambient guitar track: playback, not crawl surface.
    'public/audio/guitar-tabla-fusion.mp3': 'site-wide chrome (sound toggle)',
    // The CV behind the footer and ⌘K download links: a linked file, not part
    // of any page's rendered document.
    'public/Muhammad_Abdullah_CV.pdf': 'site-wide chrome (download link)',
  };

  // Component directories the detail route imports from that are deliberately
  // NOT watched. Same contract as `EXCLUDED` above: every entry needs a written
  // reason, because an unexplained omission is indistinguishable from the
  // oversight this test exists to catch.
  // Deliberately EMPTY. The escape hatch stays — the failure message below
  // offers it, and a component that genuinely publishes nothing should be able
  // to say so in writing rather than by being quietly added to the watch list.
  //
  // Its one former entry, `src/components/seo`, is gone: it was excused as a
  // "serialiser, not content", which describes one of that module's two
  // exported functions and not the module. `pruneEmpty` decides which schema
  // properties survive and can prune a graph to nothing, at which point
  // `<JsonLd>` renders no tag at all — so a change there can strip properties
  // from, or delete outright, the JSON-LD on every page without any watched
  // file being touched. It is in `SHARED_ROUTE_SOURCES` now, which is where a
  // file that reaches all 20 URLs through the root layout belongs.
  const UNWATCHED_COMPONENTS = {};

  it('watches every component directory the detail route renders from', async () => {
    const { PROJECT_SOURCES } = await import('@/app/sitemap');
    const imported = importsFrom(DETAIL_PAGE).filter((specifier) =>
      specifier.startsWith('src/components/'),
    );

    // Guard on the guard. Every assertion here is "everything imported is
    // watched", which passes vacuously if the regex matches nothing — a
    // reformatted import block or a moved file would turn this green while
    // proving nothing. Two since issue #31: the page imports the JSON-LD
    // component and the case study, which renders everything else.
    expect(imported.length).toBeGreaterThanOrEqual(2);

    const unwatched = imported.filter(
      (specifier) =>
        !PROJECT_SOURCES.some((source) => covers(source, specifier)) &&
        !Object.keys(UNWATCHED_COMPONENTS).some((dir) =>
          covers(dir, specifier),
        ),
    );

    expect(
      unwatched,
      `The project detail route renders these modules, but PROJECT_SOURCES in ` +
        `src/app/sitemap.js does not watch them — so every /projects/<id> ` +
        `<lastmod> is blind to changes in them:\n  ${unwatched.join('\n  ')}\n\n` +
        `Add the directory to PROJECT_SOURCES, or add it to ` +
        `UNWATCHED_COMPONENTS in this test with a written reason.`,
    ).toEqual([]);
  });

  it('watches nothing the detail route does not actually render', async () => {
    const { PROJECT_SOURCES } = await import('@/app/sitemap');
    // Both layouts are ENTRIES here, not imports: these eleven pages are
    // composed inside them, so the root layout's JSON-LD and the group layout's
    // footer and nav links are part of what they publish even though no import
    // edge says so.
    // The card handlers are entries too, and for the third time the same
    // reason: Next pairs `opengraph-image.js` with the route by convention, so
    // no import edge reaches it — and everything it draws with (`card.js`, the
    // fonts, the monogram) is published at all eleven URLs through it alone.
    const published = [
      ...publishedFrom([
        DETAIL_PAGE,
        ...DETAIL_CARDS,
        ROOT_LAYOUT,
        SUB_PAGE_LAYOUT,
      ]),
    ];
    // Reads as well as imports — the typefaces are `readFile`d, not imported —
    // and public assets loaded by URL, such as the scene's environment map.
    published.push(
      ...published.flatMap((module) => [
        ...onDiskReadPathsIn(module),
        ...publicAssetPathsIn(module),
      ]),
    );

    // Guard on the guard, in the dimension this check actually depends on: a
    // walker that resolved nothing beyond the entry file would make every
    // source look like a stray, and one that stopped at depth 1 would have
    // called `src/lib/seo/site.js` unreachable — the exact false positive this
    // rewrite exists to remove. Both would be loud rather than silent, but the
    // floor states the expectation rather than leaving it to the failure text.
    expect(published.length).toBeGreaterThanOrEqual(15);
    expect(published).toContain('src/lib/seo/site.js');
    // And that the composed layout really was walked, not merely listed — its
    // footer is the largest block of crawler-visible text on the page.
    expect(published).toContain('src/components/footer/index.jsx');

    // The direction that catches the bug this suite was written for. A stray
    // entry does not fail anything on its own — it quietly widens the date to
    // cover commits that never touched these eleven documents, which is a
    // `<lastmod>` asserting a change that did not happen.
    const strays = PROJECT_SOURCES.filter(
      (source) =>
        // The route file itself is the one entry with no import to match, and
        // the group layout is composed rather than imported.
        source !== DETAIL_PAGE &&
        source !== SUB_PAGE_LAYOUT &&
        !DETAIL_CARDS.includes(source) &&
        !HELPER_READ_INPUTS.includes(source) &&
        !published.some((module) => covers(source, module)),
    );

    expect(
      strays,
      `PROJECT_SOURCES in src/app/sitemap.js watches these paths, but the ` +
        `detail route neither is nor reaches them through its imports, so a ` +
        `commit touching one would re-stamp all eleven /projects/<id> URLs as ` +
        `modified when nothing about those pages changed:\n  ` +
        `${strays.join('\n  ')}\n\n` +
        `(src/components/projects is the /projects LISTING — see ` +
        `src/lib/seo/site.js, where it belongs to that route's own sources.)`,
    ).toEqual([]);
  });

  it('watches every public asset the detail route loads by URL', async () => {
    const { PROJECT_SOURCES } = await import('@/app/sitemap');
    const published = [
      ...publishedFrom([DETAIL_PAGE, ...DETAIL_CARDS, ROOT_LAYOUT, SUB_PAGE_LAYOUT]),
    ];
    const assets = [
      ...new Set(published.flatMap((module) => publicAssetPathsIn(module))),
    ];

    // Guard on the guard: the case-study records alone name fourteen files
    // under public/projects/, so a scrape that finds fewer than ten has lost
    // its edges, not the repository its media.
    expect(assets.length).toBeGreaterThanOrEqual(10);

    const unwatched = assets.filter(
      (asset) =>
        !PROJECT_SOURCES.some((source) => covers(source, asset)) &&
        !(asset in UNWATCHED_ASSETS),
    );

    expect(
      unwatched,
      `The project detail route loads these public/ files by URL — the hero, ` +
        `walkthrough and gallery media — but PROJECT_SOURCES in ` +
        `src/app/sitemap.js does not watch them, so a commit that only ` +
        `replaces an image or video changes the rendered page while every ` +
        `/projects/<id> <lastmod> holds still:\n  ${unwatched.join('\n  ')}`,
    ).toEqual([]);
  });

  it('names the route file that PROJECT_SOURCES expects to find', () => {
    // `DETAIL_PAGE` is matched against a PROJECT_SOURCES entry by string
    // equality above, so if the route ever moves, the stray check would report
    // the old path as a stray rather than saying the file is gone. Assert it
    // exists so the failure names the real problem.
    expect(() =>
      statSync(path.join(process.cwd(), DETAIL_PAGE)),
    ).not.toThrow();
  });
});

// ── Inputs the case-study version reader opens through a helper ─────────────
// `resolveStackVersion()` prints the installed version of every "Built with"
// stack item on each project page, and it opens both manifests as
// `readJson(root, '<file>')` — a wrapped read no dependency walk can see, the
// same blind spot the `uses build facts` suite exists for. Same philosophy:
// derive the expectation from the reader's own source rather than from the
// exempt list the stray check keeps.
describe('case-study version sources', () => {
  const READER = 'src/lib/caseStudy/versions.js';

  it('watches every manifest resolveStackVersion reads', async () => {
    const { PROJECT_SOURCES } = await import('@/app/sitemap');
    const source = readFileSync(path.join(process.cwd(), READER), 'utf8');
    const reads = [
      ...source.matchAll(/readJson\(\s*root\s*,\s*['"]([^'"]+)['"]\s*\)/g),
    ].map((match) => match[1]);

    // Guard on the guard: scraping call sites passes vacuously if the reader's
    // shape changes and the regex matches nothing.
    expect(reads).toContain('package.json');
    expect(reads).toContain('package-lock.json');

    for (const file of new Set(reads)) {
      expect(
        PROJECT_SOURCES,
        `versions.js reads ${file} and prints what it finds on every project ` +
          `page, but PROJECT_SOURCES in src/app/sitemap.js does not watch it — ` +
          `so a change there rewrites the prerendered stack versions with no ` +
          `<lastmod> move.`,
      ).toContain(file);
    }
  });
});

// ── The registry is itself a published source ───────────────────────────────
// `src/lib/seo/site.js` supplies each route's `title` and `description`, and
// those are not internal bookkeeping: they are the `<title>`, the meta
// description, the OG and Twitter card fields, the description stated in the
// JSON-LD, and the line `/llms.txt` prints. `ORIGIN` and `IDENTITY` from the
// same file reach every page through `canonical.js` and `schema.js`.
//
// No `sources` list named it until 2026-09-12, so editing a description changed
// five published surfaces at a URL while swearing in the sitemap that the URL
// had not changed. Same defect as the project source list pointing at the
// listing directory, one level up: the registry could rewrite the crawl surface
// without moving the date that tells a crawler to come and look.
//
// The two builders are watched for the same reason and were added in the same
// spirit: watching the values while leaving the code that renders them unwatched
// is half a fix. `canonical.js` owns the trailing-slash normalisation behind
// every self-declared canonical, and `schema.js` decides which JSON-LD nodes
// exist and what each states — both reach all 20 of them through the root layout,
// and either can rewrite crawler-visible HTML with no `title` or `description`
// touched.
//
// `src/components/seo/JsonLd.jsx` is watched now too, and used not to be, on the
// reading that it "serialises rather than composes". That holds for
// `serializeJsonLd` and not for the file: `pruneEmpty` decides which properties
// survive into every block on the site, and a graph it prunes to nothing makes
// `<JsonLd>` render NO TAG — so the same half-fix applied one layer further down,
// where the last thing standing between `schema.js` and the HTML was unwatched.
describe('registry as a source', () => {
  it('lists the registry in every route source set', async () => {
    const { ROUTES, SHARED_ROUTE_SOURCES } = await import('@/lib/seo/site');
    const { PROJECT_SOURCES } = await import('@/app/sitemap');

    // Assert the shared list is what it claims to be before asserting with it:
    // emptied, every check below would pass while watching nothing. Named
    // individually rather than counted, so dropping one is a failure that says
    // which crawl surface stopped being watched.
    expect(SHARED_ROUTE_SOURCES).toEqual(
      expect.arrayContaining([
        ROOT_LAYOUT,
        'src/lib/seo/site.js',
        'src/lib/seo/canonical.js',
        'src/lib/seo/schema.js',
        // The renderer, not just the builders: `pruneEmpty` decides which
        // properties survive and whether a block is emitted at all.
        'src/components/seo/JsonLd.jsx',
      ]),
    );

    const missing = ROUTES.filter(
      (route) =>
        !SHARED_ROUTE_SOURCES.every((shared) => route.sources.includes(shared)),
    ).map((route) => route.path);

    expect(
      missing,
      `These routes do not watch the registry that supplies their title and ` +
        `description, so editing either would change what crawlers and ` +
        `assistants read while leaving <lastmod> untouched:\n  ` +
        `${missing.join('\n  ')}`,
    ).toEqual([]);

    // The eleven project pages are generated rather than registered, so they
    // carry their own list and have to be asserted separately — exactly the
    // split that let them be forgotten in the first place.
    for (const shared of SHARED_ROUTE_SOURCES) {
      expect(
        PROJECT_SOURCES,
        `PROJECT_SOURCES in src/app/sitemap.js is missing "${shared}". The ` +
          `project pages publish ORIGIN and IDENTITY too, through canonical.js ` +
          `and schema.js.`,
      ).toContain(shared);
    }
  });

  it('watches the root layout once, and not as a homepage source', async () => {
    const { ROUTES, SHARED_ROUTE_SOURCES } = await import('@/lib/seo/site');

    // It emits the root metadata and the `Person` + `WebSite` JSON-LD on every
    // page, but it lived in the HOMEPAGE's own `sources` and nowhere else — so a
    // root-layout commit moved `/` and left the other nineteen dates untouched.
    // Deceptive rather than merely missing: the file looked watched, and the
    // entry naming it was a route-specific list.
    expect(SHARED_ROUTE_SOURCES).toContain(ROOT_LAYOUT);

    const home = ROUTES.find((route) => route.path === '/');
    const occurrences = home.sources.filter(
      (source) => source === ROOT_LAYOUT,
    ).length;

    // Exactly once. The shared list is spread into every route including `/`,
    // so leaving the old per-route entry in place would duplicate the pathspec
    // and, worse, leave the file reading as homepage-specific — which is the
    // belief that kept it out of the shared list to begin with.
    expect(
      occurrences,
      occurrences > 1
        ? 'The homepage lists the root layout twice: it is in ' +
          'SHARED_ROUTE_SOURCES now, so the per-route entry is redundant.'
        : 'The homepage should still reach the root layout through the shared list.',
    ).toBe(1);
  });

  it('keeps every shared source a real file', async () => {
    const { SHARED_ROUTE_SOURCES } = await import('@/lib/seo/site');

    // A shared source that no longer exists is worse than none: `git log` over
    // a path with no commits returns empty, which `lastModifiedFor` reads as
    // "unknowable" — so a renamed registry would not fail anything here, it
    // would quietly drop `<lastmod>` from all 20 URLs that carry it at once (the
    // nine routes and the eleven project pages; the CV asset watches only its
    // own binary and is not affected).
    for (const source of SHARED_ROUTE_SOURCES) {
      expect(
        () => statSync(path.join(process.cwd(), source)),
        `SHARED_ROUTE_SOURCES names "${source}", which does not exist.`,
      ).not.toThrow();
    }
  });

  it('keeps every shared source one that every route actually publishes', async () => {
    const { ROUTES, SHARED_ROUTE_SOURCES } = await import('@/lib/seo/site');

    // The other direction, and the one that keeps this list honest as it grows.
    // A shared source is the most expensive kind of entry there is: it re-stamps
    // all 20 URLs at once, so one that some route does not actually render from
    // is a standing over-stamp on every page of the site — a `<lastmod>`
    // asserting a change that did not happen, which P4 rules out just as firmly
    // as a stale one.
    //
    // No barrier here, unlike the data-module check below. Reach-through-the-
    // registry is not a concern for these: each is either the registry, a
    // builder the root layout calls directly, or the root layout itself, so
    // every path to them is first-hand use.
    //
    // Walked with `renderedEntriesFor`, not `entryFilesFor`. The list now names
    // the ROOT LAYOUT, which no route imports — Next composes it — and which
    // `entryFilesFor` returns for `/` alone, because the homepage's directory
    // happens to be `src/app`. An import-only walk therefore called it
    // unreachable from the other nineteen routes: the same false negative that
    // let it sit in the homepage's per-route list, reproduced in the guard meant
    // to catch that.
    //
    // `covers` rather than exact equality, for when a shared entry is a
    // directory rather than a file.
    const unpublished = [];
    for (const route of ROUTES) {
      const entries = renderedEntriesFor(route.path);
      // Guard on the guard: a route whose entry files cannot be found reaches
      // nothing, and every shared source would look unpublished rather than the
      // lookup looking broken.
      expect(
        entries.length,
        `Found no page.js or layout.js for ${route.path}.`,
      ).toBeGreaterThan(0);

      // Imports AND reads. `src/lib/og/assets.js` pulls its two typefaces and
      // the monogram off disk with `readFile`, so those files reach a card
      // through no import edge at all — the same shape as `/uses`'s build
      // facts, where watching the reader was found to say nothing about the
      // read. Without this expansion a font is either unwatchable or watched
      // and reported unpublished, and neither is true.
      const reached = publishedFrom(entries);
      const published = [
        ...reached,
        ...[...reached].flatMap((module) => onDiskReadPathsIn(module)),
      ];
      for (const shared of SHARED_ROUTE_SOURCES) {
        if (!published.some((module) => covers(shared, module)))
          unpublished.push(`${route.path} does not reach ${shared}`);
      }
    }

    expect(
      unpublished,
      `SHARED_ROUTE_SOURCES is appended to every route, but these routes do ` +
        `not render from the file — so a commit to it re-stamps their ` +
        `<lastmod> for a change their HTML never saw:\n  ` +
        `${unpublished.join('\n  ')}\n\n` +
        `Move it to the per-route sources of the routes that do publish it.`,
    ).toEqual([]);
  });

  // ── Guard on the guard above, in the dimension that made it tautological ────
  // The check depends on `onDiskReadPathsIn` to find the fonts and the monogram,
  // which reach a card through no import edge. Its predecessor found them by
  // scraping EVERY quoted on-disk path in every reached file, and the cost of
  // that breadth was the check itself: `SHARED_ROUTE_SOURCES` is declared as
  // string literals inside `src/lib/seo/site.js`, and every route reaches the
  // registry — so each entry vouched for ITSELF, and the loop above could not
  // fail for any path that stayed in the list. Measured, not inferred: with the
  // old scraper, a `SHARED_ROUTE_SOURCES` entry naming a file no route reaches
  // (`scripts/seo-pdf-metadata.mjs`) passed for all twenty URLs; with this one
  // it fails for all twenty.
  //
  // Both halves are asserted because both can regress, and only one of them
  // regresses loudly. Under-reporting fails the check above for every route at
  // once and is hard to miss; over-reporting quietly restores the tautology.
  it('finds what a card reads, and nothing a file merely mentions', () => {
    const reads = onDiskReadPathsIn('src/lib/og/assets.js');
    expect(reads).toContain('src/lib/og/fonts/Montserrat-800.woff');
    expect(reads).toContain('src/lib/og/fonts/Inter-600.woff');
    expect(reads).toContain('src/lib/og/assets/monogram.png');

    // The registry names dozens of real paths — every route's `sources`, in
    // quotes — and opens none of them.
    expect(
      onDiskReadPathsIn('src/lib/seo/site.js'),
      'The registry vouches for the paths it declares, so the check above ' +
        'passes on its own say-so.',
    ).toEqual([]);

    // A path handed to a read at runtime is not a source: `/uses` opens its
    // build facts through `readText(root, rel)`, so nothing here is resolvable
    // and the `uses build facts` suite below is what watches those instead.
    expect(onDiskReadPathsIn('src/lib/uses/buildFacts.js')).toEqual([]);
  });

  it('does not disturb the per-route sources already declared', async () => {
    const { ROUTES } = await import('@/lib/seo/site');

    // `ROUTES` is now built by mapping over the definitions, so a mistake in
    // that map (dropping `sources`, replacing rather than appending) would be
    // invisible: every route would still have a source list, just the wrong
    // one. Spot-check the two entries whose own sources are most specific.
    const uses = ROUTES.find((route) => route.path === '/uses');
    expect(uses.sources).toEqual(
      expect.arrayContaining([
        'src/app/[locale]/(sub pages)/uses',
        'src/lib/uses',
        'src/components/uses',
      ]),
    );

    const projects = ROUTES.find((route) => route.path === '/projects');
    expect(projects.sources).toEqual(
      expect.arrayContaining([
        'src/app/[locale]/(sub pages)/projects/page.js',
        'src/app/data.js',
        'src/components/projects',
      ]),
    );

    // And every route still carries a route-specific source beyond the shared
    // one, which is what would catch an append that had become a replace.
    for (const route of ROUTES) {
      expect(
        route.sources.length,
        `${route.path} has no sources of its own beyond the shared list.`,
      ).toBeGreaterThan(1);
    }
  });
});

// ── The second shared surface: everything except the homepage ───────────────
// Watching the registry and its two builders closed the gap for inputs EVERY
// URL publishes, and it was mistaken for the whole shared surface. It is not.
// The homepage sits at `src/app/page.js` under the root layout; the other eight
// section routes and all eleven project pages live inside the `(sub pages)`
// route group and share a second layer `/` never touches — the group layout,
// the footer and two nav links it renders, and `sectionMetadata()`.
//
// A commit to any of them changes server-rendered links or the metadata a
// crawler reads at nineteen URLs, and none was in any `sources` list: the same
// defect as the registry, one level down, and the reason this file now asserts
// that a shared list is COMPLETE rather than merely non-empty.
//
// The group layout is why these need their own set and their own walk. Next
// COMPOSES a layout around a route rather than the page importing it, so an
// import graph cannot find it — see `SUB_PAGE_LAYOUT` at the top of this file.
describe('the non-home shared surface', () => {
  const HOME = '/';

  it('names the files it claims to watch', async () => {
    const { SUB_PAGE_SHARED_SOURCES } = await import('@/lib/seo/site');

    // Vacuity guard, and named individually for the same reason as the list
    // above: emptied or trimmed, every check below passes while watching less.
    expect(SUB_PAGE_SHARED_SOURCES).toEqual(
      expect.arrayContaining([
        'src/app/[locale]/(sub pages)/layout.js',
        'src/components/footer',
        'src/lib/og/meta.js',
      ]),
    );
  });

  it('keeps every entry a real path on disk', async () => {
    const { SUB_PAGE_SHARED_SOURCES } = await import('@/lib/seo/site');

    // Same failure as a renamed registry: `git log` over a path with no commits
    // returns empty, which `lastModifiedFor` reads as "unknowable" — so a moved
    // file would silently drop `<lastmod>` rather than fail anything.
    for (const source of SUB_PAGE_SHARED_SOURCES) {
      expect(
        () => statSync(path.join(process.cwd(), source)),
        `SUB_PAGE_SHARED_SOURCES names "${source}", which does not exist.`,
      ).not.toThrow();
    }
  });

  it('is carried by every non-home route and by the project pages', async () => {
    const { ROUTES, SUB_PAGE_SHARED_SOURCES } = await import('@/lib/seo/site');
    const { PROJECT_SOURCES } = await import('@/app/sitemap');

    const missing = [];
    for (const route of ROUTES) {
      if (route.path === HOME) continue;
      for (const shared of SUB_PAGE_SHARED_SOURCES) {
        if (!route.sources.includes(shared))
          missing.push(`${route.path} does not watch ${shared}`);
      }
    }
    for (const shared of SUB_PAGE_SHARED_SOURCES) {
      if (!PROJECT_SOURCES.includes(shared))
        missing.push(`PROJECT_SOURCES does not watch ${shared}`);
    }

    expect(
      missing,
      `These URLs render the group layout, its footer and its nav links, and ` +
        `take their metadata through sectionMetadata() — so a commit to one ` +
        `changes their HTML with no <lastmod> move:\n  ${missing.join('\n  ')}`,
    ).toEqual([]);
  });

  it('is NOT carried by the homepage', async () => {
    const { ROUTES, SUB_PAGE_SHARED_SOURCES } = await import('@/lib/seo/site');
    const home = ROUTES.find((route) => route.path === HOME);

    // The direction that keeps the split honest. `/` renders none of this — no
    // group layout, no footer, and its metadata is declared directly in
    // src/app/layout.js rather than through `sectionMetadata()`. Watching them
    // there would re-stamp the highest-priority URL in the sitemap every time
    // the footer changed, which is the over-stamp this split exists to avoid.
    const overWatched = SUB_PAGE_SHARED_SOURCES.filter((shared) =>
      home.sources.includes(shared),
    );

    expect(
      overWatched,
      `The homepage watches these, and they are in the NON-HOME shared list. ` +
        `One of two things is wrong: either the homepage should not watch them ` +
        `(they re-stamp the sitemap's highest-priority URL for a change it ` +
        `never rendered), or the homepage genuinely does publish them and they ` +
        `belong in SHARED_ROUTE_SOURCES instead of this list:\n  ` +
        `${overWatched.join('\n  ')}`,
    ).toEqual([]);
  });

  it('is actually rendered by the routes that watch it', async () => {
    const { ROUTES, SUB_PAGE_SHARED_SOURCES } = await import('@/lib/seo/site');

    // Reachability, walked off disk — the expensive direction, since each of
    // these re-stamps nineteen URLs at once. `renderedEntriesFor` adds the
    // composed group layout, without which every one of these reads as a stray.
    const unpublished = [];
    for (const route of ROUTES) {
      if (route.path === HOME) continue;
      const published = [...publishedFrom(renderedEntriesFor(route.path))];

      // Guard on the guard: a route whose entry files cannot be found reaches
      // nothing, and every shared source would look unpublished rather than the
      // lookup looking broken.
      expect(
        published.length,
        `Found no modules for ${route.path}.`,
      ).toBeGreaterThan(3);

      for (const shared of SUB_PAGE_SHARED_SOURCES) {
        // `covers` rather than exact equality: this list names a DIRECTORY
        // (`src/components/footer`), which resolves to `…/index.jsx` in a walk.
        if (!published.some((module) => covers(shared, module)))
          unpublished.push(`${route.path} does not reach ${shared}`);
      }
    }

    expect(
      unpublished,
      `SUB_PAGE_SHARED_SOURCES is appended to every non-home URL, but these ` +
        `routes do not render from the file — so a commit to it re-stamps ` +
        `their <lastmod> for a change their HTML never saw:\n  ` +
        `${unpublished.join('\n  ')}`,
    ).toEqual([]);
  });

  it('keeps the detail-only helper out of both shared lists', async () => {
    const { SHARED_ROUTE_SOURCES, SUB_PAGE_SHARED_SOURCES } = await import(
      '@/lib/seo/site'
    );
    const { PROJECT_SOURCES } = await import('@/app/sitemap');
    const DETAIL_ONLY = 'src/lib/seo/projectMeta.js';

    // `projectMetaDescription()` composes the meta description for the eleven
    // project URLs and is called by nothing else, so it belongs to that route's
    // own list. In either shared list it would re-stamp every other URL on the
    // site for a change only these eleven can see — the same class of error as
    // the source list that once pointed at the wrong components directory.
    expect(PROJECT_SOURCES).toContain(DETAIL_ONLY);
    expect(SHARED_ROUTE_SOURCES).not.toContain(DETAIL_ONLY);
    expect(SUB_PAGE_SHARED_SOURCES).not.toContain(DETAIL_ONLY);

    // And that it really is detail-only, read off disk rather than asserted:
    // the claim above is only true while no other route imports it.
    const importers = [...discoverRoutes()]
      .filter((routePath) => routePath !== '/projects/[id]')
      .filter((routePath) =>
        [...publishedFrom(renderedEntriesFor(routePath))].some((module) =>
          covers(DETAIL_ONLY, module),
        ),
      );

    expect(
      importers,
      `${DETAIL_ONLY} is treated as detail-only, but these routes reach it ` +
        `too — it needs to move to a shared list:\n  ${importers.join('\n  ')}`,
    ).toEqual([]);
  });
});

// ── Narrow sources: crawl surface a shared list would over-stamp ────────────
// Three inputs reach many routes and belong in NO shared list, because in each
// case the set of URLs that publishes them is not one of the two the shared
// lists describe. They were all missing from `sources` entirely, which is the
// same defect the shared lists were added for, one notch narrower:
//
//   • `src/components/PageTitle.jsx` renders the `<h1>`/`<h2>` of eight
//     routes — real text in the server HTML — and of neither the homepage nor
//     the eleven project pages, so both shared lists would stamp URLs that
//     publish none of it.
//   • `src/lib/numberWords.js` turns a count into the WORD two routes print:
//     the homepage's `sr-only` summary and the `/projects` description the
//     registry computes (its `<title>`, meta description, cards, JSON-LD and
//     `/llms.txt` line). Editing the table rewrites those sentences with
//     nothing else touched.
//   • `src/components/footer/footer-data.js` holds the two profile URLs
//     `schema.js` states as the Person's `sameAs` — the identity claim an
//     engine merges this site against. The nineteen non-home URLs watch it
//     through `src/components/footer`; the homepage publishes it through the
//     root layout's graph while rendering no footer at all, and watched
//     nothing.
//
// Each check reads REACHABILITY off disk rather than trusting a list, in both
// directions: an input a route publishes and does not watch is a stale
// `<lastmod>`, and one it watches without publishing is an over-stamp.
describe('narrowly shared sources', () => {
  const PAGE_TITLE = 'src/components/PageTitle.jsx';
  const COUNT_HELPER = 'src/lib/numberWords.js';
  const FOOTER_DATA = 'src/components/footer/footer-data.js';
  const DETAIL_PAGE = 'src/app/[locale]/(sub pages)/projects/[id]/page.js';
  const REGISTRY = 'src/lib/seo/site.js';

  /** Whether any of a route's `sources` entries accounts for a module. */
  const watches = (route, module) =>
    route.sources.some((source) => covers(source, module));

  it('watches the shared headline on exactly the routes that render it', async () => {
    const { ROUTES } = await import('@/lib/seo/site');

    const renders = (route) =>
      [...publishedFrom(renderedEntriesFor(route.path))].includes(PAGE_TITLE);

    // Vacuity guard: ten of the eleven render it (`/projects` through its
    // listing component rather than its page file; `/` has its own hero
    // headline instead). A walk that found none would make every assertion
    // below pass while proving nothing.
    expect(ROUTES.filter(renders).map((route) => route.path).sort()).toEqual([
      '/about',
      '/contact',
      '/cv',
      '/guestbook',
      '/journey',
      '/my-past',
      '/notes',
      // #141. Listed here the day the route shipped, which is the point of
      // spelling the set out rather than counting it: a new PageTitle route
      // that forgot the matching `sources` entry fails this case by name.
      '/privacy',
      '/projects',
      '/qualifications',
      '/uses',
    ]);

    const wrong = ROUTES.filter(
      (route) => renders(route) !== watches(route, PAGE_TITLE),
    ).map(
      (route) =>
        `${route.path} ${renders(route) ? 'renders' : 'does not render'} the ` +
        `headline but ${watches(route, PAGE_TITLE) ? 'watches' : 'does not watch'} it`,
    );

    expect(
      wrong,
      `PageTitle emits each section's <h1> and <h2> into the server HTML, so a ` +
        `commit to it changes what these pages say at the top:\n  ` +
        `${wrong.join('\n  ')}`,
    ).toEqual([]);
  });

  it('keeps the headline out of the shared lists and off the project pages', async () => {
    const { SHARED_ROUTE_SOURCES, SUB_PAGE_SHARED_SOURCES } = await import(
      '@/lib/seo/site'
    );
    const { PROJECT_SOURCES } = await import('@/app/sitemap');

    // The detail scene takes its heading from the project record, read off disk
    // rather than asserted — the claim is only true while no import says
    // otherwise, and it is what rules out both shared lists (either would reach
    // these eleven URLs).
    expect(
      [...publishedFrom([DETAIL_PAGE, ROOT_LAYOUT, SUB_PAGE_LAYOUT])],
    ).not.toContain(PAGE_TITLE);

    expect(SHARED_ROUTE_SOURCES).not.toContain(PAGE_TITLE);
    expect(SUB_PAGE_SHARED_SOURCES).not.toContain(PAGE_TITLE);
    expect(PROJECT_SOURCES).not.toContain(PAGE_TITLE);
  });

  it('watches the count helper wherever a published sentence reads through it', async () => {
    const { ROUTES } = await import('@/lib/seo/site');

    // Two ways a route can depend on the word table, and they need different
    // questions asked. FIRST-HAND: the route's own tree imports it — walked
    // with the registry as a BARRIER, because the registry imports it too and
    // without the barrier every route would look like a consumer (the same
    // mechanism the `src/app/data.js` check below uses). THROUGH THE REGISTRY:
    // the entry's own `description` is computed with `countWord`, which is not
    // an import edge at all — it is this file rendering that route's snippet.
    const firstHand = (route) =>
      [...publishedFrom(renderedEntriesFor(route.path), [REGISTRY])].includes(
        COUNT_HELPER,
      );

    const source = readFileSync(path.join(process.cwd(), REGISTRY), 'utf8');
    const definitions = source.slice(
      source.indexOf('const ROUTE_DEFINITIONS'),
    );
    const countedCopy = definitions
      .slice(0, definitions.indexOf('\n];'))
      .split(/\n {2}\{\n/)
      .slice(1)
      .map((entry) => ({
        path: entry.match(/path: '([^']+)'/)?.[1],
        counted: entry.includes('countWord('),
      }))
      .filter((entry) => entry.path && entry.counted)
      .map((entry) => entry.path);

    // Vacuity guards on both halves. FIRST-HAND: the homepage counts projects
    // in its `sr-only` summary, and /privacy counts three of its own tables in
    // the ledes above them — the policy page joined this list when those counts
    // stopped being typed out, which is the event this assertion exists to make
    // someone notice. THROUGH THE REGISTRY: the `/projects` description
    // interpolates the word.
    expect(ROUTES.filter(firstHand).map((route) => route.path)).toEqual([
      '/',
      '/privacy',
    ]);
    expect(countedCopy).toContain('/projects');

    const wrong = [];
    for (const route of ROUTES) {
      const prints = firstHand(route) || countedCopy.includes(route.path);
      if (prints && !watches(route, COUNT_HELPER)) {
        wrong.push(`${route.path} prints a counted word and does not watch it`);
      }
      // The over-stamp direction. Every route REACHES this module through the
      // registry, so watching it on a route whose copy states no count would
      // re-stamp that URL for a table it never reads — the line the data-module
      // note draws, applied one file over.
      if (!prints && watches(route, COUNT_HELPER)) {
        wrong.push(`${route.path} watches it without stating a count`);
      }
    }

    expect(
      wrong,
      `src/lib/numberWords.js decides how a count is spelled, so it is an ` +
        `input to every sentence that prints one:\n  ${wrong.join('\n  ')}`,
    ).toEqual([]);
  });

  it('watches the identity links at every URL that states them', async () => {
    const { ROUTES } = await import('@/lib/seo/site');

    // `personGraph()` is emitted by the ROOT layout, so `sameAs` is stated on
    // all 20 URLs — including the homepage, which is why this cannot be left to
    // `SUB_PAGE_SHARED_SOURCES` and its `src/components/footer` entry.
    const reaching = ROUTES.filter((route) =>
      [...publishedFrom(renderedEntriesFor(route.path))].includes(FOOTER_DATA),
    );
    expect(reaching.length).toBe(ROUTES.length);

    const unwatched = reaching
      .filter((route) => !watches(route, FOOTER_DATA))
      .map((route) => route.path);

    expect(
      unwatched,
      `These URLs state profileGithubUrl / linkedInUrl in their JSON-LD as the ` +
        `Person's sameAs, but do not date themselves by the module holding ` +
        `them — so changing a profile link changes the identity claim a ` +
        `crawler reads with no <lastmod> move:\n  ${unwatched.join('\n  ')}`,
    ).toEqual([]);

    // And the homepage watches the FILE, not the directory: the rest of
    // src/components/footer is the largest block of markup on the other
    // nineteen URLs and reaches `/` nowhere.
    const home = ROUTES.find((route) => route.path === '/');
    expect(home.sources).toContain(FOOTER_DATA);
    expect(home.sources).not.toContain('src/components/footer');
  });
});

// ── The shared data module ──────────────────────────────────────────────────
// `src/app/data.js` holds `projectsData`, `journeyData`, `usesData` and
// `BtnList` — CONTENT, rendered into server HTML as text, links and structured
// data, not infrastructure. The homepage was the third route found publishing
// from it without watching it: `page.js` counts `projectsData` for the `sr-only`
// summary and `Navigation` maps `BtnList` into the eight orbit links, so a
// twelfth project or a renamed nav entry rewrote the homepage's HTML while its
// `<lastmod>` stood still.
//
// The line this draws is the interesting part, and a blanket "watch everything
// reachable" rule would get it wrong. EVERY route can reach the data module,
// because the registry imports `projectsData` to count builds for the
// `/projects` description — so `/contact`, `/my-past` and `/guestbook` reach it
// while rendering nothing from it, and watching it there would re-stamp three
// URLs every time a project record changed. Walking with the registry as a
// BARRIER separates the two: what is left is first-hand use.
describe('shared data module as a source', () => {
  const DATA_MODULE = 'src/app/data.js';
  const REGISTRY = 'src/lib/seo/site.js';

  it('is watched by exactly the routes that render from it', async () => {
    const { ROUTES } = await import('@/lib/seo/site');

    const wrong = [];
    for (const route of ROUTES) {
      const entries = entryFilesFor(route.path);
      // Guard on the guard: a route whose entry files cannot be found would
      // reach nothing and silently pass as "does not render from it".
      expect(
        entries.length,
        `Found no page.js or layout.js for ${route.path}.`,
      ).toBeGreaterThan(0);

      const rendersFromIt = publishedFrom(entries, [REGISTRY]).has(DATA_MODULE);
      const watchesIt = route.sources.includes(DATA_MODULE);

      if (rendersFromIt !== watchesIt) {
        wrong.push(
          rendersFromIt
            ? `${route.path} renders from ${DATA_MODULE} but does not watch it ` +
              `— adding or renaming an entry changes its HTML with no <lastmod> move`
            : `${route.path} watches ${DATA_MODULE} but reaches it only through ` +
              `${REGISTRY} — a project record would re-stamp it for nothing`,
        );
      }
    }

    expect(wrong, `\n  ${wrong.join('\n  ')}\n`).toEqual([]);
  });

  it('separates first-hand use from reach-through-the-registry', async () => {
    const { ROUTES } = await import('@/lib/seo/site');

    // The barrier is the whole mechanism, so assert it actually does something
    // rather than trusting that it does. Without it every route reaches the
    // data module and the check above collapses into "all nine must watch it",
    // which is the over-stamp it exists to avoid.
    const unbarriered = ROUTES.filter((route) =>
      publishedFrom(entryFilesFor(route.path)).has(DATA_MODULE),
    );
    const barriered = ROUTES.filter((route) =>
      publishedFrom(entryFilesFor(route.path), [REGISTRY]).has(DATA_MODULE),
    );

    expect(unbarriered.length).toBe(ROUTES.length);
    expect(barriered.length).toBeLessThan(unbarriered.length);

    // And name the split, so the intent is legible rather than only counted.
    // `/cv` belongs here for the most direct reason of any route on the list:
    // `buildCv()` reads `journeyData`, `usesData.stack` and `projectsData`
    // outright, and the page is nothing but those three rendered — so a data.js
    // edit genuinely does rewrite the document.
    expect(barriered.map((route) => route.path).sort()).toEqual([
      '/',
      '/about',
      '/cv',
      '/journey',
      '/projects',
      '/qualifications',
      '/uses',
    ]);
  });

  it('watches it for the project pages too', async () => {
    const { PROJECT_SOURCES } = await import('@/app/sitemap');

    // Not covered by the loop above — the eleven are generated rather than
    // registered — and the most obviously true case of all: `projectsData` is
    // the record each page renders.
    expect(PROJECT_SOURCES).toContain(DATA_MODULE);
  });
});

// ── Inputs no import graph can see ──────────────────────────────────────────
// `/uses` is the one route whose content is the REPOSITORY. `readBuildFacts()`
// opens `package.json`, `package-lock.json`, `.nvmrc`, `vercel.json`, the
// workflow directory, both test directories and the API route tree, and prints
// what it finds — the Node version, dependency versions, the cron schedule, the
// schematic's stage labels, the spec and route counts.
//
// None of that is an import, so the module walk above is blind to it by
// construction: these are `fs.readFileSync` calls against paths that exist only
// as string literals. `src/lib/uses` was in the source list from the start and
// covers the READER; it says nothing about what the reader reads, so a
// dependency bump rewrote the bill of materials while `<lastmod>` held still.
//
// Same philosophy as the walker, different mechanism: derive the expectation
// from the reader's own source rather than from a list someone maintains.
describe('uses build facts', () => {
  const READER = 'src/lib/uses/buildFacts.js';

  /**
   * Path literals in a file that name something real on disk.
   *
   * A deliberately blunt instrument — every quoted string in the file, filtered
   * to those that `stat` resolves from the repository root. That over-reports
   * in principle (a literal could coincide with a real path without being read)
   * and the over-report is the safe direction: it forces a decision about a new
   * path rather than letting one slip in silently, which is the same trade the
   * `EXCLUDED` map above makes.
   *
   * @param {string} relativeFile Repo-relative path to the reader.
   * @returns {string[]} Repo-relative paths it names, sorted.
   */
  function pathLiteralsIn(relativeFile) {
    const source = readFileSync(path.join(process.cwd(), relativeFile), 'utf8');
    const literals = new Set(
      [...source.matchAll(/['"`]([^'"`\n]{2,60})['"`]/g)].map(
        (match) => match[1],
      ),
    );
    return [...literals]
      .filter((literal) => {
        try {
          statSync(path.join(process.cwd(), literal));
          return true;
        } catch {
          return false;
        }
      })
      .sort();
  }

  it('watches every repository path the build-facts reader opens', async () => {
    const { ROUTES } = await import('@/lib/seo/site');
    const uses = ROUTES.find((route) => route.path === '/uses');
    const inputs = pathLiteralsIn(READER);

    // Guard on the guard. If the regex or the reader's shape ever changes so
    // that nothing is extracted, every assertion below passes vacuously — and
    // this is the check most exposed to that, since it is scraping source text
    // for string literals rather than following a structure.
    expect(inputs.length).toBeGreaterThanOrEqual(8);
    expect(inputs).toContain('package.json');
    expect(inputs).toContain('package-lock.json');

    const unwatched = inputs.filter(
      (input) =>
        !uses.sources.some(
          (source) => input === source || input.startsWith(`${source}/`),
        ),
    );

    expect(
      unwatched,
      `readBuildFacts() reads these and prints them on /uses, but the route's ` +
        `sources do not watch them, so the page's stated facts can change with ` +
        `no <lastmod> move:\n  ${unwatched.join('\n  ')}\n\n` +
        `Add them to the /uses entry in src/lib/seo/site.js.`,
    ).toEqual([]);
  });

  it('does not watch build-fact paths the reader stopped reading', async () => {
    const { ROUTES, SHARED_ROUTE_SOURCES } = await import('@/lib/seo/site');
    const uses = ROUTES.find((route) => route.path === '/uses');
    const inputs = pathLiteralsIn(READER);

    // The other direction. `/uses` is the most frequently re-stamped route on
    // the site, so a path left behind after the reader stopped opening it is a
    // standing over-stamp — and the only list that would ever say so is this
    // one, since nothing else connects the registry entry to the reader.
    //
    // Only paths OUTSIDE `src/` are checked: the rest of the entry is source
    // directories the page renders from, which this reader knows nothing about.
    const stale = uses.sources.filter(
      (source) =>
        !source.startsWith('src/') &&
        !SHARED_ROUTE_SOURCES.includes(source) &&
        !inputs.some(
          (input) => input === source || input.startsWith(`${source}/`),
        ),
    );

    expect(
      stale,
      `The /uses entry watches these, but ${READER} no longer names them:\n  ` +
        `${stale.join('\n  ')}`,
    ).toEqual([]);
  });
});
