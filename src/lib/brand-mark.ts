export const LOTUS_VIEWBOX_RADIUS = 18;

/**
 * Single source of truth for the Persepolis 8-Petal lotus geometry:
 * a 4-petal pointed lotus centered at (0, 0) within radius 18.
 * Interlacing this path at 0° and 45° creates the 8-petal rosette.
 */
export const LOTUS_PETAL_PATH =
  'M0 -18 C5.5 -9, 9 -5.5, 18 0 C9 5.5, 5.5 9, 0 18 C-5.5 9, -9 5.5, -18 0 C-9 -5.5, -5.5 -9, 0 -18 Z';

export const LOTUS_INNER_PATH =
  'M0 -10.5 C3 -5.25, 5.25 -3, 10.5 0 C5.25 3, 3 5.25, 0 10.5 C-3 5.25, -5.25 3, -10.5 0 C-5.25 -3, -3 -5.25, 0 -10.5 Z';

export const LOTUS_SOLAR_DOT_RADIUS = 2.6;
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
  textLength?: number;
}

const RING_RADIUS = 45.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

/**
 * Computes auto-fitting circular SVG textPath parameters for EN brand rings
 * so both short names ("Solstice Architects") and long studio names wrap
 * cleanly around the emblem perimeter without overlapping or clipping.
 */
export function computeEmblemRingLayout(rawName: string): RingLayout {
  const cleaned = rawName
    .trim()
    .toUpperCase()
    .replace(/\s*•\s*$/u, '');
  const base = cleaned || 'SOLSTICE ARCHITECTS';

  const repeats = base.length <= 24 ? 2 : 1;
  const fullText = repeats === 2 ? `${base} • ${base} •` : `${base} •`;
  const charCount = fullText.length;

  // Target comfortable average advance width of ~0.62em + tracking
  const baseFontSize = 8.4;
  const targetEmWidth = 0.72;
  const estimatedWidth = charCount * baseFontSize * targetEmWidth;

  if (estimatedWidth <= RING_CIRCUMFERENCE * 0.94) {
    return {
      text: fullText,
      fontSize: baseFontSize,
      letterSpacing: '0.16em',
    };
  }

  // Scale down font size proportionally while keeping legible bounds
  const scale = (RING_CIRCUMFERENCE * 0.93) / estimatedWidth;
  const fontSize = Math.max(5.8, Math.min(baseFontSize, Number((baseFontSize * scale).toFixed(2))));
  const letterSpacing = charCount > 44 ? '0.06em' : charCount > 34 ? '0.1em' : '0.13em';

  // Use textLength when a very long name would still risk touching its tail
  const adjustedEstimate = charCount * fontSize * (charCount > 44 ? 0.62 : 0.68);
  const textLength =
    adjustedEstimate > RING_CIRCUMFERENCE * 0.92
      ? Math.round(RING_CIRCUMFERENCE * 0.92)
      : undefined;

  return {
    text: fullText,
    fontSize,
    letterSpacing,
    ...(textLength ? { textLength } : {}),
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
 * Both light and dark modes share the Persepolis 8-Petal lotus geometry.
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

  // Fill ~72% of the 64x64 viewBox (radius 18 -> scale ~1.28)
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

  // Maskable icons keep the emblem comfortably within the W3C 80% safe zone (~60% total diameter)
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
