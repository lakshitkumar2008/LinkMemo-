import type { ExtensionSettings } from './types';

export function getDefaultSettings(): ExtensionSettings {
  return {
    cloudNlpEnabled: false,
    cloudNlpEndpoint: '',
    cloudSyncEnabled: false,
    captureThumbnails: true,
    thumbnailMaxStorageMb: 250,
    telemetryEnabled: false,
    deviceId: globalThis.crypto?.randomUUID?.() ?? `dev-${Date.now()}`,
  };
}
