// /sitemap.xml (issue #32, W1). GENERATED, never hand-maintained (P1).
//
// The site had no sitemap at all before this (verified: 404 in production),
// which left 21 indexable URLs undeclared and made `/projects/1`…`/projects/11`
// reachable only by a crawler successfully rendering and then following the
// `/projects` listing — a single point of failure for the entire project corpus
// (F8).
//
// ── Why this file hand-lists nothing ────────────────────────────────────────
// Two sources feed it and both are already the source of truth for something
// else:
//
//   • `ROUTES` (src/lib/seo/site.js) — the same registry the canonical builder,
//     robots.js and llms.txt read.
//   • `projectsData` (src/app/data.js) — the SAME array
//     `generateStaticParams()` enumerates in
//     src/app/(sub pages)/projects/[id]/page.js.
//
// That second one is a correctness requirement, not a convenience. That route
// sets `dynamicParams = false`, so any URL NOT produced by
// `generateStaticParams()` is rejected at the routing layer with a 404. A
// hand-listed sitemap entry for a project that had been removed from the data
// would therefore declare a URL that answers 404 — the exact class of error
// Search Console reports as a coverage failure. Deriving both from one array
// makes the two provably equal (risk §10.3).
//
// tests/unit/sitemapDrift.test.js enforces the other direction: a new `page.js`
// on disk with no registry entry fails CI.

import { projectsData } from '@/app/data';
import { projectPath } from '@/lib/projects/paths';
import { NOTES_I18N_DIR, readNotes } from '@/lib/notes/readNotes';
import { LOCALES } from '@/i18n/locales';
import { absoluteUrl, alternatesFor } from '@/lib/seo/canonical';
import { lastModifiedFor } from '@/lib/seo/lastModified';
import {
  ROUTES,
  SHARED_ROUTE_SOURCES,
  SUB_PAGE_SHARED_SOURCES,
  isTranslated,
} from '@/lib/seo/site';

// Static: the registry and the project data are both build-time constants, and
// `lastModifiedFor` shells out to git — which must happen at build, never per
// request.
export const dynamic = 'force-static';

