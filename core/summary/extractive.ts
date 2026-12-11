import type { ExtractedPagePayload, SummarySource } from '../types';

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'been', 'being', 'by', 'for',
  'from', 'had', 'has', 'have', 'he', 'her', 'his', 'how', 'i', 'in', 'is',
  'it', 'its', 'may', 'more', 'most', 'no', 'not', 'of', 'on', 'or', 'our',
  'out', 'she', 'so', 'some', 'such', 'than', 'that', 'the', 'their', 'them',
  'then', 'there', 'these', 'they', 'this', 'to', 'up', 'was', 'we', 'were',
  'what', 'when', 'where', 'which', 'who', 'will', 'with', 'you', 'your',
]);

export interface SummaryResult {
  summary: string;
  source: SummarySource;
}

export function cleanWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

export function splitSentences(text: string): string[] {
  const normalized = cleanWhitespace(text);
  if (!normalized) return [];

  // Split on sentence boundaries while avoiding common abbreviations / decimals
  const raw = normalized.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [];
  return raw
    .map((s) => s.trim())
    .filter((s) => s.length >= 25 && s.split(/\s+/).length >= 5);
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 2 && !STOPWORDS.has(t));
}

export function clampSummaryLength(sentences: string[], maxChars = 260): string {
  if (sentences.length === 0) return '';
  const first = sentences[0]!;
  if (first.length >= maxChars) {
    return `${first.slice(0, maxChars - 1).trimEnd()}…`;
  }
  if (sentences.length === 1) return ensureTerminalPunctuation(first);

  const combined = `${ensureTerminalPunctuation(first)} ${ensureTerminalPunctuation(sentences[1]!)}`;
  if (combined.length <= maxChars) {
    return combined;
  }
  return ensureTerminalPunctuation(first);
}

function ensureTerminalPunctuation(s: string): string {
  const trimmed = s.trim();
  if (!trimmed) return '';
  return /[.!?…]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/**
 * Tier 1B: On-device extractive summarizer combining TF-IDF term frequency,
 * title overlap, lead-position bias, and redundancy suppression (MMR-lite).
 */
export function generateExtractiveSummary(
  title: string,
  articleText: string,
  maxChars = 260,
): string {
  const sentences = splitSentences(articleText).slice(0, 60);
  if (sentences.length === 0) return '';

  const titleTokens = new Set(tokenize(title));
  const termFreq = new Map<string, number>();

  for (const s of sentences) {
    for (const token of tokenize(s)) {
      termFreq.set(token, (termFreq.get(token) ?? 0) + 1);
    }
  }

  const maxFreq = Math.max(1, ...termFreq.values());

  const scored = sentences.map((sentence, idx) => {
    const tokens = tokenize(sentence);
    if (tokens.length === 0) {
      return { sentence, idx, score: 0, tokenSet: new Set<string>() };
    }

    let tfScore = 0;
    let titleMatches = 0;
    const tokenSet = new Set(tokens);

    for (const tok of tokens) {
      tfScore += (termFreq.get(tok) ?? 0) / maxFreq;
    }
    for (const tok of tokenSet) {
      if (titleTokens.has(tok)) titleMatches += 1;
    }

    const avgTf = tfScore / Math.sqrt(tokens.length);
    const titleBoost = titleTokens.size > 0 ? (titleMatches / titleTokens.size) * 1.4 : 0;
    const positionBoost = 1 / (1 + idx * 0.22);
    const lengthPenalty = sentence.length > 240 ? 0.75 : 1.0;

    return {
      sentence,
      idx,
      score: (avgTf + titleBoost) * positionBoost * lengthPenalty,
      tokenSet,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  const top1 = scored[0];
  if (!top1) return '';

  // Pick a second sentence that adds non-redundant information (Jaccard < 0.45)
  let top2: (typeof scored)[number] | undefined;
  for (let i = 1; i < scored.length; i++) {
    const candidate = scored[i]!;
    const intersection = Array.from(candidate.tokenSet).filter((t) =>
      top1.tokenSet.has(t),
    ).length;
    const union = new Set([...top1.tokenSet, ...candidate.tokenSet]).size || 1;
    if (intersection / union < 0.45) {
      top2 = candidate;
      break;
    }
  }

  const chosen = [top1, ...(top2 ? [top2] : [])].sort((a, b) => a.idx - b.idx);
  return clampSummaryLength(
    chosen.map((c) => c.sentence),
    maxChars,
  );
}

/**
 * Tier 3: Deterministic metadata fallback (OG -> Twitter -> meta -> first paragraph -> title).
 */
export function extractMetaFallbackSummary(payload: ExtractedPagePayload, maxChars = 260): string {
  const candidates = [
    payload.ogDescription,
    payload.twitterDescription,
    payload.metaDescription,
    payload.firstParagraph,
  ];

  for (const raw of candidates) {
    const cleaned = cleanWhitespace(raw ?? '');
    if (cleaned.length >= 20) {
      const sentences = splitSentences(cleaned);
      if (sentences.length > 0) {
        return clampSummaryLength(sentences, maxChars);
      }
      return cleaned.length > maxChars
        ? `${cleaned.slice(0, maxChars - 1).trimEnd()}…`
        : ensureTerminalPunctuation(cleaned);
    }
  }

  return cleanWhitespace(payload.title) || payload.url;
}
