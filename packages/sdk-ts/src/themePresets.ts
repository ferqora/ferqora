export type ThemePresetId = 'dawn' | 'atelier' | 'pulse' | 'botanica';

export interface StorefrontThemePresetSpec {
  readonly presetId: ThemePresetId;
  readonly themeId: string;
  readonly name: string;
  readonly shortName: string;
  readonly badge: string;
  readonly category: string;
  readonly description: string;
  readonly isDefault: boolean;
  readonly themeVersion: string;
  readonly swatches: readonly [string, string, string, string];
  readonly tokens: {
    readonly colors: {
      readonly bg_canvas: string;
      readonly bg_surface: string;
      readonly bg_surface_muted: string;
      readonly border_subtle: string;
      readonly text_primary: string;
      readonly text_secondary: string;
      readonly brand_primary: string;
      readonly brand_primary_hover: string;
      readonly text_on_brand: string;
      readonly accent_warm: string;
    };
    readonly typography: {
      readonly heading_font: string;
      readonly body_font: string;
      readonly mono_font: string;
    };
    readonly radii: {
      readonly card: string;
      readonly button: string;
      readonly input: string;
    };
  };
  readonly sections: {
    readonly announcement_bar: {
      readonly type: 'announcement_bar';
      readonly enabled: boolean;
      readonly text: string;
    };
    readonly hero: {
      readonly type: 'hero';
      readonly eyebrow: string;
      readonly heading: string;
      readonly subheading: string;
      readonly cta_label: string;
      readonly cta_href: string;
      readonly secondary_cta_label: string;
      readonly secondary_cta_href: string;
      readonly image_url: string;
    };
    readonly category_grid: {
      readonly type: 'category_grid';
      readonly heading: string;
      readonly subheading: string;
    };
    readonly featured_products: {
      readonly type: 'featured_products';
      readonly heading: string;
      readonly subheading: string;
      readonly limit: number;
    };
    readonly editorial_banner: {
      readonly type: 'editorial_banner';
      readonly eyebrow: string;
      readonly heading: string;
      readonly body: string;
      readonly cta_label: string;
      readonly cta_href: string;
      readonly image_url: string;
    };
    readonly rich_text: {
      readonly type: 'rich_text';
      readonly heading: string;
      readonly body: string;
    };
    readonly footer_links: {
      readonly type: 'footer_links';
      readonly tagline: string;
      readonly copyright: string;
    };
  };
  readonly layout: {
    readonly preset: ThemePresetId;
    readonly header_sticky: boolean;
    readonly header_style: 'minimal' | 'editorial' | 'compact' | 'organic';
    readonly hero_style: 'split' | 'lookbook' | 'dark-bento' | 'framed';
    readonly card_aspect: '4/5' | '3/4' | '1/1';
    readonly grid_columns_desktop: number;
  };
  readonly components: {
    readonly quick_add: boolean;
    readonly free_shipping_threshold_minor: number;
  };
  readonly heroAsset: {
    readonly asset_key: string;
    readonly url: string;
    readonly mime_type: 'image/webp';
    readonly alt_text: string;
  };
}

