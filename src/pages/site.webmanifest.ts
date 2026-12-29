import { getEntry } from 'astro:content';
import type { APIRoute } from 'astro';
import { withBase } from '@/lib/i18n';

export const GET: APIRoute = async () => {
  const siteEntry = await getEntry('siteSettings', 'site');
  const themeEntry = await getEntry('themeSettings', 'theme');

  if (!siteEntry || !themeEntry) {
    throw new Error('Missing siteSettings or themeSettings entries for site.webmanifest');
  }

  const site = siteEntry.data;
  const theme = themeEntry.data;
  const rootUrl = withBase('/');

  const manifest = {
    id: rootUrl,
    name: site.brand.en.fullName,
    short_name: site.brand.en.name,
    description: site.seoDefaults.en.description,
    lang: 'en',
    start_url: rootUrl,
    scope: rootUrl,
    display: 'standalone',
    background_color: theme.dusk.canvas,
    theme_color: theme.dusk.canvas,
    icons: [
      {
        src: withBase('/icons/icon-192.png'),
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: withBase('/icons/icon-512.png'),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: withBase('/icons/icon-maskable-192.png'),
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: withBase('/icons/icon-maskable-512.png'),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
  };

  return new Response(JSON.stringify(manifest, null, 2), {
    headers: {
      'Content-Type': 'application/manifest+json; charset=utf-8',
    },
  });
};
