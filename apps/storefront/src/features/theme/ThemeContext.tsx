import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  DEFAULT_HOME_LAYOUT_SECTIONS,
  isThemePresetId,
  type Category,
  type FerqoraClient,
  type ThemeConfiguration,
  type ThemePresetId,
} from '@ferqora/sdk';
import {
  loadStorefrontConfig,
  readSyncStorefrontConfig,
  type StorefrontRuntimeConfig,
} from '../../lib/config';
import { createStorefrontClient } from '../../lib/sdk';
import {
  applyThemeCssVariables,
  resolvePresetTokens,
  resolveSafeTheme,
  SYSTEM_DEFAULT_THEME,
  type ResolvedThemeTokens,
} from './themeTokens';

interface CachedThemeEnvelope {
  readonly etag: string;
  readonly theme: ThemeConfiguration;
}

export interface StorefrontSectionBlock {
  readonly id: string;
  readonly type: string;
  readonly enabled: boolean;
}

interface StorefrontContextValue {
  readonly config: StorefrontRuntimeConfig;
  readonly configReady: boolean;
  readonly client: FerqoraClient;
  readonly theme: ResolvedThemeTokens;
  readonly homeSections: readonly StorefrontSectionBlock[];
  readonly categories: readonly Category[];
  readonly themeLoading: boolean;
  readonly themeFallbackUsed: boolean;
  readonly previewPreset: ThemePresetId | null;
  readonly setPreviewPreset: (preset: ThemePresetId | null) => void;
  readonly refreshTheme: () => Promise<void>;
}

const StorefrontContext = createContext<StorefrontContextValue | null>(null);

function readInitialPreviewPreset(): ThemePresetId | null {
  if (typeof window === 'undefined') return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('preview_theme');
    if (isThemePresetId(raw)) {
      return raw;
    }
  } catch {
    // Ignore malformed search strings
  }
  return null;
}

function themeCacheKey(config: StorefrontRuntimeConfig): string {
  const prefix = config.publishableKey.slice(0, 12) || 'anon';
  return `ferqora:sf:theme:${prefix}:${config.defaultLocale}`;
}

function readCachedTheme(config: StorefrontRuntimeConfig): CachedThemeEnvelope | null {
  try {
    const raw = sessionStorage.getItem(themeCacheKey(config));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedThemeEnvelope>;
    if (typeof parsed.etag === 'string' && parsed.theme && typeof parsed.theme === 'object') {
      return { etag: parsed.etag, theme: parsed.theme };
    }
  } catch {
    // Ignore storage failures in restricted browsing modes.
  }
  return null;
}

function writeCachedTheme(config: StorefrontRuntimeConfig, envelope: CachedThemeEnvelope): void {
  try {
    sessionStorage.setItem(themeCacheKey(config), JSON.stringify(envelope));
  } catch {
    // Ignore quota or privacy mode errors.
  }
}

