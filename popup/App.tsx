import React, { useEffect, useState } from 'react';
import browser from 'webextension-polyfill';
import { BookmarkRepository } from '../../core/db/repository';
import { db } from '../../core/db/schema';
import { openSidePanel } from '../../core/platform/browser';
import type { BookmarkRecord, FolderRecord } from '../../core/types';

const repo = new BookmarkRepository(db);

export function PopupApp() {
  const [tabInfo, setTabInfo] = useState<{ id: number; url: string; title: string; windowId?: number } | null>(null);
  const [bookmark, setBookmark] = useState<BookmarkRecord | null>(null);
  const [folders, setFolders] = useState<FolderRecord[]>([]);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [folderId, setFolderId] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string>('Checking page…');
  const [isDuplicate, setIsDuplicate] = useState(false);

  useEffect(() => {
    void (async () => {
      const [activeTab] = await browser.tabs.query({ active: true, currentWindow: true });
      const folderList = await repo.listFolders();
      setFolders(folderList);

      if (!activeTab?.id || !activeTab.url) {
        setStatusMsg('No active web page.');
        return;
      }

      setTabInfo({
        id: activeTab.id,
        url: activeTab.url,
        title: activeTab.title ?? activeTab.url,
        windowId: activeTab.windowId,
      });

      const existing = await repo.findByUrl(activeTab.url).catch(() => undefined);
      if (existing) {
        setBookmark(existing);
        setTitle(existing.title);
        setSummary(existing.summary);
        setTagsInput(existing.tags.join(', '));
        setFolderId(existing.folderId ?? '');
        setIsDuplicate(true);
        setStatusMsg('Already saved — editing existing bookmark');
        return;
      }

      setTitle(activeTab.title ?? '');
      setStatusMsg('Saving & generating summary…');
      const saved = (await browser.runtime.sendMessage({
        type: 'SAVE_ACTIVE_TAB',
        tabId: activeTab.id,
        url: activeTab.url,
        title: activeTab.title ?? activeTab.url,
      })) as { bookmark: BookmarkRecord; isDuplicate: boolean } | null;

      if (saved?.bookmark) {
        setBookmark(saved.bookmark);
        setTitle(saved.bookmark.title);
        setSummary(saved.bookmark.summary);
        setStatusMsg('Saved! Generating concise summary…');

        // Poll briefly for background summarization completion while popup is open
        const timer = setInterval(async () => {
          const fresh = await db.bookmarks.get(saved.bookmark.id);
          if (fresh && fresh.summaryStatus === 'ready') {
            setBookmark(fresh);
            setSummary((prev) => (prev ? prev : fresh.summary));
            setStatusMsg(`Summary ready (${fresh.summarySource})`);
            clearInterval(timer);
          }
        }, 350);
        setTimeout(() => clearInterval(timer), 8000);
      } else {
        setStatusMsg('Cannot bookmark this URL scheme.');
      }
    })();
  }, []);

  async function handleSaveEdits(e: React.FormEvent) {
    e.preventDefault();
    if (!bookmark) return;

    const tags = tagsInput
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    await repo.updateMetadata(bookmark.id, {
      title,
      tags,
      folderId: folderId || null,
    });
    await repo.updateSummary(bookmark.id, summary, 'manual', 'ready');
    await browser.runtime.sendMessage({ type: 'REINDEX_ALL' });
    setStatusMsg('Changes saved (manual summary locked).');
  }

  return (
    <main style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong style={{ fontSize: 15 }}>BrieflyMark</strong>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={() => openSidePanel(tabInfo?.windowId)}
            style={{ fontSize: 12, padding: '4px 8px', cursor: 'pointer' }}
          >
            Open Panel
          </button>
          <button
            type="button"
            onClick={() => browser.runtime.openOptionsPage()}
            style={{ fontSize: 12, padding: '4px 8px', cursor: 'pointer' }}
          >
            Settings
          </button>
        </div>
      </header>

      <div
        role="status"
        style={{
          fontSize: 12,
          padding: '6px 8px',
          borderRadius: 6,
          background: isDuplicate ? '#fef3c7' : '#eff6ff',
          color: '#1e293b',
        }}
      >
        {statusMsg}
      </div>

      {bookmark && (
        <form onSubmit={handleSaveEdits} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <label style={{ fontSize: 12, fontWeight: 600 }}>
            Title
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              style={{ width: '100%', boxSizing: 'border-box', padding: 6, marginTop: 4 }}
            />
          </label>

          <label style={{ fontSize: 12, fontWeight: 600 }}>
            Summary (1–2 sentences)
            <textarea
              rows={3}
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Auto-generating summary…"
              style={{ width: '100%', boxSizing: 'border-box', padding: 6, marginTop: 4 }}
            />
          </label>

          <label style={{ fontSize: 12, fontWeight: 600 }}>
            Tags (comma-separated)
            <input
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="ai, architecture, reference"
              style={{ width: '100%', boxSizing: 'border-box', padding: 6, marginTop: 4 }}
            />
          </label>

          <label style={{ fontSize: 12, fontWeight: 600 }}>
            Folder
            <select
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              style={{ width: '100%', padding: 6, marginTop: 4 }}
            >
              <option value="">All Bookmarks (No Folder)</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </label>

          <button
            type="submit"
            style={{
              padding: '8px 12px',
              background: '#2563eb',
              color: '#fff',
              border: 'none',
              borderRadius: 6,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Save Changes
          </button>
        </form>
      )}
    </main>
  );
}
