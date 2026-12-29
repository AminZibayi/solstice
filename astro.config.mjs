import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig, sharpImageService } from 'astro/config';
import { brandIconsIntegration } from './src/integrations/brand-icons.ts';

const site = process.env.SITE_URL || 'https://aminzibayi.github.io';
const base = process.env.BASE_PATH || '/';

export default defineConfig({
  site,
  base,
  trailingSlash: 'ignore',
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },
  build: {
    inlineStylesheets: 'auto',
  },
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'fa'],
    routing: {
      prefixDefaultLocale: false,
    },
  },
  image: {
    service: sharpImageService(),
  },
  integrations: [
    brandIconsIntegration(),
    sitemap({
      filter: (page) => !page.includes('/admin/'),
      i18n: {
        defaultLocale: 'en',
        locales: {
          en: 'en',
          fa: 'fa',
        },
      },
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
    build: {
      target: 'es2022',
    },
  },
});