export function StorefrontProvider({
  children,
  initialConfig,
  clientOverride,
}: {
  readonly children: React.ReactNode;
  readonly initialConfig?: StorefrontRuntimeConfig;
  readonly clientOverride?: FerqoraClient;
}): React.JSX.Element {
  const [config, setConfig] = useState<StorefrontRuntimeConfig>(
    () => initialConfig ?? readSyncStorefrontConfig()
  );
  const [configReady, setConfigReady] = useState<boolean>(
    () => Boolean(initialConfig || clientOverride || readSyncStorefrontConfig().publishableKey)
  );
  const [serverTheme, setServerTheme] = useState<ResolvedThemeTokens>(() => ({
    ...SYSTEM_DEFAULT_THEME,
    brandName: (initialConfig ?? readSyncStorefrontConfig()).storeName,
  }));
  const [previewPreset, setPreviewPresetState] = useState<ThemePresetId | null>(() =>
    readInitialPreviewPreset()
  );
  const [homeSections, setHomeSections] = useState<readonly StorefrontSectionBlock[]>(
    DEFAULT_HOME_LAYOUT_SECTIONS
  );
  const [categories, setCategories] = useState<readonly Category[]>([]);
  const [themeLoading, setThemeLoading] = useState<boolean>(true);
  const [themeFallbackUsed, setThemeFallbackUsed] = useState<boolean>(false);

  const setPreviewPreset = useCallback((next: ThemePresetId | null) => {
    setPreviewPresetState(next);
    if (typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        if (next) {
          url.searchParams.set('preview_theme', next);
        } else {
          url.searchParams.delete('preview_theme');
        }
        window.history.replaceState({}, '', url.toString());
      } catch {
        // Ignore history mutation errors in sandboxed frames
      }
    }
  }, []);

  useEffect(() => {
    if (initialConfig || clientOverride) {
      setConfigReady(true);
      return;
    }
    let active = true;
    void loadStorefrontConfig().then((loaded) => {
      if (!active) return;
      setConfig(loaded);
      setConfigReady(true);
    });
    return () => {
      active = false;
    };
  }, [initialConfig, clientOverride]);

  const client = useMemo(
    () => clientOverride ?? createStorefrontClient(config),
    [clientOverride, config]
  );

  const refreshTheme = useCallback(async () => {
    if (!configReady) return;
    if (!clientOverride && !config.publishableKey) {
      const fallback = resolveSafeTheme(null, config.storeName);
      setServerTheme(fallback);
      setThemeFallbackUsed(true);
      setThemeLoading(false);
      return;
    }

    setThemeLoading(true);
    const cached = readCachedTheme(config);
    try {
      const layoutPromise =
        typeof client.getStorefrontThemeLayout === 'function'
          ? client.getStorefrontThemeLayout('home')
          : Promise.reject(new Error('no layout endpoint'));

      const [themeResult, catResult, layoutResult] = await Promise.allSettled([
        client.storefrontGetActiveThemeWithCache({
          locale: config.defaultLocale,
          ifNoneMatch: cached?.etag,
        }),
        client.listCategories({ limit: 50 }),
        layoutPromise,
      ]);

      if (themeResult.status === 'fulfilled') {
        const res = themeResult.value;
        if (res.notModified && cached) {
          const resolved = resolveSafeTheme(cached.theme, config.storeName);
          setServerTheme(resolved);
          setThemeFallbackUsed(resolved.isSystemDefault);
        } else if (!res.notModified) {
          const resolved = resolveSafeTheme(res.theme, config.storeName);
          setServerTheme(resolved);
          setThemeFallbackUsed(resolved.isSystemDefault);
          if (res.etag) {
            writeCachedTheme(config, { etag: res.etag, theme: res.theme });
          }
        }
      } else {
        const fallback = resolveSafeTheme(cached?.theme ?? null, config.storeName);
        setServerTheme(fallback);
        setThemeFallbackUsed(true);
      }

      if (catResult.status === 'fulfilled') {
        setCategories(catResult.value.items);
      }

      if (
        layoutResult.status === 'fulfilled' &&
        Array.isArray(layoutResult.value.sections) &&
        layoutResult.value.sections.length > 0
      ) {
        const normalized = layoutResult.value.sections
          .map((sec, idx) => ({
            id: typeof sec.id === 'string' ? sec.id : `sec-${idx}`,
            type: typeof sec.type === 'string' ? sec.type : 'rich_text',
            enabled: typeof sec.enabled === 'boolean' ? sec.enabled : true,
          }))
          .filter((s) => s.enabled);
        if (normalized.length > 0) {
          setHomeSections(normalized);
        }
      }
    } finally {
      setThemeLoading(false);
    }
  }, [client, clientOverride, config, configReady]);

  useEffect(() => {
    void refreshTheme();
  }, [refreshTheme]);

  const effectiveTheme = useMemo<ResolvedThemeTokens>(() => {
    if (!previewPreset) return serverTheme;
    return resolvePresetTokens(previewPreset, serverTheme.brandName || config.storeName);
  }, [config.storeName, previewPreset, serverTheme]);

  useEffect(() => {
    applyThemeCssVariables(effectiveTheme);
  }, [effectiveTheme]);

  const value = useMemo<StorefrontContextValue>(
    () => ({
      config,
      configReady,
      client,
      theme: effectiveTheme,
      homeSections,
      categories,
      themeLoading,
      themeFallbackUsed,
      previewPreset,
      setPreviewPreset,
      refreshTheme,
    }),
    [
      config,
      configReady,
      client,
      effectiveTheme,
      homeSections,
      categories,
      themeLoading,
      themeFallbackUsed,
      previewPreset,
      setPreviewPreset,
      refreshTheme,
    ]
  );

  return <StorefrontContext.Provider value={value}>{children}</StorefrontContext.Provider>;
}

export function useStorefront(): StorefrontContextValue {
  const ctx = useContext(StorefrontContext);
  if (!ctx) {
    throw new Error('useStorefront must be used inside <StorefrontProvider>');
  }
  return ctx;
}
