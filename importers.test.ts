import { describe, expect, it } from 'vitest';
import {
  exportToCsv,
  exportToJson,
  exportToNetscapeHtml,
  parseCsvImport,
  parseJsonImport,
  parseNetscapeHtml,
} from '../src/core/importers/formats';
import type { BookmarkRecord } from '../src/core/types';

function makeBookmark(overrides: Partial<BookmarkRecord> = {}): BookmarkRecord {
  return {
    id: 'id-1',
    url: 'https://example.com/docs',
    canonicalUrl: 'https://example.com/docs',
    urlHash: 'abc',
    domain: 'example.com',
    title: 'Docs Guide',
    summary: 'Concise engineering reference.',
    summarySource: 'local-extractive',
    summaryStatus: 'ready',
    summaryLockedByUser: false,
    folderId: null,
    tags: ['docs', 'guide'],
    faviconKey: null,
    thumbnailKey: null,
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
    deletedAt: null,
    hlc: '1700000000000-0000-dev1',
    fieldClocks: {
      title: '1700000000000-0000-dev1',
      summary: '1700000000000-0000-dev1',
      folderId: '1700000000000-0000-dev1',
    },
    tagClock: { docs: { addedAt: '1700000000000-0000-dev1' } },
    ...overrides,
  };
}

describe('Importers and Exporters', () => {
  it('roundtrips JSON export/import and drops unsafe URLs', () => {
    const json = exportToJson([makeBookmark()], []);
    const parsed = parseJsonImport(json);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.url).toBe('https://example.com/docs');

    const unsafe = parseJsonImport(
      JSON.stringify([{ url: 'javascript:alert(1)', title: 'Bad' }]),
    );
    expect(unsafe).toHaveLength(0);
  });

  it('roundtrips Netscape HTML bookmarks with summaries and tags', () => {
    const html = exportToNetscapeHtml([makeBookmark()]);
    const parsed = parseNetscapeHtml(html);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.summary).toBe('Concise engineering reference.');
    expect(parsed[0]?.tags).toEqual(['docs', 'guide']);
  });

  it('escapes formula injection characters in CSV exports and parses back', () => {
    const csv = exportToCsv([makeBookmark({ title: '=HYPERLINK("http://evil")' })]);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil"")"`);

    const parsed = parseCsvImport(csv);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]?.url).toBe('https://example.com/docs');
  });
});
