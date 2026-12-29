export const LOTUS_VIEWBOX_RADIUS = 18;

/**
 * Single source of truth for the Persepolis 8-Petal lotus geometry:
 * a 4-petal pointed lotus centered at (0, 0) within radius 18.
 * Interlacing this path at 0° and 45° creates the 8-petal rosette.
 */
export const LOTUS_PETAL_PATH =
  'M0 -18 C5.5 -9, 9 -5.5, 18 0 C9 5.5, 5.5 9, 0 18 C-5.5 9, -9 5.5, -18 0 C-9 -5.5, -5.5 -9, 0 -18 Z';

export const LOTUS_SOLAR_DOT_RADIUS = 2.5;
export const LOTUS_SOLAR_HALO_RADIUS = 4.6;

export interface BrandThemePalette {
  canvas: string;
  sky: string;
  skySoft: string;
  plum: string;
  surface: string;
  ink: string;
  muted: string;
  blush: string;
}

export interface BrandThemeConfig {
  dawn: BrandThemePalette;
  dusk: BrandThemePalette;
}

export interface RingLayout {
  text: string;
  fontSize: number;
  letterSpacing: string;
  textLength: number;
  lengthAdjust: 'spacing' | 'spacingAndGlyphs';
}

export const RING_RADIUS = 45;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * Computes evenly distributed 360° circular SVG textPath parameters for EN brand rings
 * so both short names ("Solstice Architects") and long studio names fill the bezel
 * uniformly without clipping or uneven tail gaps.
 */
export function computeEmblemRingLayout(rawName: string): RingLayout {
  const cleaned = rawName
    .trim()
    .toUpperCase()
    .replace(/·/gu, '•')
    .replace(/\s*•\s*$/u, '');
  const base = cleaned || 'SOLSTICE ARCHITECTS';

  const repeats = base.length <= 24 ? 2 : 1;
  const fullText = repeats === 2 ? `${base} • ${base} •` : `${base} •`;
  const charCount = fullText.length;

  const targetLength = Math.round(RING_CIRCUMFERENCE * 0.965); // ~273u on r=45
  const baseFontSize = 7.4;
  const estimatedNaturalWidth = charCount * baseFontSize * 0.82;

  if (estimatedNaturalWidth <= targetLength) {
    return {
      text: fullText,
      fontSize: baseFontSize,
      letterSpacing: '0em',
      textLength: targetLength,
      lengthAdjust: 'spacing',
    };
  }

  const scale = targetLength / estimatedNaturalWidth;
  const fontSize = Math.max(5.8, Math.min(baseFontSize, Number((baseFontSize * scale).toFixed(2))));
  const needsGlyphAdjust = charCount * fontSize * 0.72 > targetLength;

  return {
    text: fullText,
    fontSize,
    letterSpacing: '0em',
    textLength: targetLength,
    lengthAdjust: needsGlyphAdjust ? 'spacingAndGlyphs' : 'spacing',
  };
}

function renderLotusIconCore(options: {
  cx: number;
  cy: number;
  scale: number;
  primaryClass?: string;
  secondaryClass?: string;
  haloClass?: string;
  dotClass?: string;
  primaryColor?: string;
  secondaryColor?: string;
  haloColor?: string;
  dotColor?: string;
  strokeWidth?: number;
}): string {
  const {
    cx,
    cy,
    scale,
    primaryClass,
    secondaryClass,
    haloClass,
    dotClass,
    primaryColor,
    secondaryColor,
    haloColor,
    dotColor,
    strokeWidth = 0.9,
  } = options;

  const secondaryAttrs = secondaryClass
    ? `class="${secondaryClass}"`
    : `fill="${secondaryColor}" fill-opacity="0.34" stroke="${secondaryColor}" stroke-width="${strokeWidth}" stroke-linejoin="round"`;
  const primaryAttrs = primaryClass
    ? `class="${primaryClass}"`
    : `fill="${primaryColor}" fill-opacity="0.94" stroke="${primaryColor}" stroke-width="${strokeWidth * 0.6}" stroke-linejoin="round"`;
  const haloAttrs = haloClass ? `class="${haloClass}"` : `fill="${haloColor}"`;
  const dotAttrs = dotClass ? `class="${dotClass}"` : `fill="${dotColor}"`;

  return `<g transform="translate(${cx} ${cy}) scale(${scale.toFixed(4)})">
    <path d="${LOTUS_PETAL_PATH}" transform="rotate(45)" ${secondaryAttrs} />
    <path d="${LOTUS_PETAL_PATH}" ${primaryAttrs} />
    <circle cx="0" cy="0" r="${LOTUS_SOLAR_HALO_RADIUS}" ${haloAttrs} />
    <circle cx="0" cy="0" r="${LOTUS_SOLAR_DOT_RADIUS}" ${dotAttrs} />
  </g>`;
}

