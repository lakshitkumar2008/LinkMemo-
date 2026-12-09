import browser from 'webextension-polyfill';
import { getDefaultSettings } from '../settings';
import type { ExtensionSettings } from '../types';

const SETTINGS_KEY = 'brieflymark_settings_v1';

export { getDefaultSettings };

export async function loadSettings(): Promise<ExtensionSettings> {
  const stored = await browser.storage.local.get(SETTINGS_KEY);
  const raw = stored[SETTINGS_KEY] as Partial<ExtensionSettings> | undefined;
  const defaults = getDefaultSettings();

  if (!raw) {
    await browser.storage.local.set({ [SETTINGS_KEY]: defaults });
    return defaults;
  }

  return { ...defaults, ...raw };
}

export async function saveSettings(
  patch: Partial<ExtensionSettings>,
): Promise<ExtensionSettings> {
  const current = await loadSettings();
  const next = { ...current, ...patch };
  await browser.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function openSidePanel(windowId?: number): Promise<void> {
  const chromeAny = globalThis as unknown as {
    chrome?: { sidePanel?: { open: (opts: { windowId?: number }) => Promise<void> } };
    browser?: { sidebarAction?: { open: () => Promise<void> } };
  };

  if (chromeAny.chrome?.sidePanel?.open && windowId !== undefined) {
    await chromeAny.chrome.sidePanel.open({ windowId });
    return;
  }
  if (chromeAny.browser?.sidebarAction?.open) {
    await chromeAny.browser.sidebarAction.open();
  }
}

export async function downscaleImageDataUrlToWebP(
  dataUrl: string,
  targetWidth = 320,
  targetHeight = 180,
): Promise<Blob | null> {
  if (typeof OffscreenCanvas === 'undefined') return null;
  try {
    const res = await fetch(dataUrl);
    const srcBlob = await res.blob();
    const bitmap = await createImageBitmap(srcBlob);
    const canvas = new OffscreenCanvas(targetWidth, targetHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    bitmap.close();
    return await canvas.convertToBlob({ type: 'image/webp', quality: 0.72 });
  } catch {
    return null;
  }
}