// Every project page shares one modification source set. Computed once rather
// than per project: all 11 are rendered by the same template from the same
// data file, so the answer is identical for each and would otherwise cost 11
// git spawns to learn that.
//
// `src/components/case-study`, NOT `src/components/projects`. The two are
// easy to confuse, and until 2026-09-12 this list named the wrong directory
// (then `components/project-detail`, the 3D scene issue #31 replaced).
// `components/projects` renders the /projects LISTING (the cards, the filter
// tabs, the scene behind them) and is already the listing route's own
// `sources` entry in site.js; the detail route imports nothing from it. The
// detail route renders out of `components/case-study` (the chapters, the
// index, the palette commands), its chapter derivation and build-time figures
// in `lib/caseStudy`, and the motion tokens in `lib/motion/caseStudy.js`.
//
// Naming the listing directory here broke `<lastmod>` in BOTH directions, which
// is why it is worth a paragraph. A change to the detail scene, intro or loader
// left all eleven dates untouched — the stale half, and the obvious one. But a
// change to a listing card also re-stamped all eleven detail URLs as modified,
// which is a date asserting a change that did not happen to those documents:
// the same fabrication `new Date()` would commit, arrived at by aliasing rather
// than by reading the clock. P4 rules out both.
//
// `SHARED_ROUTE_SOURCES` is appended for the same reason it is appended to every
// registry entry — see the note beside it in site.js. Two of its three entries
// are imported here outright: the detail page calls `projectPage(project)` from
// `schema.js`, which in turn calls `absoluteUrl` from `canonical.js`. The third,
// the registry itself, is reached only TRANSITIVELY through those two — they
// read `ORIGIN` for the canonical each page declares about itself and for the
// `@id`s, and `IDENTITY` for the `Person` the page points its authorship at.
// Editing the site identity, the URL normaliser or the graph's shape rewrites
// all eleven documents, so each has to move their date.
//
// Pinned by the `project detail sources` cases in tests/unit/sitemapDrift.test.js,
// which resolve this route's real import graph off disk.
export const PROJECT_SOURCES = [
  'src/app/[locale]/(sub pages)/projects/[id]/page.js',
  'src/app/data.js',
  'src/components/case-study',
  'src/lib/caseStudy',
  'src/lib/motion/caseStudy.js',
  // Every project URL is built here; a change rewrites all eleven addresses.
  'src/lib/projects/paths.js',
  // Detail-only, and therefore listed here rather than in either shared set:
  // `projectMetaDescription()` composes each project's meta description from
  // the record's own facts instead of reusing its on-page blurb, so a change to
  // how that sentence is built rewrites the snippet a crawler displays for all
  // eleven URLs — and no other route calls it.
  'src/lib/seo/projectMeta.js',
  // The `programmingLanguage` source and its reader. Detail-only for the same
  // reason as projectMeta.js above — no other route publishes a language claim
  // — and BOTH are listed because they fail differently: the JSON changes when
  // a refresh finds new languages (a change to what is published), and the
  // reader changes when the withholding rules change (also a change to what is
  // published, for a different set of projects). Watching only the reader would
  // leave a refreshed language list insisting the documents were unchanged.
  'src/lib/seo/projectLanguages.js',
  'src/data/project-languages.json',
  // Inputs the case-study readers open from OUTSIDE any directory above, in
  // the same reader-and-read pairing as projectLanguages.js: the reader is
  // watched through `src/lib/caseStudy`, but watching only the reader leaves
  // what it reads moving under it. `versions.js` resolves every "Built with"
  // version from the lockfile (the manifest's range as fallback, `engines.node`
  // for the runtime), and `figures.js` imports both generated test-count files
  // for the outcomes figures — so a dependency bump or a regenerated count
  // changes what the prerendered page prints, and each file has to move the
  // eleven dates. The /uses entry in site.js watches the same four for the
  // same reason. The two manifests are read through `readJson`, which no
  // import walk sees; `case-study version sources` in sitemapDrift.test.js
  // pins them against the reader's own source.
  'package.json',
  'package-lock.json',
  'tests/vitest-cases.json',
  'tests/browser-cases.json',
  // The case-study media: the hero still and loop, the walkthrough stills and
  // the gallery screens, all loaded by URL from the records in data.js
  // (`/projects/<project>/…`). The browser fetches them, so no import or read
  // edge exists — but replacing one changes what the prerendered page shows as
  // surely as editing the record that names it, and until 2026-12-05 an
  // asset-only commit moved no date. The DIRECTORY, not the current file list:
  // every file under it is detail-page media (nothing else references
  // `public/projects`), and a new project's media lands beside it. Pinned in
  // both directions by `tests/unit/sitemapDrift.test.js`: the stray check
  // resolves these URLs from the records (`publicAssetPathsIn`), and the
  // `public asset` case fails when a loaded asset is unwatched.
  'public/projects',
  // The detail route's own card handlers. Listed as files for the same reason
  // the entry above names `page.js` rather than the directory — `[id]/` also
  // holds `loading.js`, which renders nothing a crawler reads — and they are
  // detail-only: these two draw the card for all ELEVEN project URLs, so an
  // edit to either redraws every project preview on the site. Nothing else
  // watches them, because a page does not import its `opengraph-image.js`;
  // Next composes the two, so no dependency walk can reach them.
  'src/app/[locale]/(sub pages)/projects/[id]/opengraph-image.js',
  'src/app/[locale]/(sub pages)/projects/[id]/twitter-image.js',
  ...SHARED_ROUTE_SOURCES,
  // These eleven live inside the `(sub pages)` group too, so they render the
  // group layout, its footer and its two nav links, and take their metadata
  // through `sectionMetadata()` exactly as the eight section routes do.
  ...SUB_PAGE_SHARED_SOURCES,
];

// What every note page renders from BESIDES its own markdown file: the route
// template, the reader that parses it, and the shared sets every route carries.
// Listed separately from the per-note source so `lastModifiedFor` can date each
// document by its own history while still moving all of them when the template
// or the parser changes — which genuinely does rewrite every note.
export const NOTE_SHARED_SOURCES = [
  'src/app/[locale]/(sub pages)/notes/[slug]/page.js',
  'src/lib/notes/readNotes.js',
  // The description composer and the window it measures against. `readNotes`
  // attaches the finished string to every record, so a change to either one
  // rewrites what EVERY note publishes as its meta description and as its
  // `TechArticle` description — a change to the documents' metadata that the
  // documents themselves cannot show, which is precisely the case `<lastmod>`
  // is here to carry.
  'src/lib/seo/noteMeta.js',
  'src/lib/seo/descriptionWindow.js',
  // The detail route's own card handlers, listed for exactly the reason the
  // eleven project pages list theirs: a page does not import its
  // `opengraph-image.js` — Next composes the pair by convention — so no
  // dependency walk can reach them, and the omission is invisible in review
  // because nothing looks wrong at either end.
  //
  // These two draw the preview for EVERY note URL. Redraw one and what every
  // crawler and unfurler DISPLAYS for the document changes, while the markup
  // does not move (the `<meta>` tag keeps the same URL), so `<lastmod>` is the
  // only signal there is — and it was swearing the documents were unchanged.
  'src/app/[locale]/(sub pages)/notes/[slug]/opengraph-image.js',
  'src/app/[locale]/(sub pages)/notes/[slug]/twitter-image.js',
  ...SHARED_ROUTE_SOURCES,
  ...SUB_PAGE_SHARED_SOURCES,
];

