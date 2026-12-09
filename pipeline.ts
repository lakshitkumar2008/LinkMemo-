import type { ExtensionSettings, ExtractedPagePayload } from '../types';
import {
  cleanWhitespace,
  extractMetaFallbackSummary,
  generateExtractiveSummary,
  type SummaryResult,
} from './extractive';

interface ChromeSummarizerInstance {
  summarize(text: string): Promise<string>;
  destroy?: () => void;
}

interface ChromeSummarizerFactory {
  availability?: () => Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  create(options?: {
    type?: 'tldr' | 'key-points' | 'teaser' | 'headline';
    format?: 'plain-text' | 'markdown';
    length?: 'short' | 'medium' | 'long';
  }): Promise<ChromeSummarizerInstance>;
}

/**
 * Simple circuit breaker + token bucket for optional Cloud NLP calls.
 */
export class CloudNlpGuard {
  private failures = 0;
  private openUntil = 0;
  private tokens = 10;
  private lastRefill = Date.now();

  constructor(
    private readonly maxTokens = 10,
    private readonly refillPerMin = 15,
    private readonly cooldownMs = 5 * 60_000,
  ) {}

  canAttempt(now = Date.now()): boolean {
    if (now < this.openUntil) return false;
    const elapsedMin = (now - this.lastRefill) / 60_000;
    if (elapsedMin > 0) {
      this.tokens = Math.min(this.maxTokens, this.tokens + elapsedMin * this.refillPerMin);
      this.lastRefill = now;
    }
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openUntil = 0;
  }

  recordFailure(now = Date.now()): void {
    this.failures += 1;
    if (this.failures >= 3) {
      this.openUntil = now + this.cooldownMs;
    }
  }
}

const cloudGuard = new CloudNlpGuard();

async function tryChromeBuiltInSummarizer(articleText: string): Promise<string | null> {
  const globalAny = globalThis as unknown as { Summarizer?: ChromeSummarizerFactory };
  const factory = globalAny.Summarizer;
  if (!factory) return null;

  try {
    if (factory.availability) {
      const status = await factory.availability();
      if (status !== 'available') return null;
    }
    const instance = await factory.create({
      type: 'tldr',
      format: 'plain-text',
      length: 'short',
    });
    try {
      const raw = await instance.summarize(articleText.slice(0, 8000));
      const clean = cleanWhitespace(raw);
      return clean.length >= 20 ? clean.slice(0, 260) : null;
    } finally {
      instance.destroy?.();
    }
  } catch {
    return null;
  }
}

function redactPiiBeforeCloud(text: string): string {
  return text
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]')
    .replace(/(token|code|auth|session|key)=[^&\s]+/gi, '$1=[redacted]')
    .slice(0, 6000);
}

async function tryCloudNlp(
  payload: ExtractedPagePayload,
  settings: ExtensionSettings,
): Promise<string | null> {
  if (!settings.cloudNlpEnabled || !settings.cloudNlpEndpoint) return null;
  if (!cloudGuard.canAttempt()) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    const res = await fetch(settings.cloudNlpEndpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(settings.cloudNlpApiKey
          ? { Authorization: `Bearer ${settings.cloudNlpApiKey}` }
          : {}),
      },
      body: JSON.stringify({
        title: payload.title.slice(0, 200),
        lang: payload.lang,
        text: redactPiiBeforeCloud(payload.articleText),
        constraints: { maxSentences: 2, maxChars: 260 },
      }),
    });

    if (!res.ok) {
      cloudGuard.recordFailure();
      return null;
    }

    const data = (await res.json()) as { summary?: string };
    const summary = cleanWhitespace(data.summary ?? '');
    if (summary.length < 20) {
      cloudGuard.recordFailure();
      return null;
    }

    cloudGuard.recordSuccess();
    return summary.slice(0, 260);
  } catch {
    cloudGuard.recordFailure();
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Multi-tier summarization orchestrator with graceful degradation:
 * 1) Chrome Built-in Summarizer (on-device AI)
 * 2) Optional Cloud NLP (explicit opt-in only)
 * 3) On-device TextRank/TF-IDF Extractive Summarizer
 * 4) Metadata fallback (og:description / meta description / first paragraph / title)
 */
export async function summarizeExtractedPage(
  payload: ExtractedPagePayload,
  settings: ExtensionSettings,
): Promise<SummaryResult> {
  const cleanArticle = cleanWhitespace(payload.articleText);

  if (cleanArticle.length >= 300) {
    const builtIn = await tryChromeBuiltInSummarizer(cleanArticle);
    if (builtIn) {
      return { summary: builtIn, source: 'local-ai' };
    }

    if (settings.cloudNlpEnabled) {
      const cloud = await tryCloudNlp(payload, settings);
      if (cloud) {
        return { summary: cloud, source: 'cloud-nlp' };
      }
    }

    const extractive = generateExtractiveSummary(payload.title, cleanArticle);
    if (extractive.length >= 25) {
      return { summary: extractive, source: 'local-extractive' };
    }
  }

  return {
    summary: extractMetaFallbackSummary(payload),
    source: 'meta',
  };
}
