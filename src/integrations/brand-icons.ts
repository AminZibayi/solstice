import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AstroIntegration } from 'astro';
import {
  type BrandThemeConfig,
  renderAdaptiveFaviconSvg,
  renderRasterIconSvg,
} from '../lib/brand-mark.ts';

type SharpFn = (input?: Buffer | string) => {
  resize: (
    width: number,
    height: number,
  ) => {
    png: (options?: { compressionLevel?: number }) => { toBuffer: () => Promise<Buffer> };
  };
  png: (options?: { compressionLevel?: number }) => { toBuffer: () => Promise<Buffer> };
};

function loadSharp(): SharpFn {
  const req = createRequire(import.meta.url);
  try {
    return req('sharp') as SharpFn;
  } catch {
    // Resolve sharp through Astro's dependency tree under strict pnpm isolation
    const astroPkg = req.resolve('astro/package.json');
    const astroReq = createRequire(astroPkg);
    return astroReq('sharp') as SharpFn;
  }
}

/**
 * Encodes one or more PNG buffers into a standard multi-resolution Windows/browser ICO file.
 */
function encodePngIco(frames: Array<{ size: number; png: Buffer }>): Buffer {
  const headerSize = 6;
  const entrySize = 16;
  const header = Buffer.alloc(headerSize);
  header.writeUInt16LE(0, 0); // Reserved
  header.writeUInt16LE(1, 2); // Image type: 1 = icon
  header.writeUInt16LE(frames.length, 4);

  const entries: Buffer[] = [];
  let offset = headerSize + entrySize * frames.length;

  for (const frame of frames) {
    const entry = Buffer.alloc(entrySize);
    const dim = frame.size >= 256 ? 0 : frame.size;
    entry.writeUInt8(dim, 0); // Width
    entry.writeUInt8(dim, 1); // Height
    entry.writeUInt8(0, 2); // Palette color count
    entry.writeUInt8(0, 3); // Reserved
    entry.writeUInt16LE(1, 4); // Color planes
    entry.writeUInt16LE(32, 6); // Bits per pixel
    entry.writeUInt32LE(frame.png.length, 8); // Image byte size
    entry.writeUInt32LE(offset, 12); // Byte offset
    entries.push(entry);
    offset += frame.png.length;
  }

  return Buffer.concat([header, ...entries, ...frames.map((f) => f.png)]);
}

async function writeIfChanged(filePath: string, nextContent: Buffer | string): Promise<boolean> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const nextBuf = typeof nextContent === 'string' ? Buffer.from(nextContent, 'utf8') : nextContent;
  try {
    const current = await fs.readFile(filePath);
    if (current.equals(nextBuf)) return false;
  } catch {
    // File does not exist yet
  }
  await fs.writeFile(filePath, nextBuf);
  return true;
}

export async function generateBrandIcons(rootDir: string): Promise<void> {
  const themePath = path.join(rootDir, 'src/content/settings/theme.json');
  const publicDir = path.join(rootDir, 'public');
  const theme = JSON.parse(await fs.readFile(themePath, 'utf8')) as BrandThemeConfig;
  const sharp = loadSharp();

  // 1. OS light/dark adaptive favicon.svg
  const faviconSvg = renderAdaptiveFaviconSvg(theme);
  await writeIfChanged(path.join(publicDir, 'favicon.svg'), faviconSvg);

  // 2. Multi-resolution favicon.ico (16x16 + 32x32 PNG-in-ICO)
  const icoSizes = [16, 32] as const;
  const icoFrames = await Promise.all(
    icoSizes.map(async (size) => {
      const svg = renderRasterIconSvg(theme, { size: 64, rounded: true });
      const png = await sharp(Buffer.from(svg))
        .resize(size, size)
        .png({ compressionLevel: 9 })
        .toBuffer();
      return { size, png };
    }),
  );
  await writeIfChanged(path.join(publicDir, 'favicon.ico'), encodePngIco(icoFrames));

  // 3. Apple Touch Icon (180x180, full-bleed square)
  const appleSvg = renderRasterIconSvg(theme, { size: 180, maskable: false, rounded: false });
  const applePng = await sharp(Buffer.from(appleSvg)).png({ compressionLevel: 9 }).toBuffer();
  await writeIfChanged(path.join(publicDir, 'apple-touch-icon.png'), applePng);

  // 4. Standard & maskable PWA icons (192x192, 512x512)
  const pwaTargets = [
    { file: 'icons/icon-192.png', size: 192, maskable: false, rounded: true },
    { file: 'icons/icon-512.png', size: 512, maskable: false, rounded: true },
    { file: 'icons/icon-maskable-192.png', size: 192, maskable: true, rounded: false },
    { file: 'icons/icon-maskable-512.png', size: 512, maskable: true, rounded: false },
  ] as const;

  await Promise.all(
    pwaTargets.map(async ({ file, size, maskable, rounded }) => {
      const svg = renderRasterIconSvg(theme, { size, maskable, rounded });
      const png = await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toBuffer();
      await writeIfChanged(path.join(publicDir, file), png);
    }),
  );
}

export function brandIconsIntegration(): AstroIntegration {
  let rootDir = process.cwd();
  return {
    name: 'solstice-brand-icons',
    hooks: {
      'astro:config:setup': async ({ config }) => {
        rootDir = fileURLToPath(config.root);
        await generateBrandIcons(rootDir);
      },
      'astro:build:start': async () => {
        await generateBrandIcons(rootDir);
      },
    },
  };
}
