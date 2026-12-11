export type SummarySource =
  | 'local-ai'
  | 'local-extractive'
  | 'cloud-nlp'
  | 'meta'
  | 'manual';

export type SummaryStatus = 'pending' | 'ready' | 'failed';

export interface TagClockEntry {
  addedAt: string;
  deletedAt?: string;
}

export interface BookmarkFieldClocks {
  title: string;
  summary: string;
  folderId: string;
}

export interface BookmarkRecord {
  id: string;
  url: string;
  canonicalUrl: string;
  urlHash: string;
  domain: string;
  title: string;
  summary: string;
  summarySource: SummarySource;
  summaryStatus: SummaryStatus;
  summaryLockedByUser: boolean;
  folderId: string | null;
  tags: string[];
  faviconKey: string | null;
  thumbnailKey: string | null;
  lang?: string;
  readingTimeSec?: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  hlc: string;
  fieldClocks: BookmarkFieldClocks;
  tagClock: Record<string, TagClockEntry>;
}

export interface FolderRecord {
  id: string;
  parentId: string | null;
  name: string;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
  hlc: string;
}

export interface BlobRecord {
  key: string;
  mimeType: string;
  data: Blob;
  byteSize: number;
  updatedAt: number;
  lastAccessedAt: number;
}

export interface FaviconRecord {
  origin: string;
  url: string;
  data?: Blob;
  fetchedAt: number;
}

export interface SyncOutboxRecord {
  seq?: number;
  entityType: 'bookmark' | 'folder';
  entityId: string;
  op: 'upsert' | 'delete';
  createdAt: number;
}

export interface SearchSnapshotRecord {
  id: string;
  serializedIndex: string;
  docCount: number;
  updatedAt: number;
}

export interface ExtractedPagePayload {
  url: string;
  canonicalHint?: string;
  title: string;
  articleText: string;
  metaDescription?: string;
  ogDescription?: string;
  twitterDescription?: string;
  firstParagraph?: string;
  faviconUrl?: string;
  lang?: string;
  readingTimeSec?: number;
}

export interface ExtensionSettings {
  cloudNlpEnabled: boolean;
  cloudNlpEndpoint: string;
  cloudNlpApiKey?: string;
  cloudSyncEnabled: boolean;
  captureThumbnails: boolean;
  thumbnailMaxStorageMb: number;
  telemetryEnabled: boolean;
  deviceId: string;
}
