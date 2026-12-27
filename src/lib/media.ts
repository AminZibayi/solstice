import type { ImageMetadata } from 'astro';

const imageModules = import.meta.glob<{ default: ImageMetadata }>(
  '/src/assets/images/*.{png,jpg,jpeg,webp,avif}',
  { eager: true },
);

const byFilename = new Map<string, ImageMetadata>();
const byBasename = new Map<string, ImageMetadata>();

for (const [fullPath, mod] of Object.entries(imageModules)) {
  const filename = fullPath.split('/').pop();
  if (!filename || !mod?.default) continue;
  const lower = filename.toLowerCase();
  byFilename.set(lower, mod.default);
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx > 0) {
    byBasename.set(lower.slice(0, dotIdx), mod.default);
  }
}

/**
 * Resolves an Astro ImageMetadata asset from a filename ("hero-dawn.png"),
 * full src path ("/src/assets/images/hero-dawn.png"), or stem ("hero-dawn").
 */
export function resolveImage(keyOrPath: string): ImageMetadata | undefined {
  if (!keyOrPath) return undefined;
  const cleaned = keyOrPath.trim().replace(/^\/+/, '');
  const filename = (cleaned.split('/').pop() ?? cleaned).toLowerCase();

  const direct = byFilename.get(filename);
  if (direct) return direct;

  const dotIdx = filename.lastIndexOf('.');
  const stem = dotIdx > 0 ? filename.slice(0, dotIdx) : filename;
  return byBasename.get(stem);
}

export function listAvailableImages(): string[] {
  return Array.from(byFilename.keys()).sort();
}
