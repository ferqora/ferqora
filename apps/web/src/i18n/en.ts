export interface WebDictionary {
  readonly meta: {
    readonly siteTitle: string;
    readonly defaultDescription: string;
  };
  readonly nav: {
    readonly skipToContent: string;
    readonly platform: string;
    readonly developers: string;
    readonly solutions: string;
    readonly demo: string;
    readonly cloud: string;
    readonly soon: string;
    readonly pricing: string;
    readonly security: string;
    readonly roadmap: string;
    readonly github: string;
    readonly deployCta: string;
    readonly signInCloud: string;
    readonly platformItems: {
      readonly featuresTitle: string;
      readonly featuresDesc: string;
      readonly archTitle: string;
      readonly archDesc: string;
      readonly securityTitle: string;
      readonly securityDesc: string;
    };
    readonly developerItems: {
      readonly ecosystemTitle: string;
      readonly ecosystemDesc: string;
      readonly roadmapTitle: string;
      readonly roadmapDesc: string;
      readonly selfHostTitle: string;
      readonly selfHostDesc: string;
    };
    readonly solutionItems: {
      readonly vnSeaTitle: string;
      readonly vnSeaDesc: string;
      readonly enterpriseTitle: string;
      readonly enterpriseDesc: string;
    };
  };
  readonly common: {
    readonly comingSoon: string;
    readonly apacheOpenSource: string;
    readonly selfHostedAvailable: string;
    readonly copy: string;
    readonly copied: string;
    readonly viewOnGithub: string;
    readonly viewDemo: string;
    readonly joinWaitlist: string;
    readonly exploreModules: string;
    readonly exploreArchitecture: string;
    readonly exploreCloud: string;
    readonly viewPricing: string;
    readonly zeroGmvFee: string;
    readonly learnMore: string;
  };
  readonly home: {
    readonly announcement: string;
    readonly heroTitle: string;
    readonly heroTitleAccent: string;
    readonly heroLead: string;
    readonly heroPrimaryCta: string;
    readonly heroSecondaryCta: string;
    readonly heroCaption: string;
    readonly proof: {
      readonly cratesLabel: string;
      readonly cratesSub: string;
      readonly apiLabel: string;
      readonly apiSub: string;
      readonly latencyLabel: string;
      readonly latencySub: string;
      readonly licenseLabel: string;
      readonly licenseSub: string;
    };
    readonly modulesEyebrow: string;
    readonly modulesTitle: string;
    readonly modulesLead: string;
    readonly modulesCta: string;
    readonly devEyebrow: string;
    readonly devTitle: string;
    readonly devLead: string;
    readonly devBullets: readonly string[];
    readonly devCta: string;
    readonly regionalEyebrow: string;
    readonly regionalTitle: string;
    readonly regionalLead: string;
    readonly globalCardTitle: string;
    readonly globalCardBullets: readonly string[];
    readonly vnSeaCardTitle: string;
    readonly vnSeaCardBullets: readonly string[];
    readonly selfHostEyebrow: string;
    readonly selfHostTitle: string;
    readonly selfHostLead: string;
    readonly selfHostSteps: readonly { readonly step: string; readonly title: string; readonly detail: string; readonly cmd: string }[];
    readonly cloudEyebrow: string;
    readonly cloudTitle: string;
    readonly cloudLead: string;
    readonly cloudPillars: readonly { readonly title: string; readonly desc: string }[];
    readonly compareEyebrow: string;
    readonly compareTitle: string;
    readonly compareLead: string;
    readonly finalTitle: string;
    readonly finalLead: string;
  };
  readonly waitlist: {
    readonly badge: string;
    readonly heading: string;
    readonly subheading: string;
    readonly emailLabel: string;
    readonly emailPlaceholder: string;
    readonly companyLabel: string;
    readonly companyPlaceholder: string;
    readonly regionLabel: string;
    readonly tierLabel: string;
    readonly submitBtn: string;
    readonly submittingBtn: string;
    readonly privacyNote: string;
    readonly successCreated: string;
    readonly successExisting: string;
    readonly refPrefix: string;
    readonly errorInvalidEmail: string;
    readonly errorNetwork: string;
  };
  readonly footer: {
    readonly tagline: string;
    readonly productHeading: string;
    readonly developersHeading: string;
    readonly cloudHeading: string;
    readonly communityHeading: string;
    readonly copyright: string;
    readonly previewDisclaimer: string;
  };
}

