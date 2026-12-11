import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { sanitizeNavigationUrl } from '../../core/canonical/url';
import { BookmarkRepository } from '../../core/db/repository';
import { db } from '../../core/db/schema';
import {
  exportToCsv,
  exportToJson,
  exportToNetscapeHtml,
  parseCsvImport,
  parseJsonImport,
  parseNetscapeHtml,
} from '../../core/importers/formats';
import { BookmarkSearchIndex } from '../../core/search';
import type { BookmarkRecord } from '../../core/types';

const repo = new BookmarkRepository(db);

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function SidePanelApp() {
  const [bookmarks, setBookmarks] = useState<BookmarkRecord[]>([]);
  const [tagCloud, setTagCloud] = useState<Array<{ tag: string; count: number }>>([]);
  const [query, setQuery] = useState('');
  const [selectedTag, setSelectedTag] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftSummary, setDraftSummary] = useState('');
  const [importStatus, setImportStatus] = useState('');

  const searchIndex = useMemo(() => {
    const idx = new BookmarkSearchIndex();
    idx.rebuild(bookmarks);
    return idx;
  }, [bookmarks]);

  const refresh = useCallback(async () => {
    const [list, tags] = await Promise.all([repo.listActiveBookmarks(), repo.getTagCloud()]);
    setBookmarks(list);
    setTagCloud(tags);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const filtered = useMemo(() => {
    let base = bookmarks;
    if (query.trim()) {
      const matchedIds = new Set(searchIndex.search(query, 200));
      base = base.filter((b) => matchedIds.has(b.id));
    }
    if (selectedTag) {
      base = base.filter((b) => b.tags.includes(selectedTag));
    }
    return base;
  }, [bookmarks, query, selectedTag, searchIndex]);

  async function saveSummaryEdit(id: string) {
    await repo.updateSummary(id, draftSummary, 'manual', 'ready');
    setEditingId(null);
    await refresh();
  }

  async function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    let parsed = [];
    if (file.name.endsWith('.json')) {
      parsed = parseJsonImport(text);
    } else if (file.name.endsWith('.csv')) {
      parsed = parseCsvImport(text);
    } else {
      parsed = parseNetscapeHtml(text);
    }

    for (const item of parsed) {
      await repo.upsertBookmark({
        url: item.url,
        title: item.title,
        summary: item.summary,
        summarySource: item.summary ? 'meta' : 'local-extractive',
        summaryStatus: item.summary ? 'ready' : 'pending',
        tags: item.tags,
      });
    }
    setImportStatus(`Imported ${parsed.length} bookmarks.`);
    await refresh();
  }

  return (
    <main style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 12 }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h1 style={{ fontSize: 16, margin: 0 }}>BrieflyMark ({bookmarks.length})</h1>
        <button type="button" onClick={() => void refresh()} style={{ fontSize: 12 }}>
          Refresh
        </button>
      </header>

      <input
        type="search"
        aria-label="Search bookmarks"
        placeholder="Search titles, summaries, tags, domains…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        style={{ padding: 8, borderRadius: 6, border: '1px solid #cbd5e1' }}
      />

      {tagCloud.length > 0 && (
        <section aria-label="Tag cloud" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {tagCloud.slice(0, 20).map((t) => {
            const active = selectedTag === t.tag;
            return (
              <button
                key={t.tag}
                type="button"
                onClick={() => setSelectedTag(active ? null : t.tag)}
                style={{
                  fontSize: 11,
                  padding: '3px 8px',
                  borderRadius: 999,
                  border: '1px solid #cbd5e1',
                  background: active ? '#2563eb' : '#f8fafc',
                  color: active ? '#fff' : '#0f172a',
                  cursor: 'pointer',
                }}
              >
                #{t.tag} ({t.count})
              </button>
            );
          })}
        </section>
      )}

      <section style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
        <button
          type="button"
          onClick={async () => {
            const folders = await repo.listFolders();
            downloadText('brieflymark.json', exportToJson(bookmarks, folders), 'application/json');
          }}
        >
          Export JSON
        </button>
        <button
          type="button"
          onClick={() =>
            downloadText('brieflymark.html', exportToNetscapeHtml(bookmarks), 'text/html')
          }
        >
          Export HTML
        </button>
        <button
          type="button"
          onClick={() => downloadText('brieflymark.csv', exportToCsv(bookmarks), 'text/csv')}
        >
          Export CSV
        </button>
        <label style={{ fontSize: 12, cursor: 'pointer', textDecoration: 'underline' }}>
          Import
          <input
            type="file"
            accept=".json,.html,.htm,.csv"
            onChange={handleImportFile}
            style={{ display: 'none' }}
          />
        </label>
        {importStatus && <span style={{ fontSize: 12 }}>{importStatus}</span>}
      </section>

      <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
        {filtered.map((b) => {
          const safeHref = sanitizeNavigationUrl(b.url);
          const isEditing = editingId === b.id;
          return (
            <li
              key={b.id}
              style={{
                border: '1px solid #e2e8f0',
                borderRadius: 8,
                padding: 10,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                {safeHref ? (
                  <a
                    href={safeHref}
                    target="_blank"
                    rel="noreferrer"
                    style={{ fontWeight: 600, fontSize: 13, color: '#1d4ed8', textDecoration: 'none' }}
                  >
                    {b.title}
                  </a>
                ) : (
                  <span style={{ fontWeight: 600, fontSize: 13 }}>{b.title}</span>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    await repo.softDeleteBookmark(b.id);
                    await refresh();
                  }}
                  style={{ fontSize: 11 }}
                >
                  Delete
                </button>
              </div>

              <div style={{ fontSize: 11, color: '#64748b' }}>
                {b.domain} · {new Date(b.createdAt).toLocaleDateString()} · {b.summarySource}
              </div>

              {isEditing ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <textarea
                    rows={2}
                    value={draftSummary}
                    onChange={(e) => setDraftSummary(e.target.value)}
                  />
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" onClick={() => void saveSummaryEdit(b.id)}>
                      Save
                    </button>
                    <button type="button" onClick={() => setEditingId(null)}>
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <p style={{ margin: 0, fontSize: 12, color: '#334155', lineHeight: 1.4 }}>
                  {b.summary || 'No summary yet.'}{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(b.id);
                      setDraftSummary(b.summary);
                    }}
                    style={{ fontSize: 11, marginLeft: 4 }}
                  >
                    Edit
                  </button>
                </p>
              )}

              {b.tags.length > 0 && (
                <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                  {b.tags.map((tag) => (
                    <span
                      key={tag}
                      style={{
                        fontSize: 10,
                        background: '#f1f5f9',
                        padding: '2px 6px',
                        borderRadius: 4,
                      }}
                    >
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </main>
  );
}
