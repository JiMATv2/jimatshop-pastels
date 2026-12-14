import { Capacitor } from '@capacitor/core';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import {
  applyRemoteResources,
  getCurrentEnvironment,
  getExSupabaseEndpoint,
  getRemoteResourceVersion,
  type RemoteResourcesPayload,
} from '@/lib/config/configService';
import { version as appVersion } from '../../../package.json';

export interface OtaManifest {
  version: string | null;
  url: string | null;
  checksum?: string | null;
  mandatory?: boolean;
  releaseNotes?: string | null;
  resourceVersion?: number;
  resources?: RemoteResourcesPayload;
}

export interface OtaCheckResult {
  available: boolean;
  isWeb?: boolean;
  currentVersion: string;
  latestVersion?: string;
  downloadUrl?: string;
  checksum?: string;
  mandatory?: boolean;
  releaseNotes?: string;
  resourceUpdated?: boolean;
  resourceVersion?: number;
  error?: string;
}

/**
 * Simple semver comparison: returns true if `latest` > `current`.
 */
function isNewerVersion(latest: string, current: string): boolean {
  const clean = (v: string) => v.replace(/^v/, '').split('-')[0].split('.').map(Number);
  const a = clean(latest);
  const b = clean(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const numA = a[i] || 0;
    const numB = b[i] || 0;
    if (numA > numB) return true;
    if (numA < numB) return false;
  }
  return false;
}

/**
 * Must be called on app startup so @capgo/capacitor-updater knows the current
 * bundle booted successfully and does not roll back.
 */
export async function initOta(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await CapacitorUpdater.notifyAppReady();
  } catch (err) {
    console.warn('[ota] notifyAppReady failed:', err);
  }
}

/**
 * Returns the currently active bundle version (OTA bundle version or built-in package version).
 */
export async function getCurrentBundleVersion(): Promise<string> {
  if (!Capacitor.isNativePlatform()) {
    return appVersion;
  }
  try {
    const current = await CapacitorUpdater.current();
    const bundleVersion = current?.bundle?.version;
    if (bundleVersion && bundleVersion !== 'builtin') {
      return bundleVersion;
    }
    return current?.native || appVersion;
  } catch {
    return appVersion;
  }
}

/**
 * Fetches the OTA & remote resources manifest from the active backend host
 * (works on both web and native for remote resource overrides).
 */
async function fetchOtaManifest(currentVersion: string, timeoutMs = 8000): Promise<OtaManifest> {
  const endpoint = `${getExSupabaseEndpoint().replace(/\/+$/, '')}/api/mobile/ota/latest`;
  const params = new URLSearchParams({
    platform: Capacitor.isNativePlatform() ? Capacitor.getPlatform() : 'all',
    version: currentVersion,
    channel: getCurrentEnvironment(),
  });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${endpoint}?${params.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Update server returned HTTP ${response.status}`);
    }

    return (await response.json()) as OtaManifest;
  } finally {
    clearTimeout(timeout);
  }
}

export type OtaStartupStatus =
  | { phase: "checking" }
  | { phase: "downloading"; version: string; mandatory: boolean }
  | { phase: "applying"; version: string };

/**
 * Checks the active backend host (Production or Staging) on app startup:
 * 1. Downloads and caches any newer remote resource JSON (labels, flags, hosts).
 * 2. On native platforms, downloads any newer OTA .zip bundle (and applies immediately if mandatory).
 */
export async function syncOtaAndResourcesOnStartup(
  onStatus?: (status: OtaStartupStatus) => void,
): Promise<void> {
  try {
    onStatus?.({ phase: "checking" });
    const currentVersion = await getCurrentBundleVersion();
    const manifest = await fetchOtaManifest(currentVersion, 3500);

    if (
      manifest?.resourceVersion &&
      manifest.resourceVersion > getRemoteResourceVersion() &&
      manifest.resources &&
      Object.keys(manifest.resources).length > 0
    ) {
      await applyRemoteResources(manifest.resourceVersion, manifest.resources);
    }

    if (
      Capacitor.isNativePlatform() &&
      manifest?.version &&
      manifest?.url &&
      isNewerVersion(manifest.version, currentVersion)
    ) {
      onStatus?.({
        phase: "downloading",
        version: manifest.version,
        mandatory: Boolean(manifest.mandatory),
      });
      const bundle = await CapacitorUpdater.download({
        url: manifest.url,
        version: manifest.version,
        ...(manifest.checksum ? { checksum: manifest.checksum } : {}),
      });
      if (manifest.mandatory) {
        onStatus?.({ phase: "applying", version: manifest.version });
        await CapacitorUpdater.set({ id: bundle.id });
      }
    }
  } catch (err) {
    // Non-blocking on startup: fall back to cached/bundled resources silently
    console.debug('[ota] startup sync skipped:', err);
  }
}

/**
 * Checks the active backend host (Production or Staging) for a newer OTA web bundle
 * and applies any newer remote resource overrides.
 */
export async function checkForOtaUpdate(): Promise<OtaCheckResult> {
  const currentVersion = await getCurrentBundleVersion();

  try {
    const manifest = await fetchOtaManifest(currentVersion, 8000);

    let resourceUpdated = false;
    if (
      manifest?.resourceVersion &&
      manifest.resourceVersion > getRemoteResourceVersion() &&
      manifest.resources &&
      Object.keys(manifest.resources).length > 0
    ) {
      resourceUpdated = await applyRemoteResources(manifest.resourceVersion, manifest.resources);
    }

    if (!Capacitor.isNativePlatform()) {
      return {
        available: false,
        isWeb: true,
        currentVersion,
        resourceUpdated,
        resourceVersion: manifest.resourceVersion,
      };
    }

    if (!manifest?.version || !manifest?.url) {
      return {
        available: false,
        currentVersion,
        resourceUpdated,
        resourceVersion: manifest.resourceVersion,
      };
    }

    const available = isNewerVersion(manifest.version, currentVersion);
    return {
      available,
      currentVersion,
      latestVersion: manifest.version,
      downloadUrl: manifest.url,
      checksum: manifest.checksum ?? undefined,
      mandatory: manifest.mandatory,
      releaseNotes: manifest.releaseNotes ?? undefined,
      resourceUpdated,
      resourceVersion: manifest.resourceVersion,
    };
  } catch (err: any) {
    return {
      available: false,
      isWeb: !Capacitor.isNativePlatform(),
      currentVersion,
      error: err?.name === 'AbortError' ? 'Update check timed out' : err?.message || 'Network error',
    };
  }
}

/**
 * Downloads the OTA zip bundle and switches the WebView to it immediately.
 */
export async function downloadAndApplyOtaUpdate(options: {
  url: string;
  version: string;
  checksum?: string;
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    window.location.reload();
    return;
  }

  const bundle = await CapacitorUpdater.download({
    url: options.url,
    version: options.version,
    ...(options.checksum ? { checksum: options.checksum } : {}),
  });

  await CapacitorUpdater.set({ id: bundle.id });
}

/**
 * Resets the app back to the built-in store bundle.
 */
export async function resetToBuiltinBundle(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  await CapacitorUpdater.reset();
}
