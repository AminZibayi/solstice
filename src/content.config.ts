import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const localizedString = z.object({
  en: z.string(),
  fa: z.string(),
});

const seoSchema = z.object({
  title: z.string(),
  description: z.string(),
});

const siteSettings = defineCollection({
  loader: glob({ pattern: 'site.json', base: './src/content/settings' }),
  schema: z.object({
    brand: z.object({
      en: z.object({
        name: z.string(),
        fullName: z.string(),
        tagline: z.string(),
      }),
      fa: z.object({
        name: z.string(),
        fullName: z.string(),
        tagline: z.string(),
      }),
    }),
    foundedYear: z.number(),
    region: localizedString,
    email: z.string(),
    phone: z.string(),
    whatsapp: z.string(),
    officeAddress: localizedString,
    coordinates: z.object({
      lat: z.number(),
      lng: z.number(),
    }),
    map: z
      .object({
        tileSource: z.enum(['openfreemap', 'pmtiles']).default('openfreemap'),
        pmtilesUrl: z.string().optional(),
        glyphsUrl: z.string().optional(),
        defaultZoom: z.number().min(2).max(20).optional(),
        bounds: z.preprocess(
          (val) =>
            val === null || val === '' || (Array.isArray(val) && val.length === 0)
              ? undefined
              : val,
          z.tuple([z.number(), z.number(), z.number(), z.number()]).optional(),
        ),
      })
      .optional(),
    license: localizedString,
    developer: localizedString,
    socials: z.array(
      z.object({
        label: z.string(),
        href: z.string(),
        handle: z.string().optional(),
      }),
    ),
    legal: z.array(
      z.object({
        label: z.union([z.string(), localizedString]),
        href: z.string(),
      }),
    ),
    contact: z.object({
      formProvider: z.enum(['generic', 'formspree', 'web3forms', 'webhook']),
      formEndpoint: z.string(),
      accessKey: z.string().optional(),
      demoMode: z.boolean(),
    }),
    seoDefaults: z.object({
      en: seoSchema,
      fa: seoSchema,
    }),
  }),
});

const paletteSchema = z.object({
  canvas: z.string(),
  sky: z.string(),
  skySoft: z.string(),
  plum: z.string(),
  surface: z.string(),
  ink: z.string(),
  muted: z.string(),
  blush: z.string(),
});

const themeSettings = defineCollection({
  loader: glob({ pattern: 'theme.json', base: './src/content/settings' }),
  schema: z.object({
    dawn: paletteSchema,
    dusk: paletteSchema,
    preloader: z.object({
      enabled: z.boolean(),
      durationMs: z.number(),
      skippable: z.boolean(),
    }),
    enableArchMotifs: z.boolean().default(true),
    customFonts: z
      .object({
        displayEn: z.string().optional(),
        bodyEn: z.string().optional(),
        accentEn: z.string().optional(),
        displayFa: z.string().optional(),
        bodyFa: z.string().optional(),
        accentFa: z.string().optional(),
      })
      .optional(),
  }),
});

const uiStrings = defineCollection({
  loader: glob({ pattern: '*.json', base: './src/content/settings/ui' }),
  schema: z.looseObject({
    id: z.string().optional(),
    locale: z.enum(['en', 'fa']),
    sundial: z
      .looseObject({
        scrollLabel: z.string(),
        topLabel: z.string(),
        scrubberLabel: z.string().optional(),
        scrubberHint: z.string().optional(),
        chapters: z.array(z.string()).optional(),
      })
      .optional(),
  }),
});

const pages = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/content/pages' }),
  schema: z.looseObject({
    locale: z.enum(['en', 'fa']),
    page: z.string(),
    seo: seoSchema,
  }),
});

const projects = defineCollection({
  loader: glob({
    pattern: '**/*.md',
    base: './src/content/projects',
    generateId: ({ entry }) => entry.replace(/\\/g, '/').replace(/\.md$/, ''),
  }),
  schema: z.object({
    locale: z.enum(['en', 'fa']),
    slug: z.string(),
    code: z.string(),
    title: z.string(),
    subtitle: z.string(),
    typology: z.enum([
      'courtyard-villa',
      'residential-block',
      'penthouse-duplex',
      'cultural-pavilion',
    ]),
    typologyLabel: z.string(),
    status: z.enum(['available', 'reserved', 'completed', 'in-progress']),
    statusLabel: z.string(),
    location: z.string(),
    year: z.number(),
    area: z.number(),
    terraceArea: z.number().optional(),
    gardenArea: z.number().optional(),
    bedrooms: z.number().optional(),
    floors: z.number(),
    client: z.string().optional(),
    featured: z.boolean().default(false),
    heroImage: z.string(),
    gallery: z.array(z.string()).default([]),
    floorPlanId: z.string().optional(),
    highlights: z.array(z.string()).default([]),
    specs: z
      .array(
        z.object({
          label: z.string(),
          value: z.string(),
        }),
      )
      .default([]),
    summary: z.string(),
  }),
});

const floorPlans = defineCollection({
  loader: glob({ pattern: '**/*.json', base: './src/content/floor-plans' }),
  schema: z.object({
    locale: z.enum(['en', 'fa']),
    planId: z.string(),
    title: z.string(),
    subtitle: z.string(),
    levelLabel: z.string(),
    totalArea: z.number(),
    svgPath: z.string(),
    compassDeg: z.number(),
    scaleLabel: z.string(),
    rooms: z.array(
      z.object({
        code: z.string(),
        name: z.string(),
        area: z.number(),
      }),
    ),
    hotspots: z.array(
      z.object({
        x: z.number(),
        y: z.number(),
        label: z.string(),
        projectSlug: z.string().optional(),
        detail: z.string(),
      }),
    ),
  }),
});

export const collections = {
  siteSettings,
  themeSettings,
  uiStrings,
  pages,
  projects,
  floorPlans,
};
