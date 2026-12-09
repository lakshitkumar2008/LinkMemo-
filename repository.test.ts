import { beforeEach, describe, expect, it } from 'vitest';
import { BookmarkRepository } from '../src/core/db/repository';
import { BrieflyMarkDB } from '../src/core/db/schema';

describe('BookmarkRepository', () => {
  let testDb: BrieflyMarkDB;
  let repo: BookmarkRepository;

  beforeEach(async () => {
    testDb = new BrieflyMarkDB(`test_db_${Math.random().toString(36).slice(2)}`);
    repo = new BookmarkRepository(testDb, 'device-test');
  });

  it('deduplicates canonical URLs and merges tags', async () => {
    const first = await repo.upsertBookmark({
      url: 'https://example.com/post?utm_source=news',
      title: 'Initial Title',
      tags: ['dev', 'ai'],
    });
    expect(first.isDuplicate).toBe(false);

    const second = await repo.upsertBookmark({
      url: 'https://example.com/post/',
      title: 'Updated Title',
      tags: ['typescript'],
    });
    expect(second.isDuplicate).toBe(true);
    expect(second.bookmark.id).toBe(first.bookmark.id);
    expect(second.bookmark.tags).toEqual(['ai', 'dev', 'typescript']);
  });

  it('protects manual summaries from background auto-summary overwrites', async () => {
    const { bookmark } = await repo.upsertBookmark({
      url: 'https://example.com/article',
      title: 'Article',
    });

    await repo.updateSummary(bookmark.id, 'My curated summary.', 'manual', 'ready');
    const afterAuto = await repo.updateSummary(
      bookmark.id,
      'Automated overwrite attempt.',
      'local-extractive',
      'ready',
    );

    expect(afterAuto?.summary).toBe('My curated summary.');
    expect(afterAuto?.summaryLockedByUser).toBe(true);
  });

  it('computes tag cloud counts and excludes soft-deleted bookmarks', async () => {
    const a = await repo.upsertBookmark({
      url: 'https://a.example.com',
      title: 'A',
      tags: ['rust', 'systems'],
    });
    await repo.upsertBookmark({
      url: 'https://b.example.com',
      title: 'B',
      tags: ['rust'],
    });

    await repo.softDeleteBookmark(a.bookmark.id);
    const cloud = await repo.getTagCloud();
    expect(cloud).toEqual([{ tag: 'rust', count: 1 }]);
  });
});
