import { expect, settle, test } from '../support/test.js';

// The case study's integrated browser journey (issue #31). The component
// suite drives the chapter index, the reading-band spies and the reveal gates
// one at a time; nothing until now took the path a visitor takes — a jump
// from the index writing the hash, moving focus AND updating the index's own
// current row, then the hand-off to a sibling project — in a real browser,
// where smooth scroll, IntersectionObserver and :target all actually run.
//
// Tagged @cross-browser: scrolling, hash navigation and focus management are
// the engine's, and the phone projects add the touch path through the index
// sheet. Viewports are pinned per describe (the rail is a ≥1024px layout, the
// pill a narrow one), the same way the palette spec pins its phone trigger.

const PAGE = '/projects/theabdullahfolio';

test.describe('case study: chapter jumps and the project hand-off', { tag: '@cross-browser' }, () => {
  // Reduced motion for determinism: jumps scroll instantly (read at the
  // moment of the click) and the entrances collapse, so every assertion is
  // about the journey, not about catching a tween mid-flight.
  test.use({
    viewport: { width: 1280, height: 900 },
    contextOptions: { reducedMotion: 'reduce' },
  });

  test('a jump writes the fragment, focuses the heading, and moves the index; the hand-off reaches the next project', async ({ page }) => {
    await page.goto(PAGE);
    await settle(page);

    const rail = page.locator('.cs-index__rail');
    await expect(rail).toBeVisible();

    // Jump to a late chapter from the rail.
    const link = rail.locator('a[href="#chapter-outcomes"]');
    await link.click();

    // The fragment is written (replaceState, so the URL is shareable)…
    await expect(page).toHaveURL(/#chapter-outcomes$/);
    // …focus continues from the chapter's heading (tabIndex -1)…
    await expect(page.locator('#chapter-outcomes-title')).toBeFocused();
    // …and the reading-band spy hands the index's current row to the same
    // chapter once the scroll lands.
    await expect(rail.locator('a[aria-current="location"]')).toHaveAttribute(
      'href',
      '#chapter-outcomes',
    );

    // A second jump back up: the index must follow both directions.
    await rail.locator('a[href="#chapter-overview"]').click();
    await expect(page).toHaveURL(/#chapter-overview$/);
    await expect(page.locator('#chapter-overview-title')).toBeFocused();
    await expect(rail.locator('a[aria-current="location"]')).toHaveAttribute(
      'href',
      '#chapter-overview',
    );

    // The hand-off. The sibling navigation is sr-only until focus lands in it
    // (WCAG 2.4.7 — see page.js); a keyboard user reaches it and continues to
    // the next project without going back through the listing.
    const next = page.getByRole('link', { name: /^Next project:/ });
    await next.focus();
    await expect(next).toBeFocused();
    const href = await next.getAttribute('href');
    expect(href).toMatch(/^\/projects\/[a-z][\w-]*$/);
    await next.press('Enter');
    await page.waitForURL(`**${href}`);
    await settle(page);
    // The destination is a case study too: its h1 and its own index rail.
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Chapters' })).toBeAttached();
  });
});

test.describe('case study: the index sheet on a phone', { tag: '@cross-browser' }, () => {
  // No `isMobile`: Firefox does not support it, and nothing here needs it.
  test.use({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    contextOptions: { reducedMotion: 'reduce' },
  });

  test('the pill opens the sheet; a chapter jump closes it, writes the hash and focuses the heading', async ({ page }) => {
    await page.goto(PAGE);
    await settle(page);

    // The privacy notice is fixed to the bottom edge at z-60, one layer above
    // the pill (z-55), and on WebKit its taller text metrics cover the pill's
    // whole hit target — Playwright then retries the click for the full test
    // timeout ("subtree intercepts pointer events"; nightly webkit and
    // mobile-safari, 2026-12-15). Dismiss it the way a visitor does — Escape
    // is a decline-in-place, privacy-notice-escape.spec.js's contract — so
    // this test goes back to being about the sheet, not the notice.
    const notice = page.locator('section[aria-label="Privacy notice"]');
    if (await notice.count()) {
      await page.keyboard.press('Escape');
      await expect(notice).toBeHidden();
    }

    const pill = page.locator('.cs-index__pill');
    await expect(pill).toBeVisible();
    await expect(pill).toHaveAttribute('aria-expanded', 'false');

    await pill.click();
    const sheet = page.getByRole('dialog', { name: 'Chapters' });
    await expect(sheet).toBeVisible();
    await expect(pill).toHaveAttribute('aria-expanded', 'true');

    await sheet.locator('a[href="#chapter-stack"]').click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/#chapter-stack$/);
    await expect(page.locator('#chapter-stack-title')).toBeFocused();
    // The pill now reports the jumped-to chapter's position.
    await expect(pill).not.toHaveText(/Chapter 1 of/);
  });
});

test.describe('case study: the reading-progress hairline', { tag: '@cross-browser' }, () => {
  // FULL motion: the hairline is gated behind prefers-reduced-motion, and its
  // whole contract is branch-per-engine — an engine with CSS scroll-timeline
  // fills it with the document's scroll; one without must never draw it
  // (its zero state lives in the base rule). Both branches are asserted, so
  // this test is meaningful on Firefox exactly because it lacks the feature.
  test.use({ viewport: { width: 1280, height: 900 } });

  const scaleX = (bar) =>
    bar.evaluate((el) => {
      const transform = getComputedStyle(el).transform;
      return transform === 'none' ? 1 : new DOMMatrix(transform).a;
    });

  test('fills with the document scroll where scroll-timeline exists, and never draws where it does not', async ({ page }) => {
    await page.goto(PAGE);
    await settle(page);
    const bar = page.locator('.cs-progress');
    await expect(bar).toBeAttached();

    const supported = await page.evaluate(() => CSS.supports('animation-timeline: scroll()'));
    if (!supported) {
      expect(await scaleX(bar)).toBe(0);
      return;
    }

    // Near the top: barely filled.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect.poll(() => scaleX(bar)).toBeLessThan(0.05);
    // At the end of the read: full.
    await page.evaluate(() =>
      window.scrollTo(0, document.documentElement.scrollHeight),
    );
    await expect.poll(() => scaleX(bar)).toBeGreaterThan(0.98);
  });
});