export const STOREFRONT_THEME_PRESETS: readonly StorefrontThemePresetSpec[] = [
  {
    presetId: 'dawn',
    themeId: 'ferqora-dawn',
    name: 'Dawn — Minimalist Commerce',
    shortName: 'Dawn',
    badge: 'Default',
    category: 'Minimalist & Flagship',
    description:
      'Minimalist editorial storefront. Pure white surfaces, 4:5 editorial product framing, crisp obsidian controls, and effortless navigation.',
    isDefault: true,
    themeVersion: '2.0.0',
    swatches: ['#FFFFFF', '#F6F6F4', '#121212', '#006B4F'],
    tokens: {
      colors: {
        bg_canvas: '#FFFFFF',
        bg_surface: '#FFFFFF',
        bg_surface_muted: '#F6F6F4',
        border_subtle: '#E8E8E5',
        text_primary: '#121212',
        text_secondary: '#52525B',
        brand_primary: '#121212',
        brand_primary_hover: '#2B2B2B',
        text_on_brand: '#FFFFFF',
        accent_warm: '#006B4F',
      },
      typography: {
        heading_font: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
        body_font: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
        mono_font: "JetBrains Mono, ui-monospace, monospace",
      },
      radii: {
        card: '8px',
        button: '6px',
        input: '6px',
      },
    },
    sections: {
      announcement_bar: {
        type: 'announcement_bar',
        enabled: true,
        text: 'Complimentary shipping on orders over $120 · Use code WELCOME15 for 15% off your first order',
      },
      hero: {
        type: 'hero',
        eyebrow: 'NEW SEASON · KOVA STUDIO',
        heading: 'Quiet objects crafted for intentional living.',
        subheading:
          'Minimalist workspace audio, hand-thrown stoneware, and instant digital editions backed by transparent pricing.',
        cta_label: 'Shop new arrivals',
        cta_href: '/products',
        secondary_cta_label: 'Explore collections',
        secondary_cta_href: '/categories/workspace-audio',
        image_url: '/assets/demo/hero-dawn.webp',
      },
      category_grid: {
        type: 'category_grid',
        heading: 'Shop by collection',
        subheading: 'Curated everyday objects designed to last.',
      },
      featured_products: {
        type: 'featured_products',
        heading: 'Featured essentials',
        subheading: 'Best-selling physical goods and instant digital releases.',
        limit: 8,
      },
      editorial_banner: {
        type: 'editorial_banner',
        eyebrow: 'CRAFTED TO ENDURE',
        heading: 'Honest materials, small-batch precision.',
        body: 'Every piece in our studio catalog is produced in numbered runs with recycled aluminum, kiln-fired clay, and vegetable-tanned leather.',
        cta_label: 'Browse full catalog',
        cta_href: '/products',
        image_url: '/assets/demo/editorial-studio.webp',
      },
      rich_text: {
        type: 'rich_text',
        heading: 'Designed for effortless commerce',
        body: 'Transparent server-verified pricing, instant digital fulfillment, and privacy-first guest checkout with zero forced accounts.',
      },
      footer_links: {
        type: 'footer_links',
        tagline: 'Thoughtfully engineered objects for calm workspaces and modern homes.',
        copyright: 'KOVA Studio & Goods',
      },
    },
    layout: {
      preset: 'dawn',
      header_sticky: true,
      header_style: 'minimal',
      hero_style: 'split',
      card_aspect: '4/5',
      grid_columns_desktop: 4,
    },
    components: {
      quick_add: true,
      free_shipping_threshold_minor: 12000,
    },
    heroAsset: {
      asset_key: 'hero',
      url: '/assets/demo/hero-dawn.webp',
      mime_type: 'image/webp',
      alt_text: 'KOVA Studio minimalist workspace and ceramic collection',
    },
  },
  {
    presetId: 'atelier',
    themeId: 'ferqora-atelier',
    name: 'Atelier — Luxury Editorial',
    shortName: 'Atelier',
    badge: 'Luxury',
    category: 'Luxury & High-Fashion',
    description:
      'Warm alabaster canvas, classical serif display typography, razor-sharp architectural lines, and 3:4 lookbook product presentation.',
    isDefault: false,
    themeVersion: '2.0.0',
    swatches: ['#FAF8F5', '#F2EDE6', '#1C1917', '#7C4D2B'],
    tokens: {
      colors: {
        bg_canvas: '#FAF8F5',
        bg_surface: '#FFFFFF',
        bg_surface_muted: '#F2EDE6',
        border_subtle: '#E6DFD5',
        text_primary: '#1C1917',
        text_secondary: '#57534E',
        brand_primary: '#7C4D2B',
        brand_primary_hover: '#5E381D',
        text_on_brand: '#FFFFFF',
        accent_warm: '#8A5A32',
      },
      typography: {
        heading_font: "Georgia, Iowan Old Style, Times New Roman, serif",
        body_font: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
        mono_font: "JetBrains Mono, ui-monospace, monospace",
      },
      radii: {
        card: '2px',
        button: '0px',
        input: '2px',
      },
    },
    sections: {
      announcement_bar: {
        type: 'announcement_bar',
        enabled: true,
        text: 'ATELIER EDITION · COMPLIMENTARY WHITE-GLOVE SHIPPING OVER $120 · CODE WELCOME15',
      },
      hero: {
        type: 'hero',
        eyebrow: 'AUTUMN — WINTER LOOKBOOK',
        heading: 'Timeless form, sculpted in stone and leather.',
        subheading:
          'Discover limited-run studio ceramics, full-grain leather goods, and architectural lighting tailored for quiet spaces.',
        cta_label: 'Explore the Lookbook',
        cta_href: '/products',
        secondary_cta_label: 'Ceramics & Living',
        secondary_cta_href: '/categories/ceramics-living',
        image_url: '/assets/demo/hero-atelier.webp',
      },
      category_grid: {
        type: 'category_grid',
        heading: 'Curated Departments',
        subheading: 'Numbered studio editions across living, carry, and scent.',
      },
      featured_products: {
        type: 'featured_products',
        heading: 'Signature Pieces',
        subheading: 'Selected objects from our current studio archive.',
        limit: 8,
      },
      editorial_banner: {
        type: 'editorial_banner',
        eyebrow: 'THE ATELIER JOURNAL',
        heading: 'Slow craftsmanship over seasonal excess.',
        body: 'Each ceramic vessel is glazed by hand and fired at 1,280 degrees for natural mineral variation that makes no two pieces identical.',
        cta_label: 'View Ceramics',
        cta_href: '/categories/ceramics-living',
        image_url: '/assets/demo/editorial-studio.webp',
      },
      rich_text: {
        type: 'rich_text',
        heading: 'Private Client Care',
        body: 'Transparent duties and taxes, complimentary gift packaging on physical parcels, and immediate digital archive delivery.',
      },
      footer_links: {
        type: 'footer_links',
        tagline: 'Architectural homeware, artisan ceramics, and heirloom leather goods.',
        copyright: 'KOVA Atelier',
      },
    },
    layout: {
      preset: 'atelier',
      header_sticky: true,
      header_style: 'editorial',
      hero_style: 'lookbook',
      card_aspect: '3/4',
      grid_columns_desktop: 4,
    },
    components: {
      quick_add: true,
      free_shipping_threshold_minor: 12000,
    },
    heroAsset: {
      asset_key: 'hero',
      url: '/assets/demo/hero-atelier.webp',
      mime_type: 'image/webp',
      alt_text: 'Warm architectural ceramic and leather studio arrangement',
    },
  },
  {
    presetId: 'pulse',
    themeId: 'ferqora-pulse',
    name: 'Pulse — Tech & Modern DTC',
    shortName: 'Pulse',
    badge: 'High-Conversion',
    category: 'Tech, Audio & Modern DTC',
    description:
      'High-contrast dark hero bento showcase, slate cards, electric cobalt CTAs, crisp 1:1 hardware framing, and rapid Quick Add.',
    isDefault: false,
    themeVersion: '2.0.0',
    swatches: ['#0B1220', '#F4F6F9', '#1D4ED8', '#0F766E'],
    tokens: {
      colors: {
        bg_canvas: '#F4F6F9',
        bg_surface: '#FFFFFF',
        bg_surface_muted: '#E9EEF5',
        border_subtle: '#DCE3EC',
        text_primary: '#0B1220',
        text_secondary: '#475569',
        brand_primary: '#1D4ED8',
        brand_primary_hover: '#1E40AF',
        text_on_brand: '#FFFFFF',
        accent_warm: '#0F766E',
      },
      typography: {
        heading_font: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
        body_font: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
        mono_font: "JetBrains Mono, ui-monospace, monospace",
      },
      radii: {
        card: '12px',
        button: '10px',
        input: '10px',
      },
    },
    sections: {
      announcement_bar: {
        type: 'announcement_bar',
        enabled: true,
        text: 'FLASH DROP · Save $20 on orders over $150 with code KOVA20 · Express Dispatch Available',
      },
      hero: {
        type: 'hero',
        eyebrow: 'SERIES 02 HARDWARE & AUDIO',
        heading: 'Precision-milled gear built for peak focus.',
        subheading:
          'CNC-anodized workspace hardware, studio-grade acoustic headphones, and modular carry systems engineered with zero compromise.',
        cta_label: 'Shop Hardware',
        cta_href: '/categories/workspace-audio',
        secondary_cta_label: 'View All Releases',
        secondary_cta_href: '/products',
        image_url: '/assets/demo/hero-pulse.webp',
      },
      category_grid: {
        type: 'category_grid',
        heading: 'Browse by System',
        subheading: 'Audio, lighting, tactile input, and everyday modular carry.',
      },
      featured_products: {
        type: 'featured_products',
        heading: 'Trending Hardware & Gear',
        subheading: 'In-stock units ready for same-day warehouse dispatch.',
        limit: 8,
      },
      editorial_banner: {
        type: 'editorial_banner',
        eyebrow: 'ENGINEERED FOR PERFORMANCE',
        heading: 'CNC aluminum meets acoustic perfection.',
        body: 'Tested across 10,000+ hours of studio use with modular replaceable components, USB-C fast charging, and instant digital documentation.',
        cta_label: 'Explore Workspace Tech',
        cta_href: '/categories/workspace-audio',
        image_url: '/assets/demo/editorial-studio.webp',
      },
      rich_text: {
        type: 'rich_text',
        heading: 'Built for high-velocity shoppers',
        body: 'Real-time warehouse inventory verification, instant digital downloads, and encrypted 1-page Stripe or manual checkout.',
      },
      footer_links: {
        type: 'footer_links',
        tagline: 'Precision workspace hardware, studio audio, and modular carry essentials.',
        copyright: 'KOVA Pulse Labs',
      },
    },
    layout: {
      preset: 'pulse',
      header_sticky: true,
      header_style: 'compact',
      hero_style: 'dark-bento',
      card_aspect: '1/1',
      grid_columns_desktop: 4,
    },
    components: {
      quick_add: true,
      free_shipping_threshold_minor: 12000,
    },
    heroAsset: {
      asset_key: 'hero',
      url: '/assets/demo/hero-pulse.webp',
      mime_type: 'image/webp',
      alt_text: 'Matte black studio headphones and anodized desk hardware',
    },
  },
  {
    presetId: 'botanica',
    themeId: 'ferqora-botanica',
    name: 'Botanica — Organic & Craft',
    shortName: 'Botanica',
    badge: 'Organic',
    category: 'Wellness, Coffee & Artisanal',
    description:
      'Soft sage-cream surfaces, deep forest moss controls, pill buttons, arched storytelling framing, and warm tactile warmth.',
    isDefault: false,
    themeVersion: '2.0.0',
    swatches: ['#F4F5F0', '#EAECE3', '#1E4D3B', '#A04A2B'],
    tokens: {
      colors: {
        bg_canvas: '#F4F5F0',
        bg_surface: '#FDFDFB',
        bg_surface_muted: '#EAECE3',
        border_subtle: '#DCE0D2',
        text_primary: '#1B2620',
        text_secondary: '#4B5A50',
        brand_primary: '#1E4D3B',
        brand_primary_hover: '#15382B',
        text_on_brand: '#FFFFFF',
        accent_warm: '#A04A2B',
      },
      typography: {
        heading_font: "Georgia, Inter, -apple-system, sans-serif",
        body_font: "Inter, -apple-system, BlinkMacSystemFont, sans-serif",
        mono_font: "JetBrains Mono, ui-monospace, monospace",
      },
      radii: {
        card: '16px',
        button: '9999px',
        input: '12px',
      },
    },
    sections: {
      announcement_bar: {
        type: 'announcement_bar',
        enabled: true,
        text: 'Small-batch botanical goods & pour-over rituals · Free shipping over $120 · Code WELCOME15',
      },
      hero: {
        type: 'hero',
        eyebrow: 'DAILY RITUALS · SMALL BATCH',
        heading: 'Grounded essentials for calm mornings.',
        subheading:
          'Botanical apothecary care, hand-poured hinoki candles, and artisanal coffee ware made with traceable natural ingredients.',
        cta_label: 'Explore Botanicals',
        cta_href: '/categories/botanical-wellness',
        secondary_cta_label: 'Shop All Goods',
        secondary_cta_href: '/products',
        image_url: '/assets/demo/hero-botanica.webp',
      },
      category_grid: {
        type: 'category_grid',
        heading: 'Ritual Collections',
        subheading: 'Objects that bring warmth and tactile calm to every room.',
      },
      featured_products: {
        type: 'featured_products',
        heading: 'Fresh from the Studio',
        subheading: 'Handcrafted in small batches for mindful daily use.',
        limit: 8,
      },
      editorial_banner: {
        type: 'editorial_banner',
        eyebrow: 'TRACEABLE & SUSTAINABLE',
        heading: 'Pure botanical extracts, zero synthetic fillers.',
        body: 'Our candles, washes, and ceramic vessels are crafted in partnership with independent family workshops using biodegradable packaging.',
        cta_label: 'Shop Wellness Objects',
        cta_href: '/categories/botanical-wellness',
        image_url: '/assets/demo/editorial-studio.webp',
      },
      rich_text: {
        type: 'rich_text',
        heading: 'Thoughtful fulfillment, honest pricing',
        body: 'Carbon-conscious regional shipping for parcels and instant paperless delivery for our digital studio guides.',
      },
      footer_links: {
        type: 'footer_links',
        tagline: 'Small-batch botanical wellness, stoneware coffee rituals, and mindful objects.',
        copyright: 'KOVA Botanica',
      },
    },
    layout: {
      preset: 'botanica',
      header_sticky: true,
      header_style: 'organic',
      hero_style: 'framed',
      card_aspect: '4/5',
      grid_columns_desktop: 4,
    },
    components: {
      quick_add: true,
      free_shipping_threshold_minor: 12000,
    },
    heroAsset: {
      asset_key: 'hero',
      url: '/assets/demo/hero-botanica.webp',
      mime_type: 'image/webp',
      alt_text: 'Botanical wellness bottles, soy candle, and handmade ceramics',
    },
  },
] as const;