export const EN_DICT: WebDictionary = {
  meta: {
    siteTitle: 'FERQORA: Open-Source Rust Commerce Engine',
    defaultDescription:
      'Effortless to launch. Engineered for scale. Built with Rust. Apache-2.0 open-source commerce engine on PostgreSQL 16 with integer financial precision and zero GMV tax.',
  },
  nav: {
    skipToContent: 'Skip to main content',
    platform: 'Platform',
    developers: 'Developers',
    solutions: 'Solutions',
    demo: 'Live Demo',
    cloud: 'Cloud',
    soon: 'Soon',
    pricing: 'Pricing',
    security: 'Security',
    roadmap: 'Roadmap',
    github: 'GitHub',
    deployCta: 'Deploy Self-Hosted',
    signInCloud: 'Cloud Console',
    platformItems: {
      featuresTitle: 'Commerce Modules',
      featuresDesc: '20 Rust domain crates covering catalog, inventory, checkout, payments, B2B, and POS.',
      archTitle: 'Rust Core Architecture',
      archDesc: 'Acyclic L0–L4 DAG, i64 integer money, deterministic locking, and PG16 benchmarks.',
      securityTitle: 'Security & Trust Center',
      securityDesc: '0 unsafe blocks, FQMF2 AEAD encryption, PCI SAQ A boundary, and DR drills.',
    },
    developerItems: {
      ecosystemTitle: 'APIs, SDKs, MCP & WASM',
      ecosystemDesc: '383 OpenAPI 3.1 ops, GraphQL v2, typed TS SDKs, 14-tool MCP server, and WASM hooks.',
      roadmapTitle: 'Roadmap & LTS Lifecycle',
      roadmapDesc: '5-Wave production roadmap, release status, and 12-month API deprecation guarantee.',
      selfHostTitle: 'Self-Hosted Quickstart',
      selfHostDesc: 'Portable Docker Compose, immutable Alpine mirror, and AEAD encrypted backups.',
    },
    solutionItems: {
      vnSeaTitle: 'Vietnam & SEA Commerce',
      vnSeaDesc: 'VND 0-decimal, VietQR/VNPay/MoMo/ZaloPay, GHN/GHTK, COD risk, Decree 70 & Shopee/TikTok.',
      enterpriseTitle: 'Enterprise B2B & Omnichannel',
      enterpriseDesc: 'B2B Organizations, Net terms, Quotes, Bundles, POS offline sync, SSO/SCIM & Peppol.',
    },
  },
  common: {
    comingSoon: 'Coming Soon',
    apacheOpenSource: 'Apache-2.0 Open Source',
    selfHostedAvailable: 'Self-Hosted Available Now',
    copy: 'Copy',
    copied: 'Copied',
    viewOnGithub: 'View on GitHub',
    viewDemo: 'View Live Demo',
    joinWaitlist: 'Join Cloud Waitlist',
    exploreModules: 'Explore All Modules',
    exploreArchitecture: 'Inspect Architecture',
    exploreCloud: 'Preview FERQORA Cloud',
    viewPricing: 'Compare Plans',
    zeroGmvFee: '0% GMV Tax',
    learnMore: 'Learn more',
  },
  home: {
    announcement: 'v2.0.0-preview.1 · Apache-2.0 Open Core · FERQORA Cloud Coming Soon',
    heroTitle: 'Effortless to launch. Engineered for scale.',
    heroTitleAccent: 'Built with Rust.',
    heroLead:
      'An open-source, financially rigorous commerce engine built on Rust and PostgreSQL 16. Self-host the complete platform today with zero GMV tax, spanning global enterprise B2B and native Vietnam/SEA workflows.',
    heroPrimaryCta: 'Start Self-Hosting',
    heroSecondaryCta: 'FERQORA Cloud (Soon)',
    heroCaption: 'Source-only Engineering Preview · Zero mandatory cloud phone-home · MSRV 1.89.0',
    proof: {
      cratesLabel: 'Rust Workspace Crates',
      cratesSub: '0 unsafe blocks · Acyclic L0–L4 DAG',
      apiLabel: 'OpenAPI 3.1 Operations',
      apiSub: '302 paths · 100% Axum + TS SDK parity',
      latencyLabel: 'Catalog Read p95 (PG16)',
      latencySub: '259.91 ms checkout confirm · 0 oversells',
      licenseLabel: 'Open-Source License',
      licenseSub: '0% GMV tax · 33 reversible PG16 migrations',
    },
    modulesEyebrow: 'MODULAR COMMERCE ENGINE',
    modulesTitle: 'Every commerce primitive in one clean-room Rust core.',
    modulesLead:
      'No crippled community edition. Catalog, composite bundles, multi-warehouse inventory, server-authoritative checkout, Admin SPA, and SSR Storefront ship out of the box.',
    modulesCta: 'Explore all 16 core domains',
    devEyebrow: 'DEVELOPER-FIRST BY DESIGN',
    devTitle: 'Typed contracts, AI MCP tools, and sandboxed WASM hooks.',
    devLead:
      'Build storefronts, ERP syncs, or AI store operators on top of deterministic REST and GraphQL v2 contracts without fighting fragile plugin monkey-patches.',
    devBullets: [
      'Official @ferqora/sdk, @ferqora/ui, @ferqora/theme-sdk, and @ferqora/extension-sdk',
      '14-tool @ferqora/mcp-server (stdio JSON-RPC 2.0) enforcing live staff RBAC',
      'Pure-Rust fuel-bounded WASM policy sandbox with zero unsafe code or WASI escapes',
      'Financial-reconciled legacy CSV & ERP data migrator (ferqora migrate-import)',
    ],
    devCta: 'Explore Developer Ecosystem',
    regionalEyebrow: 'GLOBAL ENTERPRISE × VIETNAM & SEA NATIVE',
    regionalTitle: 'Architected for US/EU compliance and Southeast Asian reality.',
    regionalLead:
      'Most open-source commerce stacks treat Vietnam and SEA as an afterthought. FERQORA implements ISO 4217 0/2/3-decimal currencies, regional QR payments, COD logistics, and statutory e-invoicing at the core.',
    globalCardTitle: 'Global & Enterprise B2B (US / EU / UK)',
    globalCardBullets: [
      'Stripe PaymentIntents (3DS2/SCA) with strict PCI DSS SAQ A boundary',
      'B2B Organizations, Net 15/30/60 credit terms, contract price lists & Quotes',
      'OIDC/SAML SSO with RFC 7636 PKCE and instant SCIM session revocation',
      'EU Peppol UBL 2.1 e-invoicing, GDPR erasure & SIEM FQMF2 NDJSON export',
    ],
    vnSeaCardTitle: 'Vietnam & SEA Production Suite',
    vnSeaCardBullets: [
      'VND 0-decimal exact accounting + VietQR, SEA QR, VNPay, MoMo & ZaloPay',
      'GHN, GHTK & Viettel Post live connectors with thermal K80/A5/A6 labels',
      'COD reconciliation batches, customer refusal risk scoring & Zalo ZNS alerts',
      'VN Decree 70/2025 e-invoicing (MISA/Viettel/VNPT) & Shopee/TikTok/Lazada sync',
    ],
    selfHostEyebrow: 'SELF-HOST IN MINUTES',
    selfHostTitle: 'Own your stack, your database, and your margin.',
    selfHostLead:
      'Deploy a single Rust API binary, Rust background worker, PostgreSQL 16, Admin SPA, and SSR Storefront on any VPS or Kubernetes cluster, with reproducible Alpine mirrors and AEAD backups.',
    selfHostSteps: [
      {
        step: '01',
        title: 'Clone & boot quickstart stack',
        detail: 'Start PostgreSQL 16, Rust API, Worker, Admin, and SSR Storefront locally or on a VPS.',
        cmd: 'git clone https://github.com/ferqora/ferqora.git && cd ferqora && docker compose -f docker-compose.quickstart.yml up -d',
      },
      {
        step: '02',
        title: 'Apply deterministic migrations (v1..v32)',
        detail: 'Run paired up/down SQLx migrations and verify schema health with the built-in CLI doctor.',
        cmd: 'cargo run --locked --bin ferqora -- migrate && cargo run --locked --bin ferqora -- doctor',
      },
      {
        step: '03',
        title: 'Bootstrap Owner MFA & 6-Step Wizard',
        detail: 'Create an Argon2id + TOTP MFA owner account and complete store readiness in under 25 minutes.',
        cmd: 'cargo run --locked --bin ferqora -- bootstrap-admin --store-slug flagship --store-name "Flagship" --email owner@example.com --full-name "Owner"',
      },
    ],
    cloudEyebrow: 'FERQORA CLOUD · COMING SOON',
    cloudTitle: 'Managed per-tenant cells: zero lock-in, zero GMV tax.',
    cloudLead:
      'Commercial hosting is not active yet while external legal, DPA, and PCI QSA gates (M4.5) are finalized. Join the early access waitlist to reserve a region cell when private beta opens.',
    cloudPillars: [
      {
        title: 'Per-Tenant Isolated Cells',
        desc: 'Dedicated PostgreSQL 16, KMS master key, and R2 prefix per merchant across us-east, eu-central, and ap-southeast.',
      },
      {
        title: 'Control-Plane Outage Survival',
        desc: 'Merchant data planes keep taking orders even if the cloud control plane is offline.',
      },
      {
        title: '1-Click Community Exit',
        desc: 'Export a SHA-256 checksummed self-hosted bundle anytime with ferqora cloud exit-export.',
      },
    ],
    compareEyebrow: 'TRANSPARENT OPEN-CORE MODEL',
    compareTitle: 'Self-host free forever. Upgrade to Cloud only for managed ops.',
    compareLead:
      'FERQORA never paywalls core commerce features behind enterprise licenses. You choose between operating your own infrastructure today or managed Cloud cells when launched.',
    finalTitle: 'Build your commerce stack on Rust.',
    finalLead:
      'Inspect the source, run the 32 PostgreSQL migrations, or reserve your spot for FERQORA Cloud.',
  },
  waitlist: {
    badge: 'CLOUD EARLY ACCESS · COMING SOON',
    heading: 'Reserve your FERQORA Cloud waitlist spot',
    subheading:
      'Commercial SaaS hosting is currently in preparation (external M4.5 legal/QSA gates pending). Register your email to be notified first when Private Beta cells open.',
    emailLabel: 'Work email',
    emailPlaceholder: 'founder@company.com',
    companyLabel: 'Store or organization',
    companyPlaceholder: 'Atelier Commerce Co.',
    regionLabel: 'Preferred cell region',
    tierLabel: 'Expected tier',
    submitBtn: 'Join Cloud Waitlist',
    submittingBtn: 'Submitting...',
    privacyNote:
      'Used exclusively to notify you about FERQORA Cloud Private Beta availability. Zero spam; no payment details requested.',
    successCreated: 'Registration recorded. You are on the FERQORA Cloud early access waitlist.',
    successExisting: 'This email is already registered on the FERQORA Cloud waitlist.',
    refPrefix: 'Reference ID:',
    errorInvalidEmail: 'Please enter a valid work email address.',
    errorNetwork: 'Unable to reach the waitlist service right now. Please try again shortly.',
  },
  footer: {
    tagline:
      'Open-source Rust commerce engine built on PostgreSQL 16. Financially rigorous, self-hostable today, Cloud-ready tomorrow.',
    productHeading: 'Platform',
    developersHeading: 'Developers',
    cloudHeading: 'Cloud & Trust',
    communityHeading: 'Community',
    copyright: 'FERQORA Open Commerce. Licensed under Apache-2.0.',
    previewDisclaimer:
      'FERQORA Core is available as source-only Engineering Preview (v2.0.0-preview.1). FERQORA Cloud commercial hosting is Coming Soon.',
  },
};
