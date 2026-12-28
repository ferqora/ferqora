export type CloudLaunchStage = 'coming_soon' | 'private_beta' | 'live';
export type WebLocale = 'en' | 'vi';

export interface VerifiedRepoMetrics {
  readonly rustWorkspaceCrates: number;
  readonly domainLibraryCrates: number;
  readonly binaryApps: number;
  readonly pgMigrations: number;
  readonly openApiPaths: number;
  readonly openApiOperations: number;
  readonly mcpTools: number;
  readonly rustMsrv: string;
  readonly unsafeBlocks: number;
  readonly license: 'Apache-2.0';
  readonly releaseTrack: string;
  readonly readP50Ms: string;
  readonly readP95Ms: string;
  readonly checkoutConfirmP50Ms: string;
  readonly checkoutConfirmP95Ms: string;
  readonly oversellsInContentionDrill: number;
}

/**
 * Single source of truth for site-wide runtime configuration and verified repository facts.
 * Every numeric metric in VERIFIED_METRICS is checked against the live repository by
 * `apps/web/test/repo-metrics-parity.test.mjs` (zero mock or invented metrics).
 */
export const SITE_CONFIG = {
  brandName: 'FERQORA',
  siteUrl: 'https://ferqora.app',
  githubUrl: 'https://github.com/ferqora/ferqora',
  githubDocsBase: 'https://github.com/ferqora/ferqora/blob/main',
  cloudLaunchStage: 'coming_soon' as CloudLaunchStage,
  cloudConsoleUrl: 'https://console.ferqora.app',
  demoStorefrontUrl:
    (typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        ?.VITE_DEMO_STOREFRONT_URL) ||
    'https://demo.ferqora.app',
  demoAdminUrl:
    (typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        ?.VITE_DEMO_ADMIN_URL) ||
    'https://demo.ferqora.app/admin',
  demoApiUrl:
    (typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        ?.VITE_DEMO_API_URL) ||
    'https://demo.ferqora.app/api/v1',
  waitlistEndpoint:
    (typeof import.meta !== 'undefined' &&
      (import.meta as unknown as { env?: Record<string, string | undefined> }).env
        ?.VITE_WAITLIST_ENDPOINT) ||
    '/api/waitlist',
  plannedCloudRegions: [
    { id: 'ap-southeast', label: 'ap-southeast (Singapore / VN-SEA)' },
    { id: 'us-east', label: 'us-east (Virginia, US)' },
    { id: 'eu-central', label: 'eu-central (Frankfurt, EU)' },
  ] as const,
} as const;

export const VERIFIED_METRICS: VerifiedRepoMetrics = {
  rustWorkspaceCrates: 23,
  domainLibraryCrates: 20,
  binaryApps: 3,
  pgMigrations: 33,
  openApiPaths: 302,
  openApiOperations: 383,
  mcpTools: 14,
  rustMsrv: '1.89.0',
  unsafeBlocks: 0,
  license: 'Apache-2.0',
  releaseTrack: 'v2.0.0-preview.1',
  readP50Ms: '15.15 ms',
  readP95Ms: '34.69 ms',
  checkoutConfirmP50Ms: '102.68 ms',
  checkoutConfirmP95Ms: '259.91 ms',
  oversellsInContentionDrill: 0,
};

export const ROUTE_SLUGS = [
  '/',
  '/demo',
  '/features',
  '/architecture',
  '/developers',
  '/solutions/vn-sea',
  '/solutions/enterprise',
  '/cloud',
  '/pricing',
  '/security',
  '/roadmap',
] as const;

export type CanonicalRoute = (typeof ROUTE_SLUGS)[number];

export function localizeRoute(route: CanonicalRoute | string, locale: WebLocale): string {
  const clean = route.startsWith('/') ? route : `/${route}`;
  const stripped = clean === '/vi' ? '/' : clean.replace(/^\/vi(?=\/|$)/, '') || '/';
  if (locale === 'en') {
    return stripped;
  }
  return stripped === '/' ? '/vi' : `/vi${stripped}`;
}

export function stripLocalePrefix(pathname: string): { locale: WebLocale; canonical: string } {
  const normalized = pathname.replace(/\/+$/, '') || '/';
  if (normalized === '/vi') {
    return { locale: 'vi', canonical: '/' };
  }
  if (normalized.startsWith('/vi/')) {
    return { locale: 'vi', canonical: normalized.slice(3) || '/' };
  }
  return { locale: 'en', canonical: normalized };
}