export const DEFAULT_HOME_LAYOUT_SECTIONS: readonly {
  readonly id: string;
  readonly type:
    | 'hero'
    | 'category_grid'
    | 'featured_products'
    | 'editorial_banner'
    | 'rich_text';
  readonly label: string;
  readonly enabled: boolean;
}[] = [
  { id: 'sec-hero', type: 'hero', label: 'Hero Banner', enabled: true },
  { id: 'sec-categories', type: 'category_grid', label: 'Featured Collections', enabled: true },
  { id: 'sec-featured', type: 'featured_products', label: 'Featured Products Grid', enabled: true },
  { id: 'sec-editorial', type: 'editorial_banner', label: 'Editorial Story Banner', enabled: true },
  { id: 'sec-trust', type: 'rich_text', label: 'Brand Values & Guarantees', enabled: true },
] as const;

export function isThemePresetId(value: string | null | undefined): value is ThemePresetId {
  return value === 'dawn' || value === 'atelier' || value === 'pulse' || value === 'botanica';
}

export function getThemePreset(presetId?: string | null): StorefrontThemePresetSpec {
  const normalized = (presetId ?? '').trim().toLowerCase().replace(/^ferqora-/, '');
  return (
    STOREFRONT_THEME_PRESETS.find((p) => p.presetId === normalized || p.themeId === presetId) ??
    STOREFRONT_THEME_PRESETS[0]!
  );
}

