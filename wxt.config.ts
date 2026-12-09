import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: ({ browser }) => {
    const isFirefox = browser === 'firefox';

    const permissions: string[] = [
      'storage',
      'unlimitedStorage',
      'contextMenus',
      'activeTab',
      'scripting',
      'alarms',
    ];

    if (!isFirefox) {
      permissions.push('sidePanel');
    }

    return {
      name: 'BrieflyMark — Smart Bookmark Summarizer',
      short_name: 'BrieflyMark',
      description:
        'Save unlimited bookmarks locally with automatic, editable 1–2 sentence descriptions, tags, folders, and fast full-text search.',
      permissions,
      optional_permissions: ['bookmarks'],
      omnibox: {
        keyword: 'bm',
      },
      commands: {
        'quick-save': {
          suggested_key: {
            default: 'Ctrl+Shift+S',
            mac: 'Command+Shift+S',
          },
          description: 'Quick-save current tab with auto-summary',
        },
        'open-panel': {
          suggested_key: {
            default: 'Ctrl+Shift+B',
            mac: 'Command+Shift+B',
          },
          description: 'Open BrieflyMark sidebar',
        },
      },
      content_security_policy: {
        extension_pages: "script-src 'self'; object-src 'none';",
      },
      ...(isFirefox
        ? {
            browser_specific_settings: {
              gecko: {
                id: 'brieflymark@example.org',
                strict_min_version: '121.0',
              },
            },
            sidebar_action: {
              default_panel: 'sidepanel.html',
              default_title: 'BrieflyMark',
              open_at_install: false,
            },
          }
        : {}),
    };
  },
});
