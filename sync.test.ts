import { describe, expect, it } from 'vitest';
import { decryptPayload, deriveMasterKey, encryptPayload } from '../src/core/sync/crypto';
import { HLCGenerator, mergeBookmarkRecords } from '../src/core/sync/hlc';
import type { BookmarkRecord } from '../src/core/types';

function sampleRecord(overrides: Partial<BookmarkRecord> = {}): BookmarkRecord {
  const baseClock = '0001700000000-0000-devA';
  return {
    id: 'bm-1',
    url: 'https://example.com',
    canonicalUrl: 'https://example.com/',
    urlHash: 'hash1',
    domain: 'example.com',
    title: 'Example',
    summary: 'Auto summary',
    summarySource: 'local-extractive',
    summaryStatus: 'ready',
    summaryLockedByUser: false,
    folderId: null,
    tags: ['alpha'],
    faviconKey: null,
    thumbnailKey: null,
    createdAt: 1000,
    updatedAt: 1000,
    deletedAt: null,
    hlc: baseClock,
    fieldClocks: { title: baseClock, summary: baseClock, folderId: baseClock },
    tagClock: { alpha: { addedAt: baseClock } },
    ...overrides,
  };
}

describe('Sync HLC merge & E2EE WebCrypto', () => {
  it('merges concurrent tag additions without dropping either device tags', () => {
    const hlcA = new HLCGenerator('devA');
    const hlcB = new HLCGenerator('devB');
    const tA = hlcA.now(2000);
    const tB = hlcB.now(2005);

    const local = sampleRecord({
      tags: ['alpha', 'local-tag'],
      hlc: tA,
      tagClock: {
        alpha: { addedAt: '0001700000000-0000-devA' },
        'local-tag': { addedAt: tA },
      },
    });

    const remote = sampleRecord({
      tags: ['alpha', 'remote-tag'],
      hlc: tB,
      tagClock: {
        alpha: { addedAt: '0001700000000-0000-devA' },
        'remote-tag': { addedAt: tB },
      },
    });

    const merged = mergeBookmarkRecords(local, remote);
    expect(merged.tags).toEqual(['alpha', 'local-tag', 'remote-tag']);
  });

  it('preserves manual summary over newer automated summary during merge', () => {
    const local = sampleRecord({
      summary: 'User hand-written note.',
      summarySource: 'manual',
      summaryLockedByUser: true,
      fieldClocks: {
        title: '0001700000000-0000-devA',
        summary: '0001700000100-0000-devA',
        folderId: '0001700000000-0000-devA',
      },
    });

    const remote = sampleRecord({
      summary: 'Newer automatic scrape',
      summarySource: 'cloud-nlp',
      summaryLockedByUser: false,
      hlc: '0001700000999-0000-devB',
      fieldClocks: {
        title: '0001700000000-0000-devA',
        summary: '0001700000999-0000-devB',
        folderId: '0001700000000-0000-devA',
      },
    });

    const merged = mergeBookmarkRecords(local, remote);
    expect(merged.summary).toBe('User hand-written note.');
    expect(merged.summaryLockedByUser).toBe(true);
  });

  it('encrypts and decrypts payloads with AES-256-GCM and rejects tampered AAD', async () => {
    const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveMasterKey('correct horse battery staple', salt, 10_000);
    const envelope = await encryptPayload(key, { hello: 'world' }, 'bm-1:1000');

    const decoded = await decryptPayload<{ hello: string }>(key, envelope);
    expect(decoded).toEqual({ hello: 'world' });

    await expect(
      decryptPayload(key, { ...envelope, aad: 'bm-1:tampered' }),
    ).rejects.toThrow();
  });
});