export function buildThemeDraftPayloadFromPreset(
  preset: StorefrontThemePresetSpec,
  overrides?: {
    readonly brandPrimary?: string;
    readonly heroHeading?: string;
    readonly heroSubheading?: string;
    readonly heroCtaLabel?: string;
    readonly announcementText?: string;
    readonly announcementEnabled?: boolean;
  }
) {
  return {
    theme_id: preset.themeId,
    name: preset.name,
    theme_version: preset.themeVersion,
    compatibility_version: '^1.0.0',
    locale: 'en-US',
    config: {
      tokens: {
        ...preset.tokens,
        colors: {
          ...preset.tokens.colors,
          ...(overrides?.brandPrimary ? { brand_primary: overrides.brandPrimary } : {}),
        },
      },
      sections: {
        ...preset.sections,
        announcement_bar: {
          ...preset.sections.announcement_bar,
          ...(typeof overrides?.announcementEnabled === 'boolean'
            ? { enabled: overrides.announcementEnabled }
            : {}),
          ...(overrides?.announcementText ? { text: overrides.announcementText } : {}),
        },
        hero: {
          ...preset.sections.hero,
          ...(overrides?.heroHeading ? { heading: overrides.heroHeading } : {}),
          ...(overrides?.heroSubheading ? { subheading: overrides.heroSubheading } : {}),
          ...(overrides?.heroCtaLabel ? { cta_label: overrides.heroCtaLabel } : {}),
        },
      },
      layout: { ...preset.layout },
      navigation: { show_search: true },
      components: { ...preset.components },
      assets: [preset.heroAsset],
      responsive: { mobile_columns: 2, tablet_columns: 3, desktop_columns: 4 },
    },
  };
}
