import { describe, expect, it } from 'vitest';
import {
  canonicalizeUrl,
  hashCanonicalUrl,
  isSafeWebUrl,
  sanitizeNavigationUrl,
} from '../src/core/canonical/url';

describe('URL canonicalization & safety', () => {
  it('strips tracking parameters and normalizes trailing slash and default port', () => {
    const a = canonicalizeUrl(
      'HTTPS://Example.com:443/articles/guide/?utm_source=x&fbclid=123&page=2#',
    );
    const b = canonicalizeUrl('https://example.com/articles/guide?page=2');

    expect(a.canonicalUrl).toBe('https://example.com/articles/guide?page=2');
    expect(a.canonicalUrl).toBe(b.canonicalUrl);
    expect(a.domain).toBe('example.com');
  });

  it('produces identical SHA-256 hashes for equivalent canonical URLs', async () => {
    const h1 = await hashCanonicalUrl(
      canonicalizeUrl('https://www.docs.dev/api/?utm_medium=social').canonicalUrl,
    );
    const h2 = await hashCanonicalUrl(
      canonicalizeUrl('https://www.docs.dev/api').canonicalUrl,
    );
    expect(h1).toBe(h2);
    expect(h1).toHaveLength(64);
  });

  it('rejects javascript: and data: URLs', () => {
    expect(isSafeWebUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeWebUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(sanitizeNavigationUrl('javascript:void(0)')).toBeNull();
    expect(sanitizeNavigationUrl('https://example.org/ok')).toBe('https://example.org/ok');
  });
});
