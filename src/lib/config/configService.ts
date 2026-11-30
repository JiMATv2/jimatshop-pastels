import { Preferences } from '@capacitor/preferences';
import {
  ENVIRONMENTS,
  EnvironmentConfig,
  DEFAULT_LABELS,
  AppLabelKey,
  ENABLE_BETA_CAPABILITIES,
} from '@/config/resources';

const STORAGE_KEY_ENV = 'jimat_app_environment';
const STORAGE_KEY_REMOTE_RESOURCES = 'jimat_app_remote_resources';
const STORAGE_KEY_RESOURCE_VERSION = 'jimat_app_resource_version';

export interface RemoteResourcesPayload {
  labels?: Record<string, string>;
  flags?: Record<string, unknown>;
  hosts?: Partial<Record<'production' | 'staging', string>>;
}

function loadCachedRemoteResources(): { version: number; payload: RemoteResourcesPayload } {
  try {
    if (typeof localStorage !== 'undefined') {
      const rawVer = localStorage.getItem(STORAGE_KEY_RESOURCE_VERSION);
      const rawPayload = localStorage.getItem(STORAGE_KEY_REMOTE_RESOURCES);
      return {
        version: rawVer ? Number(rawVer) || 0 : 0,
        payload: rawPayload ? (JSON.parse(rawPayload) as RemoteResourcesPayload) : {},
      };
    }
  } catch {
    // ignore parse/storage errors
  }
  return { version: 0, payload: {} };
}

const initialRemote = loadCachedRemoteResources();
let remoteResourceVersion: number = initialRemote.version;
let remoteResources: RemoteResourcesPayload = initialRemote.payload;

/**
 * Determine synchronous initial environment.
 * If beta capabilities are disabled at build time, always lock to production.
 */
function getInitialEnvironment(): EnvironmentConfig {
  if (!ENABLE_BETA_CAPABILITIES) {
    return ENVIRONMENTS.production;
  }

  try {
    const cached = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY_ENV) : null;
    if (cached && (cached === 'staging' || cached === 'production')) {
      return ENVIRONMENTS[cached];
    }
  } catch {
    // ignore local storage errors
  }

  return ENVIRONMENTS.production;
}

// In-memory active configuration
let activeConfig: EnvironmentConfig = getInitialEnvironment();

/**
 * Initialize config by reading from Capacitor Preferences (native device persistence).
 * Call this in bootstrap() during application startup.
 */
export async function initAppConfig(): Promise<EnvironmentConfig> {
  // Hydrate remote resource overrides from native Preferences if available
  try {
    const [{ value: storedVer }, { value: storedRes }] = await Promise.all([
      Preferences.get({ key: STORAGE_KEY_RESOURCE_VERSION }),
      Preferences.get({ key: STORAGE_KEY_REMOTE_RESOURCES }),
    ]);
    if (storedVer && storedRes) {
      const parsedVer = Number(storedVer) || 0;
      if (parsedVer >= remoteResourceVersion) {
        remoteResourceVersion = parsedVer;
        remoteResources = JSON.parse(storedRes) as RemoteResourcesPayload;
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(STORAGE_KEY_RESOURCE_VERSION, String(parsedVer));
          localStorage.setItem(STORAGE_KEY_REMOTE_RESOURCES, storedRes);
        }
      }
    }
  } catch {
    // ignore preference parse errors
  }

  if (!ENABLE_BETA_CAPABILITIES) {
    activeConfig = ENVIRONMENTS.production;
    return activeConfig;
  }

  try {
    const { value: storedEnv } = await Preferences.get({ key: STORAGE_KEY_ENV });
    if (storedEnv && (storedEnv === 'staging' || storedEnv === 'production')) {
      activeConfig = ENVIRONMENTS[storedEnv];
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY_ENV, storedEnv);
      }
    } else {
      activeConfig = ENVIRONMENTS.production;
    }
  } catch (err) {
    console.warn('[configService] Failed to load preferences, using fallback:', err);
  }

  return activeConfig;
}

export function getCurrentConfig(): EnvironmentConfig {
  return activeConfig;
}

export function getCurrentEnvironment(): 'production' | 'staging' {
  return activeConfig.name;
}

export function getExSupabaseEndpoint(): string {
  const remoteHost = remoteResources.hosts?.[activeConfig.name];
  return remoteHost || activeConfig.apiHost;
}

export function getSupabaseUrl(): string {
  const remoteHost = remoteResources.hosts?.[activeConfig.name];
  return remoteHost || activeConfig.supabaseUrl;
}

export function getSupabaseAnonKey(): string {
  return activeConfig.anonKey;
}

export function isBetaMode(): boolean {
  return activeConfig.name === 'staging';
}

export function getRemoteResourceVersion(): number {
  return remoteResourceVersion;
}

export function getRemoteFlag<T = unknown>(key: string, fallback: T): T {
  if (remoteResources.flags && key in remoteResources.flags) {
    return remoteResources.flags[key] as T;
  }
  return fallback;
}

export async function applyRemoteResources(
  version: number,
  payload: RemoteResourcesPayload,
): Promise<boolean> {
  if (!version || version <= remoteResourceVersion || !payload || typeof payload !== 'object') {
    return false;
  }

  remoteResourceVersion = version;
  remoteResources = payload;

  const serialized = JSON.stringify(payload);
  try {
    await Promise.all([
      Preferences.set({ key: STORAGE_KEY_RESOURCE_VERSION, value: String(version) }),
      Preferences.set({ key: STORAGE_KEY_REMOTE_RESOURCES, value: serialized }),
    ]);
  } catch (err) {
    console.warn('[configService] Failed to persist remote resources:', err);
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY_RESOURCE_VERSION, String(version));
      localStorage.setItem(STORAGE_KEY_REMOTE_RESOURCES, serialized);
    }
  } catch {
    // ignore storage errors
  }

  return true;
}

export function getLabel(key: AppLabelKey | string, fallback?: string): string {
  if (remoteResources.labels && typeof remoteResources.labels[key] === 'string') {
    return remoteResources.labels[key];
  }
  return (DEFAULT_LABELS as Record<string, string>)[key] ?? fallback ?? '';
}

/**
 * Switch environment, persist across app restarts, clean cached tokens, and reload.
 */
export async function switchEnvironment(env: 'production' | 'staging'): Promise<void> {
  if (!ENABLE_BETA_CAPABILITIES && env !== 'production') {
    console.warn('[configService] Beta capabilities are disabled in this build.');
    return;
  }

  activeConfig = ENVIRONMENTS[env];

  try {
    await Preferences.set({ key: STORAGE_KEY_ENV, value: env });
  } catch (err) {
    console.error('[configService] Failed to write preference:', err);
  }

  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY_ENV, env);
      // Clean auth session tokens to avoid token mismatch between staging and production
      localStorage.removeItem('native_session');
      localStorage.removeItem('supabase.auth.token');
      Object.keys(localStorage).forEach((key) => {
        if (key.startsWith('supabase.auth.') || key.includes('sb-')) {
          localStorage.removeItem(key);
        }
      });
    }
  } catch {
    // ignore storage error
  }

  // Reload window to re-initialize all modules and connections cleanly
  if (typeof window !== 'undefined') {
    window.location.reload();
  }
}

export async function resetToProduction(): Promise<void> {
  await switchEnvironment('production');
}
