import { expect, settle, test } from '../support/test.js';

// Left-to-right islands in a right-to-left page (issue #82 follow-up).
//
// On /ar the footer's email address once printed backwards — `moc.liamg@…` —
// because each glyph of its hover effect is an inline-block, and inline-blocks
// are bidi-neutral: in an RTL paragraph they are laid out right to left. It was
// fixed with `dir="ltr"` on DecipherEmail, but found by the owner, not by CI,
// because no browser test visited a right-to-left page. This reads the address
// the way a sighted visitor does — glyph by glyph, in the order they sit on
// screen — and compares it with the address itself.
//
// Tagged @cross-browser: bidi resolution is the engine's, and WebKit and
// Firefox are exactly where an RTL layout differs from Chromium's.

// The glyphs of a per-character effect, joined in VISUAL order: line by line,
// top to bottom, and left to right within a line. Every glyph is an
// inline-block, so a narrow phone can wrap the address between any two of them.
// Sorting by x alone once read a wrapped `...gmail.co` + `m` as
// `...abdullamh...gmail.co` on Linux WebKit's iPhone, whose fonts set the
// address one glyph wider than the line (#198). A glyph joins a line when its
// vertical centre falls inside that line's first glyph. The effect paints a
// space as a no-break space; it reads as a space.
async function visualText(locator) {
  return locator.evaluate((root) => {
    const glyphs = [...root.querySelectorAll('.hover-text__char')].map((el) => {
      const box = el.getBoundingClientRect();
      return { x: box.left, top: box.top, bottom: box.bottom, ch: el.dataset.char };
    });
    const lines = [];
    for (const g of [...glyphs].sort((a, b) => a.top - b.top)) {
      const mid = (g.top + g.bottom) / 2;
      const line = lines.find((l) => mid > l.top && mid < l.bottom);
      if (line) line.glyphs.push(g);
      else lines.push({ top: g.top, bottom: g.bottom, glyphs: [g] });
    }
    return lines
      .map((l) => l.glyphs.sort((a, b) => a.x - b.x).map((g) => (g.ch === ' ' ? ' ' : g.ch)).join(''))
      .join('');
  });
}

test.describe('left-to-right content in a right-to-left page', { tag: '@cross-browser' }, () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  for (const path of ['/ar/about', '/about']) {
    test(`${path}: the footer email reads left to right, in order`, async ({ page }) => {
      await page.goto(path);
      await settle(page);
      const email = page.locator('.hover-text--decipher').first();
      await email.scrollIntoViewIfNeeded();
      // The address as text — the screen-reader twin beside the effect.
      const address = (await email.locator('xpath=following-sibling::span[1]').textContent()).trim();
      expect(address).toMatch(/^\S+@\S+\.\S+$/);
      expect(await visualText(email)).toBe(address);
    });
  }

  // The contact name field is dir="auto", and FireInput paints its value in a
  // flex overlay. The overlay's `dir` once sat on the text child only, which
  // reorders the glyphs but leaves the container's flex-start on the PAGE's
  // side: an Arabic name on /contact painted at the left while the caret sat
  // right, and a Latin name on /ar/contact the reverse. Measured, not read
  // from attributes: which edge of the field the painted copy hugs.
  for (const [path, value, edge] of [
    ['/contact', 'محمد عبدالله', 'right'],
    ['/ar/contact', 'Muhammad', 'left'],
  ]) {
    test(`${path}: a ${edge === 'right' ? 'right-to-left' : 'left-to-right'} name paints at the caret's edge`, async ({ page }) => {
      await page.goto(path);
      await settle(page);
      const input = page.locator('input#name');
      await input.scrollIntoViewIfNeeded();
      await input.fill(value);
      const gap = await input.evaluate((el) => {
        const field = el.getBoundingClientRect();
        const text = el.parentElement.querySelector('.fire-input-overlay-text').getBoundingClientRect();
        return { left: text.left - field.left, right: field.right - text.right };
      });
      // The near edge is just the field's padding; the far one is most of its width.
      expect(gap[edge]).toBeLessThan(gap[edge === 'right' ? 'left' : 'right']);
    });
  }

  // A value longer than the field has to keep its END in view as it is typed
  // (the input's own scroll-to-caret is off, because its text is transparent,
  // so FireInput pins the scroll itself). The pin once assumed left-to-right:
  // `scrollLeft = scrollWidth`, which a right-to-left field clamps to 0, its
  // START, so a long Arabic name scrolled off the left past the caret.
  for (const [path, word, end] of [
    ['/contact', 'عبدالله ', 'left'],
    ['/ar/contact', 'Abdullah ', 'right'],
  ]) {
    test(`${path}: a long ${end === 'left' ? 'right-to-left' : 'left-to-right'} name keeps its end in view`, async ({ page }) => {
      await page.goto(path);
      await settle(page);
      const input = page.locator('input#name');
      await input.scrollIntoViewIfNeeded();
      await input.fill(word.repeat(12).trim());
      const gap = await input.evaluate((el) => {
        const field = el.getBoundingClientRect();
        const text = el.parentElement.querySelector('.fire-input-overlay-text').getBoundingClientRect();
        return { left: text.left - field.left, right: field.right - text.right };
      });
      const start = end === 'left' ? 'right' : 'left';
      // The start overflows the field; the end sits inside it, within the padding.
      expect(gap[start]).toBeLessThan(0);
      expect(gap[end]).toBeGreaterThanOrEqual(-1);
      expect(gap[end]).toBeLessThan(40);
    });
  }

  test('/ar/about: the footer terminal keeps its handles left to right', async ({ page }) => {
    await page.goto('/ar/about');
    await settle(page);
    const terminal = page.locator('.footer-term');
    await terminal.scrollIntoViewIfNeeded();
    await expect(terminal).toHaveAttribute('dir', 'ltr');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });
});

