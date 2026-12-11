import React, { useEffect, useState } from 'react';
import browser from 'webextension-polyfill';
import { BookmarkRepository } from '../../core/db/repository';
import { db } from '../../core/db/schema';
import { loadSettings, saveSettings } from '../../core/platform/browser';
import type { ExtensionSettings } from '../../core/types';

const repo = new BookmarkRepository(db);

export function OptionsApp() {
  const [settings, setSettings] = useState<ExtensionSettings | null>(null);
  const [status, setStatus] = useState('');

  useEffect(() => {
    void loadSettings().then(setSettings);
  }, []);

  if (!settings) return <p style={{ padding: 20 }}>Loading settings…</p>;

  async function update(patch: Partial<ExtensionSettings>) {
    const next = await saveSettings(patch);
    setSettings(next);
    setStatus('Preferences saved.');
  }

  async function importNativeBookmarks() {
    const granted = await browser.permissions.request({ permissions: ['bookmarks'] });
    if (!granted) {
      setStatus('Permission denied for browser bookmarks.');
      return;
    }
    const tree = await browser.bookmarks.getTree();
    let imported = 0;

    async function walk(nodes: browser.Bookmarks.BookmarkTreeNode[], folderName?: string) {
      for (const node of nodes) {
        if (node.url) {
          await repo.upsertBookmark({
            url: node.url,
            title: node.title || node.url,
            tags: folderName ? [folderName] : undefined,
            summaryStatus: 'pending',
          });
          imported += 1;
        }
        if (node.children) {
          await walk(node.children, node.title || folderName);
        }
      }
    }

    await walk(tree);
    setStatus(`Imported ${imported} native browser bookmarks.`);
  }

  return (
    <main style={{ maxWidth: 680, margin: '0 auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
      <h1 style={{ margin: 0 }}>BrieflyMark — Privacy & Sync Settings</h1>

      <section style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 16 }}>
        <h2 style={{ marginTop: 0, fontSize: 16 }}>Privacy-First Defaults</h2>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
          <input
            type="checkbox"
            checked={settings.cloudNlpEnabled}
            onChange={(e) => void update({ cloudNlpEnabled: e.target.checked })}
          />
          <span>
            Enable optional Cloud NLP summarization (sends PII-redacted article text only; off by default)
          </span>
        </label>

        {settings.cloudNlpEnabled && (
          <input
            type="url"
            placeholder="https://api.example.com/v1/summarize"
            value={settings.cloudNlpEndpoint}
            onChange={(e) => void update({ cloudNlpEndpoint: e.target.value })}
            style={{ width: '100%', padding: 8, marginBottom: 10 }}
          />
        )}

        <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
          <input
            type="checkbox"
            checked={settings.cloudSyncEnabled}
            onChange={(e) => void update({ cloudSyncEnabled: e.target.checked })}
          />
          <span>Enable End-to-End Encrypted Cloud Sync (off by default)</span>
        </label>

        <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 10 }}>
          <input
            type="checkbox"
            checked={settings.captureThumbnails}
            onChange={(e) => void update({ captureThumbnails: e.target.checked })}
          />
          <span>Capture downscaled WebP page thumbnails locally</span>
        </label>

        <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            type="checkbox"
            checked={settings.telemetryEnabled}
            onChange={(e) => void update({ telemetryEnabled: e.target.checked })}
          />
          <span>Share anonymous crash diagnostics (off by default)</span>
        </label>
      </section>

      <section style={{ border: '1px solid #e2e8f0', borderRadius: 8, padding: 16 }}>
        <h2 style={{ marginTop: 0, fontSize: 16 }}>Browser Bookmarks Import (Optional Permission)</h2>
        <button type="button" onClick={() => void importNativeBookmarks()}>
          Import Native Browser Bookmarks
        </button>
      </section>

      {status && <p role="status" style={{ color: '#047857' }}>{status}</p>}
    </main>
  );
}
