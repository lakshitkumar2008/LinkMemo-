const TRACKING_PARAMS = new Set([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'msclkid',
  'mc_cid',
  'mc_eid',
  'yclid',
  'igshid',
  '_hsenc',
  '_hsmi',
  'vero_id',
  'ref_src',
]);

const TRACKING_PREFIXES = ['utm_', 'oly_', 'pk_', 'mtm_'];

const SAFE_PROTOCOLS = new Set(['http:', 'https:']);

export function isSafeWebUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return SAFE_PROTOCOLS.has(parsed.protocol);
  } catch {
    return false;
  }
}

export function sanitizeNavigationUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    return SAFE_PROTOCOLS.has(parsed.protocol) ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function canonicalizeUrl(rawUrl: string): {
  canonicalUrl: string;
  domain: string;
  origin: string;
} {
  const parsed = new URL(rawUrl.trim());
  if (!SAFE_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
  }

  parsed.protocol = parsed.protocol.toLowerCase();
  parsed.hostname = parsed.hostname.toLowerCase();

  if (
    (parsed.protocol === 'http:' && parsed.port === '80') ||
    (parsed.protocol === 'https:' && parsed.port === '443')
  ) {
    parsed.port = '';
  }

  // Strip tracking query parameters while preserving semantic ones in sorted order
  const kept: Array<[string, string]> = [];
  parsed.searchParams.forEach((value, key) => {
    const lowerKey = key.toLowerCase();
    const isTracking =
      TRACKING_PARAMS.has(lowerKey) ||
      TRACKING_PREFIXES.some((prefix) => lowerKey.startsWith(prefix));
    if (!isTracking) {
      kept.push([key, value]);
    }
  });

  kept.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  parsed.search = '';
  for (const [k, v] of kept) {
    parsed.searchParams.append(k, v);
  }

  // Normalize empty hash & trailing slash (except root path '/')
  if (!parsed.hash || parsed.hash === '#') {
    parsed.hash = '';
  }
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/')) {
    parsed.pathname = parsed.pathname.slice(0, -1);
  }

  return {
    canonicalUrl: parsed.toString().replace(/#$/, ''),
    domain: parsed.hostname.replace(/^www\./, ''),
    origin: parsed.origin,
  };
}

export async function hashCanonicalUrl(canonicalUrl: string): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalUrl);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
