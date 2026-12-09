import browser from 'webextension-polyfill';
import { isSafeWebUrl, sanitizeNavigationUrl } from '../core/canonical/url';
import { BookmarkRepository } from '../core/db/repository';
import { db } from '../core/db/schema';
import {
  downscaleImageDataUrlToWebP,
  loadSettings,
  openSidePanel,
} from '../core/platform/browser';
import { BookmarkSearchIndex } from '../core/search';
import { summarizeExtractedPage } from '../core/summary/pipeline';
import type { BookmarkRecord, ExtractedPagePayload } from '../core/types';

const searchIndex = new BookmarkSearchIndex();
let searchHydrated = false;

async function ensureSearchIndex(): Promise<BookmarkSearchIndex> {
  if (searchHydrated) return searchIndex;
  const snapshot = await db.searchSnapshots.get('main');
  if (snapshot) {
    const loaded = new BookmarkSearchIndex(snapshot.serializedIndex);
    searchIndex.rebuild([]);
    const bookmarks = await db.bookmarks.toArray();
    if (loaded.documentCount === bookmarks.filter((b) => b.deletedAt === null).length) {
      Object.assign(searchIndex, loaded);
      searchHydrated = true;
      return searchIndex;
    }
  }
  const all = await db.bookmarks.toArray();
  searchIndex.rebuild(all);
  searchHydrated = true;
  return searchIndex;
}

async function persistSearchSnapshot(): Promise<void> {
  await db.searchSnapshots.put({
    id: 'main',
    serializedIndex: searchIndex.serialize(),
    docCount: searchIndex.documentCount,
    updatedAt: Date.now(),
  });
}

async function extractTabContent(tabId: number): Promise<ExtractedPagePayload | null> {
  try {
    await browser.scripting.executeScript({
      target: { tabId },
      files: ['/extract.js'],
    });

    const results = await browser.scripting.executeScript({
      target: { tabId },
      func: () => {
        const fn = (
          globalThis as unknown as {
            __brieflyMarkExtract?: () => ExtractedPagePayload;
          }
        ).__brieflyMarkExtract;
        return fn ? fn() : null;
      },
    });

    return (results[0]?.result as ExtractedPagePayload | null) ?? null;
  } catch {
    return null;
  }
}

export async function saveActiveTab(
  tabId: number,
  fallbackUrl: string,
  fallbackTitle: string,
  options?: { selectionSummary?: string; tags?: string[]; folderId?: string | null },
): Promise<{ bookmark: BookmarkRecord; isDuplicate: boolean } | null> {
  if (!isSafeWebUrl(fallbackUrl)) return null;

  const settings = await loadSettings();
  const repo = new BookmarkRepository(db, settings.deviceId);

  const initial = await repo.upsertBookmark({
    url: fallbackUrl,
    title: fallbackTitle,
    summary: options?.selectionSummary,
    summarySource: options?.selectionSummary ? 'manual' : 'meta',
    summaryStatus: options?.selectionSummary ? 'ready' : 'pending',
    tags: options?.tags,
    folderId: options?.folderId,
  });

  const idx = await ensureSearchIndex();
  idx.upsert(initial.bookmark);

  // Run extraction, summarization, and thumbnail capture asynchronously
  void (async () => {
    const payload = await extractTabContent(tabId);
    if (payload && !initial.bookmark.summaryLockedByUser) {
      const result = await summarizeExtractedPage(payload, settings);
      const updated = await repo.updateSummary(
        initial.bookmark.id,
        result.summary,
        result.source,
        'ready',
      );
      if (updated) {
        idx.upsert(updated);
      }
    }

    if (settings.captureThumbnails) {
      try {
        const dataUrl = await browser.tabs.captureVisibleTab(undefined, {
          format: 'jpeg',
          quality: 75,
        });
        const webp = await downscaleImageDataUrlToWebP(dataUrl);
        if (webp) {
          await repo.storeThumbnail(
            initial.bookmark.id,
            webp,
            settings.thumbnailMaxStorageMb * 1024 * 1024,
          );
        }
      } catch {
        // Tab may not be active or visible; ignore gracefully
      }
    }

    await persistSearchSnapshot();
  })();

  return initial;
}

