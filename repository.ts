import { canonicalizeUrl, hashCanonicalUrl } from '../canonical/url';
import { HLCGenerator } from '../sync/hlc';
import type {
  BookmarkRecord,
  FolderRecord,
  SummarySource,
  SummaryStatus,
  TagClockEntry,
} from '../types';
import { BrieflyMarkDB, db as defaultDb } from './schema';

export interface UpsertBookmarkInput {
  url: string;
  title: string;
  summary?: string;
  summarySource?: SummarySource;
  summaryStatus?: SummaryStatus;
  folderId?: string | null;
  tags?: string[];
  faviconKey?: string | null;
  lang?: string;
  readingTimeSec?: number;
}

export interface UpsertBookmarkResult {
  bookmark: BookmarkRecord;
  isDuplicate: boolean;
}

function generateId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizeTags(tags: string[]): string[] {
  const seen = new Set<string>();
  for (const raw of tags) {
    const clean = raw.trim().toLowerCase().replace(/\s+/g, '-');
    if (clean.length > 0 && clean.length <= 48) {
      seen.add(clean);
    }
  }
  return Array.from(seen).sort();
}

export class BookmarkRepository {
  private readonly hlc: HLCGenerator;

  constructor(
    private readonly db: BrieflyMarkDB = defaultDb,
    deviceId = 'local-device',
  ) {
    this.hlc = new HLCGenerator(deviceId);
  }

  async findByUrl(rawUrl: string): Promise<BookmarkRecord | undefined> {
    const { canonicalUrl } = canonicalizeUrl(rawUrl);
    const urlHash = await hashCanonicalUrl(canonicalUrl);
    const existing = await this.db.bookmarks.where('urlHash').equals(urlHash).first();
    return existing && existing.deletedAt === null ? existing : undefined;
  }

  async upsertBookmark(input: UpsertBookmarkInput): Promise<UpsertBookmarkResult> {
    const { canonicalUrl, domain } = canonicalizeUrl(input.url);
    const urlHash = await hashCanonicalUrl(canonicalUrl);
    const now = Date.now();
    const clock = this.hlc.now(now);
    const cleanTags = normalizeTags(input.tags ?? []);

    return this.db.transaction(
      'rw',
      this.db.bookmarks,
      this.db.syncOutbox,
      async () => {
        const existing = await this.db.bookmarks.where('urlHash').equals(urlHash).first();

        if (existing && existing.deletedAt === null) {
          const mergedTags = normalizeTags([...existing.tags, ...cleanTags]);
          const tagClock: Record<string, TagClockEntry> = { ...existing.tagClock };
          for (const tag of cleanTags) {
            tagClock[tag] = { addedAt: clock };
          }

          const updated: BookmarkRecord = {
            ...existing,
            title: input.title.trim() || existing.title,
            folderId: input.folderId !== undefined ? input.folderId : existing.folderId,
            tags: mergedTags,
            tagClock,
            faviconKey: input.faviconKey ?? existing.faviconKey,
            updatedAt: now,
            hlc: clock,
            fieldClocks: {
              ...existing.fieldClocks,
              title: input.title.trim() ? clock : existing.fieldClocks.title,
              folderId:
                input.folderId !== undefined ? clock : existing.fieldClocks.folderId,
            },
          };

          await this.db.bookmarks.put(updated);
          await this.enqueueSync('bookmark', updated.id, 'upsert', now);
          return { bookmark: updated, isDuplicate: true };
        }

        const id = existing?.id ?? generateId();
        const tagClock: Record<string, TagClockEntry> = {};
        for (const tag of cleanTags) {
          tagClock[tag] = { addedAt: clock };
        }

        const record: BookmarkRecord = {
          id,
          url: input.url.trim(),
          canonicalUrl,
          urlHash,
          domain,
          title: input.title.trim() || domain,
          summary: (input.summary ?? '').trim(),
          summarySource: input.summarySource ?? 'meta',
          summaryStatus: input.summaryStatus ?? (input.summary ? 'ready' : 'pending'),
          summaryLockedByUser: input.summarySource === 'manual',
          folderId: input.folderId ?? null,
          tags: cleanTags,
          faviconKey: input.faviconKey ?? null,
          thumbnailKey: existing?.thumbnailKey ?? null,
          lang: input.lang,
          readingTimeSec: input.readingTimeSec,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
          deletedAt: null,
          hlc: clock,
          fieldClocks: {
            title: clock,
            summary: clock,
            folderId: clock,
          },
          tagClock,
        };

        await this.db.bookmarks.put(record);
        await this.enqueueSync('bookmark', record.id, 'upsert', now);
        return { bookmark: record, isDuplicate: false };
      },
    );
  }

  async updateSummary(
    id: string,
    summary: string,
    source: SummarySource,
    status: SummaryStatus = 'ready',
  ): Promise<BookmarkRecord | null> {
    const now = Date.now();
    const clock = this.hlc.now(now);

    return this.db.transaction(
      'rw',
      this.db.bookmarks,
      this.db.syncOutbox,
      async () => {
        const record = await this.db.bookmarks.get(id);
        if (!record || record.deletedAt !== null) return null;

        // Protect user-edited summaries from background auto-summary overwrites
        if (record.summaryLockedByUser && source !== 'manual') {
          return record;
        }

        const updated: BookmarkRecord = {
          ...record,
          summary: summary.trim(),
          summarySource: source,
          summaryStatus: status,
          summaryLockedByUser: source === 'manual' ? true : record.summaryLockedByUser,
          updatedAt: now,
          hlc: clock,
          fieldClocks: {
            ...record.fieldClocks,
            summary: clock,
          },
        };

        await this.db.bookmarks.put(updated);
        await this.enqueueSync('bookmark', updated.id, 'upsert', now);
        return updated;
      },
    );
  }

