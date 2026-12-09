import { Readability } from '@mozilla/readability';
import type { ExtractedPagePayload } from '../core/types';

function readMeta(selectors: string[]): string | undefined {
  for (const selector of selectors) {
    const el = document.querySelector(selector);
    const content = el?.getAttribute('content')?.trim();
    if (content) return content;
  }
  return undefined;
}

function extractPagePayload(): ExtractedPagePayload {
  const docClone = document.cloneNode(true) as Document;
  let articleText = '';

  try {
    const parsed = new Readability(docClone).parse();
    articleText = parsed?.textContent?.trim() ?? '';
  } catch {
    articleText = '';
  }

  if (!articleText) {
    articleText = document.body?.innerText?.slice(0, 12_000) ?? '';
  }

  const firstParagraph =
    Array.from(document.querySelectorAll('article p, main p, p'))
      .map((p) => p.textContent?.trim() ?? '')
      .find((text) => text.length >= 40) ?? undefined;

  const iconLink = document.querySelector(
    'link[rel~="icon"], link[rel="shortcut icon"]',
  ) as HTMLLinkElement | null;

  const canonicalLink = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;

  const wordCount = articleText.split(/\s+/).filter(Boolean).length;
  const readingTimeSec = wordCount > 0 ? Math.max(15, Math.round((wordCount / 220) * 60)) : undefined;

  return {
    url: window.location.href,
    canonicalHint: canonicalLink?.href || undefined,
    title: document.title || window.location.hostname,
    articleText: articleText.slice(0, 16_000),
    ogDescription: readMeta(['meta[property="og:description"]']),
    twitterDescription: readMeta(['meta[name="twitter:description"]']),
    metaDescription: readMeta(['meta[name="description"]']),
    firstParagraph,
    faviconUrl: iconLink?.href || undefined,
    lang: document.documentElement.lang || undefined,
    readingTimeSec,
  };
}

export default defineUnlistedScript(() => {
  (
    globalThis as unknown as {
      __brieflyMarkExtract?: () => ExtractedPagePayload;
    }
  ).__brieflyMarkExtract = extractPagePayload;
});