/**
 * Generates an OS light/dark adaptive SVG favicon synced to theme.json.
 * Preserves bold high-contrast filled Persepolis 8-Petal geometry for 16px legibility.
 */
export function renderAdaptiveFaviconSvg(theme: BrandThemeConfig): string {
  const lightBg = theme.dawn.plum;
  const lightPrimary = theme.dawn.canvas;
  const lightSecondary = theme.dawn.blush;
  const lightDot = theme.dawn.blush;

  const darkBg = theme.dusk.canvas;
  const darkBorder = theme.dusk.blush;
  const darkPrimary = theme.dusk.ink;
  const darkSecondary = theme.dusk.blush;
  const darkDot = theme.dusk.blush;

  const core = renderLotusIconCore({
    cx: 32,
    cy: 32,
    scale: 1.28,
    primaryClass: 'lotus-primary',
    secondaryClass: 'lotus-secondary',
    haloClass: 'lotus-halo',
    dotClass: 'lotus-dot',
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <style>
    .bg { fill: ${lightBg}; stroke: none; }
    .lotus-primary { fill: ${lightPrimary}; fill-opacity: 0.94; stroke: ${lightPrimary}; stroke-width: 0.5; stroke-linejoin: round; }
    .lotus-secondary { fill: ${lightSecondary}; fill-opacity: 0.36; stroke: ${lightSecondary}; stroke-width: 0.85; stroke-linejoin: round; }
    .lotus-halo { fill: ${lightBg}; }
    .lotus-dot { fill: ${lightDot}; }
    @media (prefers-color-scheme: dark) {
      .bg { fill: ${darkBg}; stroke: ${darkBorder}; stroke-opacity: 0.32; stroke-width: 1.5; }
      .lotus-primary { fill: ${darkPrimary}; stroke: ${darkPrimary}; }
      .lotus-secondary { fill: ${darkSecondary}; fill-opacity: 0.42; stroke: ${darkSecondary}; }
      .lotus-halo { fill: ${darkBg}; }
      .lotus-dot { fill: ${darkDot}; }
    }
  </style>
  <rect class="bg" x="1" y="1" width="62" height="62" rx="15" />
  ${core}
</svg>
`;
}

/**
 * Generates a rasterization-ready SVG for sharp (favicon.ico frames,
 * apple-touch-icon.png, standard & maskable PWA icons).
 */
export function renderRasterIconSvg(
  theme: BrandThemeConfig,
  options: {
    size: number;
    maskable?: boolean;
    rounded?: boolean;
  },
): string {
  const { size, maskable = false, rounded = false } = options;
  const bg = maskable ? theme.dusk.canvas : theme.dawn.plum;
  const primary = theme.dawn.canvas;
  const secondary = theme.dawn.blush;
  const dot = theme.dawn.blush;

  const diameterRatio = maskable ? 0.58 : 0.72;
  const scale = (size * diameterRatio) / (LOTUS_VIEWBOX_RADIUS * 2);
  const rx = rounded ? Math.round(size * 0.22) : 0;
  const rect =
    rx > 0
      ? `<rect width="${size}" height="${size}" rx="${rx}" fill="${bg}" />`
      : `<rect width="${size}" height="${size}" fill="${bg}" />`;

  const core = renderLotusIconCore({
    cx: size / 2,
    cy: size / 2,
    scale,
    primaryColor: primary,
    secondaryColor: secondary,
    haloColor: bg,
    dotColor: dot,
    strokeWidth: maskable ? 0.95 : 0.85,
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" fill="none">
  ${rect}
  ${core}
</svg>
`;
}