  async updateMetadata(
    id: string,
    patch: { title?: string; folderId?: string | null; tags?: string[] },
  ): Promise<BookmarkRecord | null> {
    const now = Date.now();
    const clock = this.hlc.now(now);

    return this.db.transaction(
      'rw',
      this.db.bookmarks,
      this.db.syncOutbox,
      async () => {
        const record = await this.db.bookmarks.get(id);
        if (!record || record.deletedAt !== null) return null;

        let nextTags = record.tags;
        const nextTagClock: Record<string, TagClockEntry> = { ...record.tagClock };

        if (patch.tags !== undefined) {
          nextTags = normalizeTags(patch.tags);
          const nextSet = new Set(nextTags);
          for (const oldTag of record.tags) {
            if (!nextSet.has(oldTag)) {
              const prev = nextTagClock[oldTag] ?? { addedAt: clock };
              nextTagClock[oldTag] = { ...prev, deletedAt: clock };
            }
          }
          for (const tag of nextTags) {
            nextTagClock[tag] = { addedAt: clock };
          }
        }

        const updated: BookmarkRecord = {
          ...record,
          title: patch.title !== undefined ? patch.title.trim() || record.title : record.title,
          folderId: patch.folderId !== undefined ? patch.folderId : record.folderId,
          tags: nextTags,
          tagClock: nextTagClock,
          updatedAt: now,
          hlc: clock,
          fieldClocks: {
            ...record.fieldClocks,
            title: patch.title !== undefined ? clock : record.fieldClocks.title,
            folderId: patch.folderId !== undefined ? clock : record.fieldClocks.folderId,
          },
        };

        await this.db.bookmarks.put(updated);
        await this.enqueueSync('bookmark', updated.id, 'upsert', now);
        return updated;
      },
    );
  }

  async softDeleteBookmark(id: string): Promise<void> {
    const now = Date.now();
    const clock = this.hlc.now(now);

    await this.db.transaction('rw', this.db.bookmarks, this.db.syncOutbox, async () => {
      const record = await this.db.bookmarks.get(id);
      if (!record || record.deletedAt !== null) return;

      await this.db.bookmarks.put({
        ...record,
        deletedAt: now,
        updatedAt: now,
        hlc: clock,
      });
      await this.enqueueSync('bookmark', id, 'delete', now);
    });
  }

  async listActiveBookmarks(limit = 5000): Promise<BookmarkRecord[]> {
    const all = await this.db.bookmarks.orderBy('createdAt').reverse().toArray();
    return all.filter((b) => b.deletedAt === null).slice(0, limit);
  }

  async getTagCloud(): Promise<Array<{ tag: string; count: number }>> {
    const counts = new Map<string, number>();
    await this.db.bookmarks.each((b) => {
      if (b.deletedAt !== null) return;
      for (const tag of b.tags) {
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    });
    return Array.from(counts.entries())
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
  }

  async createFolder(name: string, parentId: string | null = null): Promise<FolderRecord> {
    const now = Date.now();
    const clock = this.hlc.now(now);
    const folder: FolderRecord = {
      id: generateId(),
      parentId,
      name: name.trim() || 'Untitled Folder',
      sortOrder: now,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      hlc: clock,
    };
    await this.db.folders.put(folder);
    await this.enqueueSync('folder', folder.id, 'upsert', now);
    return folder;
  }

  async listFolders(): Promise<FolderRecord[]> {
    const all = await this.db.folders.orderBy('sortOrder').toArray();
    return all.filter((f) => f.deletedAt === null);
  }

  async storeThumbnail(bookmarkId: string, blob: Blob, maxStorageBytes: number): Promise<string> {
    const now = Date.now();
    const key = `thumb:${bookmarkId}`;

    await this.db.transaction('rw', this.db.blobs, this.db.bookmarks, async () => {
      await this.db.blobs.put({
        key,
        mimeType: blob.type || 'image/webp',
        data: blob,
        byteSize: blob.size,
        updatedAt: now,
        lastAccessedAt: now,
      });

      const bookmark = await this.db.bookmarks.get(bookmarkId);
      if (bookmark) {
        await this.db.bookmarks.update(bookmarkId, { thumbnailKey: key });
      }
    });

    await this.evictThumbnailsIfNeeded(maxStorageBytes);
    return key;
  }

  async evictThumbnailsIfNeeded(maxStorageBytes: number): Promise<number> {
    const allBlobs = await this.db.blobs.orderBy('lastAccessedAt').toArray();
    let totalBytes = allBlobs.reduce((sum, b) => sum + b.byteSize, 0);
    let evicted = 0;

    for (const blob of allBlobs) {
      if (totalBytes <= maxStorageBytes) break;
      await this.db.blobs.delete(blob.key);
      totalBytes -= blob.byteSize;
      evicted += 1;
    }
    return evicted;
  }

  private async enqueueSync(
    entityType: 'bookmark' | 'folder',
    entityId: string,
    op: 'upsert' | 'delete',
    createdAt: number,
  ): Promise<void> {
    await this.db.syncOutbox.add({ entityType, entityId, op, createdAt });
  }
}
