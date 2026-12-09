import MiniSearch from 'minisearch';
import type { BookmarkRecord } from '../types';

export interface SearchDocument {
  id: string;
  title: string;
  summary: string;
  domain: string;
  tagsText: string;
  url: string;
}

const MINI_SEARCH_OPTIONS = {
  fields: ['title', 'tagsText', 'summary', 'domain', 'url'],
  storeFields: ['id'],
  searchOptions: {
    boost: { title: 3, tagsText: 2.5, summary: 2, domain: 1.5 },
    prefix: true,
    fuzzy: 0.15,
  },
};

function toDoc(b: BookmarkRecord): SearchDocument {
  return {
    id: b.id,
    title: b.title,
    summary: b.summary,
    domain: b.domain,
    tagsText: b.tags.join(' '),
    url: b.canonicalUrl,
  };
}

export class BookmarkSearchIndex {
  private index: MiniSearch<SearchDocument>;

  constructor(serializedJson?: string) {
    if (serializedJson) {
      this.index = MiniSearch.loadJSON<SearchDocument>(serializedJson, MINI_SEARCH_OPTIONS);
    } else {
      this.index = new MiniSearch<SearchDocument>(MINI_SEARCH_OPTIONS);
    }
  }

  rebuild(bookmarks: BookmarkRecord[]): void {
    this.index = new MiniSearch<SearchDocument>(MINI_SEARCH_OPTIONS);
    const active = bookmarks.filter((b) => b.deletedAt === null).map(toDoc);
    this.index.addAll(active);
  }

  upsert(bookmark: BookmarkRecord): void {
    if (bookmark.deletedAt !== null) {
      this.remove(bookmark.id);
      return;
    }
    const doc = toDoc(bookmark);
    if (this.index.has(bookmark.id)) {
      this.index.replace(doc);
    } else {
      this.index.add(doc);
    }
  }

  remove(id: string): void {
    if (this.index.has(id)) {
      this.index.discard(id);
    }
  }

  search(query: string, limit = 50): string[] {
    const trimmed = query.trim();
    if (!trimmed) return [];
    const results = this.index.search(trimmed, {
      prefix: true,
      fuzzy: 0.15,
      boost: { title: 3, tagsText: 2.5, summary: 2, domain: 1.5 },
    });
    return results.slice(0, limit).map((r) => String(r.id));
  }

  serialize(): string {
    return JSON.stringify(this.index);
  }

  get documentCount(): number {
    return this.index.documentCount;
  }
}
