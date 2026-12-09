import Dexie, { type Table } from 'dexie';
import type {
  BlobRecord,
  BookmarkRecord,
  FaviconRecord,
  FolderRecord,
  SearchSnapshotRecord,
  SyncOutboxRecord,
} from '../types';

export class BrieflyMarkDB extends Dexie {
  bookmarks!: Table<BookmarkRecord, string>;
  folders!: Table<FolderRecord, string>;
  blobs!: Table<BlobRecord, string>;
  favicons!: Table<FaviconRecord, string>;
  syncOutbox!: Table<SyncOutboxRecord, number>;
  searchSnapshots!: Table<SearchSnapshotRecord, string>;

  constructor(name = 'brieflymark_db') {
    super(name);

    this.version(1).stores({
      bookmarks:
        'id, &urlHash, domain, folderId, *tags, createdAt, updatedAt, deletedAt, summaryStatus',
      folders: 'id, parentId, sortOrder, updatedAt, deletedAt',
      blobs: 'key, lastAccessedAt, byteSize',
      favicons: 'origin, fetchedAt',
      syncOutbox: '++seq, entityType, entityId, createdAt',
      searchSnapshots: 'id, updatedAt',
    });
  }
}

export const db = new BrieflyMarkDB();