// ── Locales (issue #82) ─────────────────────────────────────────────────────
// A translated page is twenty documents, one per locale, and each is listed as
// its own <url> — Google's sitemap form of hreflang. Every entry in a cluster
// carries the SAME `xhtml:link` alternates set (all twenty plus `x-default`),
// built by the same `alternatesFor()` that writes the <head> tags, so the
// sitemap and the documents cannot disagree about which URLs are siblings.
//
// English-only documents (the privacy policy) are listed ONCE, at
// their English URL, with no alternates: their locale URLs canonicalise to the
// English one, and a sitemap may list only canonical URLs.
//
// `lastModified` is shared across a cluster: the twenty documents are rendered
// from the same sources, plus their catalogues — which is why `messages/` is a
// source of every translated route (MESSAGE_SOURCES below).
export const MESSAGE_SOURCES = ['messages'];

const localized = (path, base) =>
  LOCALES.map((locale) => {
    const { canonical, languages } = alternatesFor(path, { locale: locale.code });
    return { ...base, url: canonical, alternates: { languages } };
  });

export default function sitemap() {
  // `lastModified` is omitted (undefined) wherever git cannot answer — see the
  // module note in src/lib/seo/lastModified.js. Next drops undefined fields, so
  // no URL ever carries a fabricated date (P4).
  const routeEntries = ROUTES.filter((route) => route.indexable).flatMap(
    (route) => {
      const translated = isTranslated(route.path);
      const base = {
        lastModified: lastModifiedFor(
          translated ? [...route.sources, ...MESSAGE_SOURCES] : route.sources,
        ),
        changeFrequency: route.changeFrequency,
        priority: route.priority,
      };
      return translated
        ? localized(route.path, base)
        : [{ ...base, url: absoluteUrl(route.path) }];
    },
  );

  const projectLastModified = lastModifiedFor([...PROJECT_SOURCES, ...MESSAGE_SOURCES]);
  const projectEntries = projectsData.flatMap((project) =>
    localized(projectPath(project), {
      lastModified: projectLastModified,
      changeFrequency: 'monthly',
      // Below the /projects listing (0.9) that collects them, above /my-past.
      // These are the pages carrying the most specific, most rankable content
      // on the site, so they sit high.
      priority: 0.7,
    }),
  );

  // The engineering notes (W8), one URL per document in `docs/`. Generated from
  // the SAME `readNotes()` call that `generateStaticParams()` enumerates in
  // src/app/(sub pages)/notes/[slug]/page.js — the identical correctness
  // requirement the project pages have, and for the identical reason: that
  // route sets `dynamicParams = false`, so a sitemap entry for a slug the
  // reader does not produce would declare a URL answering 404.
  //
  // `lastModified` is computed PER NOTE rather than once for the set. Unlike
  // the eleven project pages — which share a template and a data file, so any
  // edit genuinely does touch all of them — each note is its own document with
  // its own history, and dating them together would restamp every note whenever
  // one was edited.
  //
  // Translated since 2026-11-10, so each note is a cluster of twenty URLs like
  // a project page. The cluster's date also watches the translation caches and
  // the catalogues: re-translating a passage changes what the locale URLs say.
  const noteEntries = readNotes().flatMap((note) =>
    localized(`/notes/${note.slug}`, {
      lastModified: lastModifiedFor([
        note.source,
        ...NOTE_SHARED_SOURCES,
        NOTES_I18N_DIR,
        ...MESSAGE_SOURCES,
      ]),
      changeFrequency: 'monthly',
      priority: 0.5,
    }),
  );

  // The CV PDF is deliberately ABSENT (owner call 2026-09-26). It was listed
  // here while it was indexable by decision (F6); it now declares /cv as its
  // canonical via a `Link` header (next.config.mjs), and a sitemap must list
  // only canonical URLs — an entry whose canonical points elsewhere is a
  // mixed signal Search Console reports.
  return [...routeEntries, ...projectEntries, ...noteEntries];
}
