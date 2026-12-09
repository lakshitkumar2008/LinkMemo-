import { describe, expect, it } from 'vitest';
import { getDefaultSettings } from '../src/core/settings';
import {
  extractMetaFallbackSummary,
  generateExtractiveSummary,
} from '../src/core/summary/extractive';
import { CloudNlpGuard, summarizeExtractedPage } from '../src/core/summary/pipeline';
import type { ExtractedPagePayload } from '../src/core/types';

describe('Auto-summary pipeline', () => {
  it('generates a concise 1–2 sentence extractive summary within character limits', () => {
    const article = `
      Browser extensions built with Manifest V3 isolate background logic into service workers.
      IndexedDB provides asynchronous, high-capacity storage suitable for tens of thousands of bookmarks.
      Separating metadata from binary thumbnail blobs keeps search and list rendering responsive.
      Users can still edit any generated description inline at any time without losing manual changes.
    `;
    const summary = generateExtractiveSummary(
      'Manifest V3 Bookmark Architecture',
      article,
      260,
    );

    expect(summary.length).toBeGreaterThan(30);
    expect(summary.length).toBeLessThanOrEqual(260);
    expect(summary).toMatch(/[.!?…]$/);
  });

  it('falls back to OG/meta description when article text is sparse', async () => {
    const payload: ExtractedPagePayload = {
      url: 'https://app.example.com/dashboard',
      title: 'Dashboard',
      articleText: 'Loading...',
      ogDescription: 'Real-time telemetry dashboard for distributed worker clusters.',
    };

    const result = await summarizeExtractedPage(payload, getDefaultSettings());
    expect(result.source).toBe('meta');
    expect(result.summary).toBe('Real-time telemetry dashboard for distributed worker clusters.');
  });

  it('extractMetaFallbackSummary prioritizes ogDescription over metaDescription', () => {
    const summary = extractMetaFallbackSummary({
      url: 'https://example.org',
      title: 'Example',
      articleText: '',
      ogDescription: 'OpenGraph description is preferred for link previews.',
      metaDescription: 'Generic meta description.',
    });
    expect(summary).toContain('OpenGraph description');
  });

  it('opens circuit breaker after 3 consecutive cloud failures', () => {
    const guard = new CloudNlpGuard(10, 15, 60_000);
    const now = 1_000_000;
    expect(guard.canAttempt(now)).toBe(true);
    guard.recordFailure(now);
    guard.recordFailure(now + 10);
    guard.recordFailure(now + 20);
    expect(guard.canAttempt(now + 100)).toBe(false);
    expect(guard.canAttempt(now + 61_000)).toBe(true);
  });
});
