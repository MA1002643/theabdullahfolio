'use client';

import { useEffect, useMemo, useState } from 'react';
import { createTranslator } from 'next-intl';
import { DEFAULT_LOCALE } from '@/i18n/locales';
import { whenIdle } from '@/lib/whenIdle';

// The sitewide palette's own copy (issue #41) is FETCHED, not shipped with
// the page: it is only read once a visitor opens ⌘K, and every route already
// carries the 8 kB client-message budget (tests/fitness/i18nBudget.test.js).
// The same pattern as UsesPalette's copy: one dynamic import per locale,
// memoised; a failed locale falls back to English; a failed English chunk
// leaves the palette with what the global catalogue words (routes, languages).
//
// The fetch starts in idle time after mount — long before a hand reaches the
// shortcut — or at once when `eager` is set (the palette was opened first).

const pending = new Map();

export function loadPaletteSiteCopy(locale) {
  if (!pending.has(locale)) {
    pending.set(
      locale,
      import(`../../../messages/${locale}/PaletteSite.json`).then(
        (mod) => mod.default ?? null,
        () => {
          pending.delete(locale);
          return null;
        },
      ),
    );
  }
  return pending.get(locale);
}

export function usePaletteSiteCopy(locale, eager = false, load = loadPaletteSiteCopy) {
  const [copy, setCopy] = useState(null);
  const [wanted, setWanted] = useState(eager);

  useEffect(() => {
    if (eager) setWanted(true);
    if (wanted || eager) return undefined;
    return whenIdle(() => setWanted(true), 4000);
  }, [eager, wanted]);

  // `eager` is a dependency on purpose: a failed chunk fetch resolves null and
  // is evicted from the memo map, so re-running here retries it. Without that,
  // one bad fetch left the palette without its sitewide commands for the whole
  // visit (the deferred-dialogs lesson; burn-in caught the fit-check row absent
  // through a full 60 s open, 2026-11-24). Once the copy is loaded the guard
  // short-circuits, so an open never re-fetches what it already has.
  useEffect(() => {
    if (!wanted || copy?.locale === locale) return undefined;
    let cancelled = false;
    load(locale)
      .then((messages) =>
        messages || locale === DEFAULT_LOCALE ? messages : load(DEFAULT_LOCALE),
      )
      .then((messages) => {
        if (!cancelled && messages) setCopy({ locale, messages });
      });
    return () => {
      cancelled = true;
    };
  }, [locale, wanted, eager, copy, load]);

  const messages = copy?.locale === locale ? copy.messages : null;
  return useMemo(
    () =>
      messages
        ? createTranslator({ locale, messages: { PaletteSite: messages }, namespace: 'PaletteSite' })
        : null,
    [locale, messages],
  );
}
