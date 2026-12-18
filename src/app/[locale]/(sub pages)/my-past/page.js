import Image from 'next/image';
import bg from '../../../../../public/background/contact-bg.png';
import AuroraDustMount from '@/components/AuroraDustMount';
import PastLaptop from '@/components/my-past/PastLaptop';
import PageTitle from '@/components/PageTitle';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import IntlScope from '@/i18n/IntlScope';
import { routeCopy, routeMetadata } from '@/lib/og/meta';
import JsonLd from '@/components/seo/JsonLd';
import { sectionPage } from '@/lib/seo/schema';
import { routeFor } from '@/lib/seo/site';

// Route registry entry — the single source for this route's title,
// description, sitemap entry and JSON-LD (issue #32, W1/W7).
const ROUTE = routeFor('/my-past');

// The archive gets a real route (it was a deliberate 404 before — see the
// BtnList note in src/app/data.js) because its share card needs one: social
// crawlers refuse to unfurl a 404, so a dedicated /my-past OG image is only
// reachable from a page that answers 200. The old portfolio itself lands
// here later; until then the page states what the archive is, in the same
// voice as every other sub-page.
export function generateMetadata({ params }) {
  return routeMetadata(ROUTE.path, params);
}

export default async function MyPast({ params }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const copy = await routeCopy(ROUTE.path, locale);
  const t = await getTranslations({ locale, namespace: 'MyPast' });
  return (
    // Fragment, not <main>: the (sub pages) layout already provides the one
    // <main> landmark (issue #86 — nested <main> is invalid HTML).
    <IntlScope locale={locale} route={ROUTE.path}>
      {/* WebPage + BreadcrumbList (issue #32, W2). Declares this route as part
          of the site and about `#person`, and gives it the Home → here trail
          the project pages get. Built from the same registry entry the title
          and the sitemap read, so the three cannot disagree. */}
      <JsonLd
        id="ld-my-past"
        data={sectionPage({
          path: ROUTE.path,
          name: copy.title,
          description: copy.description,
          locale,
        })}
      />
      {/* Background mirrors the about/contact pages: contact-bg at half
          opacity under a deepening overlay, with the cursor-reactive aurora
          composited over the top. `alt=""` marks it decorative. */}
      <Image
        src={bg}
        alt=""
        loading="eager"
        fetchPriority="low"
        sizes="100vw"
        className="fixed left-0 top-0 -z-50 h-full w-full object-cover object-center opacity-50"
      />
      <div className="fixed left-0 top-0 -z-40 h-full w-full bg-black/70" />
      <AuroraDustMount />

      <PageTitle title={t('title')} subtitle={t('subtitle')} replayOnView />

      {/* The archive's copy — in the OLD portfolio's gold (#e9b171, the
          colour its about-page paragraphs used), not this site's fire-amber:
          the page wears the archive's exact three-colour theme (teal
          #2d9687 · magenta #c22085 · gold #e9b171 — the trio its own
          scrollbar gradient named). The archive itself is OPEN (issue
          #224): a stand-alone hand-coded site in public/past/, served at
          /past outside the locale tree. */}
      <p className="mx-auto mt-8 max-w-2xl px-4 text-center font-light leading-relaxed text-[#e9b171]">
        {t('holding')}
      </p>

      {/* The archive itself, LIVE inside a MacBook frame: the screen is an
          iframe of /past, so scrolling inside it scrolls the real page.
          Works only with the /past frame-ancestors override in
          next.config.mjs — see the notes on the component. */}
      <PastLaptop locale={locale} />

      {/* A plain anchor, deliberately not next-intl's Link: /past is the
          static archive an afterFiles rewrite serves from public/past/
          (next.config.mjs), so a locale prefix would 404 it and a
          client-side transition has no app route to hand over to. */}
      <p className="mt-8 text-center">
        {/* The old contact page's #gooey-button scheme, verbatim: teal
            #2d9687 border + label on transparent, both lifting to #36b59e
            on hover (5.8:1 and 8.3:1 on black — AA). Teal was the old
            site's dominant colour; this is where it lives on this page. */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages --
            /past is NOT a page: it is the static archive in public/past/,
            reached by rewrite, so next/link has nothing to prefetch and
            next-intl's Link would locale-prefix it into a 404. */}
        <a
          href="/past"
          className="inline-block rounded-full border border-[#2d9687] bg-black/60 px-8 py-3 font-light tracking-wide text-[#2d9687] transition-colors hover:border-[#36b59e] hover:bg-[#2d9687]/10 hover:text-[#36b59e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#36b59e] focus-visible:ring-offset-2 focus-visible:ring-offset-black"
        >
          {t('enter')}
        </a>
      </p>
    </IntlScope>
  );
}
