import { isSafeWebUrl } from '../canonical/url';
import type { BookmarkRecord, FolderRecord } from '../types';

export interface ImportedBookmarkItem {
  url: string;
  title: string;
  summary?: string;
  tags?: string[];
  folderName?: string;
  createdAt?: number;
}

export interface JsonExportBundle {
  schemaVersion: 1;
  exportedAt: string;
  folders: FolderRecord[];
  bookmarks: BookmarkRecord[];
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function decodeHtml(text: string): string {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

export function exportToJson(
  bookmarks: BookmarkRecord[],
  folders: FolderRecord[],
): string {
  const bundle: JsonExportBundle = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    folders: folders.filter((f) => f.deletedAt === null),
    bookmarks: bookmarks.filter((b) => b.deletedAt === null),
  };
  return JSON.stringify(bundle, null, 2);
}

export function parseJsonImport(rawJson: string): ImportedBookmarkItem[] {
  const parsed = JSON.parse(rawJson) as Partial<JsonExportBundle> | ImportedBookmarkItem[];
  const list = Array.isArray(parsed) ? parsed : parsed.bookmarks ?? [];
  const items: ImportedBookmarkItem[] = [];

  for (const entry of list) {
    if (!entry || typeof entry.url !== 'string' || !isSafeWebUrl(entry.url)) continue;
    items.push({
      url: entry.url,
      title: typeof entry.title === 'string' ? entry.title : entry.url,
      summary: typeof entry.summary === 'string' ? entry.summary : undefined,
      tags: Array.isArray(entry.tags)
        ? entry.tags.filter((t): t is string => typeof t === 'string')
        : undefined,
      createdAt: typeof entry.createdAt === 'number' ? entry.createdAt : undefined,
    });
  }
  return items;
}

export function exportToNetscapeHtml(bookmarks: BookmarkRecord[]): string {
  const lines = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>BrieflyMark Bookmarks</TITLE>',
    '<H1>BrieflyMark Bookmarks</H1>',
    '<DL><p>',
  ];

  for (const b of bookmarks) {
    if (b.deletedAt !== null || !isSafeWebUrl(b.url)) continue;
    const addDate = Math.floor(b.createdAt / 1000);
    const tagsAttr = b.tags.length > 0 ? ` TAGS="${escapeHtml(b.tags.join(','))}"` : '';
    lines.push(
      `  <DT><A HREF="${escapeHtml(b.url)}" ADD_DATE="${addDate}"${tagsAttr}>${escapeHtml(b.title)}</A>`,
    );
    if (b.summary) {
      lines.push(`  <DD>${escapeHtml(b.summary)}`);
    }
  }

  lines.push('</DL><p>');
  return lines.join('\n');
}

export function parseNetscapeHtml(html: string): ImportedBookmarkItem[] {
  const items: ImportedBookmarkItem[] = [];
  const lines = html.split(/\r?\n/);
  const anchorRegex = /<A\s+([^>]*?)>([\s\S]*?)<\/A>/i;
  const hrefRegex = /HREF="([^"]+)"/i;
  const tagsRegex = /TAGS="([^"]*)"/i;
  const addDateRegex = /ADD_DATE="(\d+)"/i;
  const ddRegex = /<DD>([\s\S]*)/i;
  const folderRegex = /<H3[^>]*>([\s\S]*?)<\/H3>/i;

  let currentFolder: string | undefined;

  for (const line of lines) {
    const folderMatch = line.match(folderRegex);
    if (folderMatch) {
      currentFolder = decodeHtml(folderMatch[1]!.trim());
      continue;
    }

    if (/<\/DL>/i.test(line)) {
      currentFolder = undefined;
      continue;
    }

    const anchorMatch = line.match(anchorRegex);
    if (anchorMatch) {
      const attrs = anchorMatch[1]!;
      const title = decodeHtml(anchorMatch[2]!.trim());
      const hrefMatch = attrs.match(hrefRegex);
      if (!hrefMatch) continue;
      const url = decodeHtml(hrefMatch[1]!);
      if (!isSafeWebUrl(url)) continue;

      const tagsMatch = attrs.match(tagsRegex);
      const dateMatch = attrs.match(addDateRegex);

      items.push({
        url,
        title: title || url,
        tags: tagsMatch
          ? tagsMatch[1]!
              .split(',')
              .map((t) => decodeHtml(t.trim()))
              .filter(Boolean)
          : undefined,
        folderName: currentFolder,
        createdAt: dateMatch ? Number(dateMatch[1]) * 1000 : undefined,
      });
      continue;
    }

    const ddMatch = line.match(ddRegex);
    if (ddMatch && items.length > 0) {
      const last = items[items.length - 1]!;
      if (!last.summary) {
        last.summary = decodeHtml(ddMatch[1]!.trim());
      }
    }
  }

  return items;
}

/**
 * Neutralize spreadsheet formula injection (=, +, -, @, tab, CR) on CSV export.
 */
function sanitizeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function exportToCsv(bookmarks: BookmarkRecord[]): string {
  const header = ['url', 'title', 'summary', 'tags', 'domain', 'createdAt', 'updatedAt'];
  const rows = [header.join(',')];

  for (const b of bookmarks) {
    if (b.deletedAt !== null) continue;
    rows.push(
      [
        sanitizeCsvCell(b.url),
        sanitizeCsvCell(b.title),
        sanitizeCsvCell(b.summary),
        sanitizeCsvCell(b.tags.join(';')),
        sanitizeCsvCell(b.domain),
        sanitizeCsvCell(new Date(b.createdAt).toISOString()),
        sanitizeCsvCell(new Date(b.updatedAt).toISOString()),
      ].join(','),
    );
  }
  return rows.join('\n');
}

export function parseCsvImport(csvText: string): ImportedBookmarkItem[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i]!;
    if (inQuotes) {
      if (ch === '"' && csvText[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && csvText[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  if (rows.length < 2) return [];
  const headers = rows[0]!.map((h) => h.trim().toLowerCase());
  const urlIdx = headers.indexOf('url');
  if (urlIdx === -1) return [];

  const titleIdx = headers.indexOf('title');
  const summaryIdx = headers.indexOf('summary');
  const tagsIdx = headers.indexOf('tags');

  const items: ImportedBookmarkItem[] = [];
  for (let r = 1; r < rows.length; r++) {
    const cols = rows[r]!;
    const url = (cols[urlIdx] ?? '').trim();
    if (!isSafeWebUrl(url)) continue;

    items.push({
      url,
      title: (titleIdx >= 0 ? cols[titleIdx] : '')?.trim() || url,
      summary: (summaryIdx >= 0 ? cols[summaryIdx] : '')?.trim() || undefined,
      tags:
        tagsIdx >= 0 && cols[tagsIdx]
          ? cols[tagsIdx]!
              .split(/[;,]/)
              .map((t) => t.trim())
              .filter(Boolean)
          : undefined,
    });
  }
  return items;
}
