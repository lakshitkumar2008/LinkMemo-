<<<<<<< HEAD
# BrieflyMark — Cross-Browser Bookmark & Auto-Summary Extension

Privacy-first, offline-capable cross-browser extension (Chrome, Edge, Firefox MV3) for saving large bookmark collections (50,000+ items) with automatic, editable 1–2 sentence descriptions.

## Features Implemented in This Scaffold
- **Cross-Browser MV3 Architecture**: WXT-based build targeting Chrome, Edge, and Firefox (`sidePanel` / `sidebarAction`).
- **Scalable Storage**: IndexedDB via Dexie.js with separated metadata, deduplicated favicons, binary WebP blob store, and sync outbox.
- **URL Canonicalization & Deduplication**: Tracking parameter stripping, protocol/host normalization, and SHA-256 `urlHash` lookup.
- **Tiered Auto-Summary Pipeline**:
  - Tier 1A: Chrome Built-in `Summarizer` API (when available)
  - Tier 1B: On-device TextRank / TF-IDF extractive summarizer (works offline on all browsers)
  - Tier 3: `og:description` / `twitter:description` / `meta[name="description"]` fallback
  - Tier 4: Inline manual edit lock (`summaryLockedByUser`)
- **Incremental Full-Text Search**: MiniSearch wrapper with field boosting and delta updates.
- **Import / Export**: Netscape HTML, JSON, and CSV (with formula-injection protection).
- **Minimal Permissions**: `storage`, `unlimitedStorage`, `contextMenus`, `activeTab`, `scripting`, `alarms` (plus `sidePanel` on Chromium).

## Quick Start

```bash
npm install
npm run test
npm run typecheck
npm run build
npm run build:firefox
```
=======
# LinkMemo-
LinkMemo is a privacy-first Chrome and Brave extension that turns bookmarks into small notes. When you save a page, it asks "Why am I saving this?", so you still know what each link is for weeks later. You can add tags, search everything from a full-page dashboard, All your data stays on your device, with no account and no tracking.
>>>>>>> 694b4a85a20bfe1d50f168cb2e0fc31ed93b5543