// The case study's direction-sensitive layouts (issue #31). Grid and flex
// order mirror under RTL on their own — which is exactly why they must be
// MEASURED: nothing fails to compile when a physical class sneaks in and pins
// a panel to the left in both directions. Full motion on purpose: the pinned
// walkthrough panel exists only at ≥1024px without reduced motion, and the
// media reveal whose edge flips with the direction (ClipMedia) only plays
// then.
test.describe('the case study mirrors under right to left', { tag: '@cross-browser' }, () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('/ar/projects/theabdullahfolio: the walkthrough panel sits at the reading end, the gallery runs right to left', async ({ page }) => {
    await page.goto('/ar/projects/theabdullahfolio');
    await settle(page);

    // The walkthrough: under RTL the steps column is the FIRST grid column,
    // laid out at the right, so the sticky media panel sits at the left — the
    // reading END — with no extra rule (Walkthrough.jsx). Compare centres:
    // the two columns share a row, so x-order is the whole question.
    const steps = page.locator('.cs-walk__steps');
    const panel = page.locator('.cs-walk__panel');
    const [s, p] = [await steps.boundingBox(), await panel.boundingBox()];
    expect(s).not.toBeNull();
    expect(p).not.toBeNull();
    expect(p.x + p.width / 2).toBeLessThan(s.x + s.width / 2);

    // The walkthrough media opens from its reading-start edge: in RTL the
    // closed pose hides everything to the LEFT (inset's fourth value), so a
    // reveal grows from the right. Read the server-rendered closed pose from
    // a clip that has not entered the viewport yet.
    const closed = await page
      .locator('.cs-walk__frame [data-cs-clip]')
      .first()
      .evaluate((el) => el.style.clipPath);
    expect(closed).toBe('inset(0% 0% 0% 100%)');

    // The gallery strip runs right to left: the first screen sits to the
    // RIGHT of the second, whichever strip (native or pinned) is mounted.
    const items = page.locator('.cs-gallery__item');
    const [first, second] = [await items.nth(0).boundingBox(), await items.nth(1).boundingBox()];
    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(first.x).toBeGreaterThan(second.x);
  });
});

// One rule for every contact field, in every locale: EMPTY, the caret waits on
// the page's side; TYPED, the text follows its own direction (its script for a
// name, subject or message; always left to right for an email address). On
// /ur/contact the empty name, subject and message once started at the left
// (an empty dir="auto" has no letters to go by and resolves ltr) while the
// email started at the right, and an address typed there was laid out right to
// left. The painted overlay must resolve exactly as its field does.
test.describe('contact fields: reading direction', { tag: '@cross-browser' }, () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  const FIELDS = ['name', 'email', 'subject', 'message'];
  const typed = (id, script) => (id === 'email' || script === 'latin' ? 'ltr' : 'rtl');

  for (const [path, pageDir] of [['/contact', 'ltr'], ['/ur/contact', 'rtl']]) {
    test(`${path}: empty fields start on the page's side, typed text follows its own direction`, async ({ page }) => {
      await page.goto(path);
      await settle(page);
      for (const id of FIELDS) {
        const field = page.locator(`#${id}`);
        await field.scrollIntoViewIfNeeded();
        const read = () =>
          field.evaluate((el) => {
            const overlay = el.parentElement.querySelector('.fire-input-overlay-text, .fire-textarea-overlay-text');
            return {
              field: getComputedStyle(el).direction,
              overlay: getComputedStyle(overlay).direction,
            };
          });
        for (const [script, value] of [['empty', ''], ['urdu', 'اردو نام'], ['latin', 'Abdullah'], ['cleared', '']]) {
          await field.fill(id === 'email' && value ? `${value.replace(/\s/g, '')}@example.com` : value);
          const want = script === 'empty' || script === 'cleared' ? pageDir : typed(id, script);
          expect(await read(), `${path} #${id} (${script})`).toEqual({ field: want, overlay: want });
        }
      }
    });
  }
});
