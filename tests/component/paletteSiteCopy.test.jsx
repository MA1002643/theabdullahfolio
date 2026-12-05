import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

// The sitewide palette's fetched copy (issue #41; PR #221 burn-in,
// 2026-11-24). A failed PaletteSite chunk fetch resolves null, and the old
// hook never tried again while `wanted` stayed true: the visit permanently
// lost every sitewide command (the fit-check row sat absent through a full
// 60 s palette open in CI). The deferred-dialogs lesson, in copy form: ready
// means the fetch SUCCEEDED, and a failure is retried on the next open.

vi.mock('@/lib/whenIdle', () => ({ whenIdle: () => () => {} }));

const { usePaletteSiteCopy } = await import('@/components/commandPalette/usePaletteSiteCopy');

const MESSAGES = { actions: { section: 'Site' } };

describe('usePaletteSiteCopy', () => {
  it('retries a failed copy fetch on the next open instead of never', async () => {
    const load = vi
      .fn()
      .mockResolvedValueOnce(null) // the open that met a failed chunk
      .mockResolvedValue(MESSAGES); // any later attempt succeeds
    const { result, rerender } = renderHook(({ open }) => usePaletteSiteCopy('en', open, load), {
      initialProps: { open: true },
    });
    await act(async () => {});
    expect(result.current).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);

    rerender({ open: false }); // the palette closes…
    rerender({ open: true }); // …and a later open must try again
    await act(async () => {});
    expect(load.mock.calls.length).toBeGreaterThan(1);
    expect(result.current).not.toBeNull();
    expect(result.current('actions.section')).toBe('Site');
  });

  it('never re-fetches copy it already holds', async () => {
    const load = vi.fn().mockResolvedValue(MESSAGES);
    const { result, rerender } = renderHook(({ open }) => usePaletteSiteCopy('en', open, load), {
      initialProps: { open: true },
    });
    await act(async () => {});
    expect(result.current).not.toBeNull();

    rerender({ open: false });
    rerender({ open: true });
    await act(async () => {});
    expect(load).toHaveBeenCalledTimes(1);
  });
});