export default defineBackground(() => {
  browser.runtime.onInstalled.addListener(() => {
    browser.contextMenus.removeAll().then(() => {
      browser.contextMenus.create({
        id: 'save-page',
        title: 'Save Page to BrieflyMark',
        contexts: ['page'],
      });
      browser.contextMenus.create({
        id: 'save-link',
        title: 'Save Link to BrieflyMark',
        contexts: ['link'],
      });
      browser.contextMenus.create({
        id: 'save-selection',
        title: 'Save Page with Selection as Summary',
        contexts: ['selection'],
      });
    });
  });

  browser.contextMenus.onClicked.addListener(async (info, tab) => {
    if (!tab?.id) return;
    if (info.menuItemId === 'save-page' && tab.url) {
      await saveActiveTab(tab.id, tab.url, tab.title ?? tab.url);
    } else if (info.menuItemId === 'save-link' && info.linkUrl && isSafeWebUrl(info.linkUrl)) {
      const settings = await loadSettings();
      const repo = new BookmarkRepository(db, settings.deviceId);
      const res = await repo.upsertBookmark({
        url: info.linkUrl,
        title: info.linkUrl,
        summaryStatus: 'pending',
      });
      const idx = await ensureSearchIndex();
      idx.upsert(res.bookmark);
      await persistSearchSnapshot();
    } else if (info.menuItemId === 'save-selection' && tab.url) {
      await saveActiveTab(tab.id, tab.url, tab.title ?? tab.url, {
        selectionSummary: info.selectionText?.slice(0, 260),
      });
    }
  });

  browser.commands.onCommand.addListener(async (command) => {
    const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (command === 'quick-save' && activeTab?.id && activeTab.url) {
      await saveActiveTab(activeTab.id, activeTab.url, activeTab.title ?? activeTab.url);
    } else if (command === 'open-panel' && activeTab?.windowId !== undefined) {
      await openSidePanel(activeTab.windowId);
    }
  });

  browser.omnibox.onInputStarted.addListener(() => {
    void ensureSearchIndex();
  });

  browser.omnibox.onInputChanged.addListener(async (text, suggest) => {
    const idx = await ensureSearchIndex();
    const ids = idx.search(text, 6);
    const matches = await db.bookmarks.bulkGet(ids);

    const suggestions = matches
      .filter((b): b is BookmarkRecord => Boolean(b && b.deletedAt === null))
      .map((b) => ({
        content: b.url,
        description: `${b.title} — ${b.summary || b.domain}`,
      }));

    suggest(suggestions);
  });

  browser.omnibox.onInputEntered.addListener(async (text, disposition) => {
    const safeUrl = sanitizeNavigationUrl(text);
    if (!safeUrl) return;
    if (disposition === 'currentTab') {
      await browser.tabs.update({ url: safeUrl });
    } else {
      await browser.tabs.create({ url: safeUrl, active: disposition === 'newForegroundTab' });
    }
  });

  browser.runtime.onMessage.addListener(async (message: unknown) => {
    const msg = message as
      | { type: 'SAVE_ACTIVE_TAB'; tabId: number; url: string; title: string; tags?: string[]; folderId?: string | null }
      | { type: 'SEARCH_BOOKMARKS'; query: string }
      | { type: 'REINDEX_ALL' };

    if (msg.type === 'SAVE_ACTIVE_TAB') {
      return saveActiveTab(msg.tabId, msg.url, msg.title, {
        tags: msg.tags,
        folderId: msg.folderId,
      });
    }

    if (msg.type === 'SEARCH_BOOKMARKS') {
      const idx = await ensureSearchIndex();
      return { ids: idx.search(msg.query, 100) };
    }

    if (msg.type === 'REINDEX_ALL') {
      const all = await db.bookmarks.toArray();
      searchIndex.rebuild(all);
      searchHydrated = true;
      await persistSearchSnapshot();
      return { count: searchIndex.documentCount };
    }

    return null;
  });
});
