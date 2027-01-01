import type {
  DataDrivenPropertyValueSpecification,
  ExpressionSpecification,
  FilterSpecification,
  LayerSpecification,
  StyleSpecification,
} from 'maplibre-gl';
import type { Locale } from './i18n';

export const OPENFREEMAP_PLANET_URL = 'https://tiles.openfreemap.org/planet';
export const OPENFREEMAP_GLYPHS_URL = 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';

export type MapThemeMode = 'dawn' | 'dusk';
export type MapTileSource = 'openfreemap' | 'pmtiles';

export interface ThemePalette {
  canvas: string;
  sky: string;
  skySoft: string;
  plum: string;
  surface: string;
  ink: string;
  muted: string;
  blush: string;
}

export interface MapSourceConfig {
  tileSource: MapTileSource;
  pmtilesUrl?: string;
  glyphsUrl?: string;
  attribution?: string;
}

export interface StudioMapStyleOptions {
  palette: ThemePalette;
  themeMode: MapThemeMode;
  locale: Locale;
  center: { lat: number; lng: number };
  source: MapSourceConfig;
}

export interface ExternalMapLink {
  id: 'google' | 'apple' | 'neshan';
  label: string;
  href: string;
}

export interface SmartDirectionsLinks {
  google: string;
  apple: string;
  geo: string;
  neshan: string;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

function parseHex(hex: string): Rgb {
  const clean = hex.trim().replace(/^#/, '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  const value = Number.parseInt(full, 16);
  if (Number.isNaN(value) || full.length !== 6) {
    return { r: 23, g: 35, b: 59 };
  }
  return {
    r: (value >> 16) & 255,
    g: (value >> 8) & 255,
    b: value & 255,
  };
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const t = Math.max(0, Math.min(1, weightB));
  const a = parseHex(hexA);
  const b = parseHex(hexB);
  const r = clampByte(a.r + (b.r - a.r) * t);
  const g = clampByte(a.g + (b.g - a.g) * t);
  const bl = clampByte(a.b + (b.b - a.b) * t);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}

export function hexToRgba(hex: string, alpha: number): string {
  const { r, g, b } = parseHex(hex);
  const a = Math.max(0, Math.min(1, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

interface GraticuleLineFeature {
  type: 'Feature';
  properties: { kind: 'major' | 'minor' };
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
}

interface GraticuleFeatureCollection {
  type: 'FeatureCollection';
  features: GraticuleLineFeature[];
}

/**
 * Generates a subtle architectural drafting graticule centered on the studio coordinates.
 * Mirrors the dashed hairline grid from Solstice's original editorial SVG map.
 */
export function buildGraticuleGeoJson(lat: number, lng: number): GraticuleFeatureCollection {
  const step = 0.005;
  const halfSpan = 0.12;
  const snap = (v: number) => Math.round(v / step) * step;
  const baseLat = snap(lat);
  const baseLng = snap(lng);
  const features: GraticuleLineFeature[] = [];

  for (let offset = -halfSpan; offset <= halfSpan + 1e-6; offset += step) {
    const lineLat = Number((baseLat + offset).toFixed(5));
    const isMajor = Math.abs(Math.round((baseLat + offset) / step) % 4) === 0;
    features.push({
      type: 'Feature',
      properties: { kind: isMajor ? 'major' : 'minor' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [baseLng - halfSpan, lineLat],
          [baseLng + halfSpan, lineLat],
        ],
      },
    });

    const lineLng = Number((baseLng + offset).toFixed(5));
    features.push({
      type: 'Feature',
      properties: { kind: isMajor ? 'major' : 'minor' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [lineLng, baseLat - halfSpan],
          [lineLng, baseLat + halfSpan],
        ],
      },
    });
  }

  return {
    type: 'FeatureCollection',
    features,
  };
}

function localizedNameExpression(locale: Locale): ExpressionSpecification {
  if (locale === 'fa') {
    return ['coalesce', ['get', 'name:fa'], ['get', 'name_fa'], ['get', 'name'], ''];
  }
  return ['coalesce', ['get', 'name:en'], ['get', 'name:latin'], ''];
}

/**
 * Builds the bespoke, minimal architectural MapLibre GL v6 style directly from
 * `src/content/settings/theme.json` palette tokens. Zero POI clutter, double-stroke
 * arterial roads, sky-soft park/water washes, crisp building footprints, subtle
 * drafting graticule, and zero letter-spacing on Persian labels.
 */
export function buildSolsticeMapStyle(options: StudioMapStyleOptions): StyleSpecification {
  const { palette, themeMode, locale, center, source } = options;
  const isDusk = themeMode === 'dusk';
  const isFa = locale === 'fa';
  const nameExpr = localizedNameExpression(locale);
  const glyphsUrl = source.glyphsUrl?.trim() || OPENFREEMAP_GLYPHS_URL;
  const labelFilter = (base?: ExpressionSpecification): FilterSpecification => {
    if (isFa) return base ?? true;
    const hasLatinName: ExpressionSpecification = ['!=', nameExpr, ''];
    return base ? ['all', base, hasLatinName] : hasLatinName;
  };

  // Derived architectural ink/paper tones computed directly from theme.json
  const landBg = palette.surface;
  const parkWash = isDusk
    ? mixHex(palette.surface, palette.skySoft, 0.58)
    : mixHex(palette.surface, palette.skySoft, 0.78);
  const forestWash = isDusk
    ? mixHex(palette.surface, palette.sky, 0.52)
    : mixHex(palette.surface, palette.sky, 0.42);
  const residentialWash = isDusk
    ? mixHex(palette.surface, palette.canvas, 0.32)
    : mixHex(palette.surface, palette.canvas, 0.55);
  const waterWash = isDusk
    ? mixHex(palette.sky, palette.canvas, 0.14)
    : mixHex(palette.sky, palette.skySoft, 0.25);
  const waterEdge = isDusk ? hexToRgba(palette.blush, 0.14) : hexToRgba(palette.ink, 0.16);

  const buildingFill = isDusk
    ? mixHex(palette.surface, palette.ink, 0.11)
    : mixHex(palette.surface, palette.skySoft, 0.62);
  const buildingOutline = isDusk ? hexToRgba(palette.ink, 0.18) : hexToRgba(palette.ink, 0.14);

  const graticuleMajor = isDusk ? hexToRgba(palette.ink, 0.085) : hexToRgba(palette.ink, 0.09);
  const graticuleMinor = isDusk ? hexToRgba(palette.ink, 0.045) : hexToRgba(palette.ink, 0.05);

  const roadCasingPrimary = isDusk ? hexToRgba(palette.ink, 0.42) : hexToRgba(palette.ink, 0.34);
  const roadCasingSecondary = isDusk ? hexToRgba(palette.ink, 0.28) : hexToRgba(palette.ink, 0.22);
  const roadFillPrimary = isDusk ? mixHex(palette.surface, palette.ink, 0.16) : palette.canvas;
  const roadFillSecondary = isDusk
    ? mixHex(palette.surface, palette.ink, 0.1)
    : mixHex(palette.surface, palette.canvas, 0.55);
  const roadAxisLine = isDusk ? hexToRgba(palette.blush, 0.26) : hexToRgba(palette.ink, 0.2);
  const roadMinor = isDusk ? hexToRgba(palette.ink, 0.16) : hexToRgba(palette.ink, 0.14);
  const roadPath = isDusk ? hexToRgba(palette.muted, 0.2) : hexToRgba(palette.muted, 0.24);
  const boundaryLine = isDusk ? hexToRgba(palette.muted, 0.3) : hexToRgba(palette.muted, 0.34);

  const labelColor = isDusk ? hexToRgba(palette.ink, 0.88) : hexToRgba(palette.ink, 0.84);
  const labelMuted = isDusk ? hexToRgba(palette.muted, 0.82) : hexToRgba(palette.muted, 0.9);
  const labelHalo = isDusk ? hexToRgba(palette.surface, 0.92) : hexToRgba(palette.surface, 0.94);

  const roadTracking = isFa ? 0 : 0.04;
  const placeTracking = isFa ? 0 : 0.11;
  const roadTransform: DataDrivenPropertyValueSpecification<'none' | 'uppercase' | 'lowercase'> =
    'none';
  const placeTransform: DataDrivenPropertyValueSpecification<'none' | 'uppercase' | 'lowercase'> =
    isFa ? 'none' : 'uppercase';

  const vectorSourceUrl =
    source.tileSource === 'pmtiles' && source.pmtilesUrl
      ? `pmtiles://${source.pmtilesUrl}`
      : OPENFREEMAP_PLANET_URL;

  const layers: LayerSpecification[] = [
    // 1. Editorial paper / plum-velvet base
    {
      id: 'solstice-background',
      type: 'background',
      paint: {
        'background-color': landBg,
      },
    },

    // 2. Subtle urban fabric / residential parcels
    {
      id: 'solstice-landuse-residential',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'landuse',
      filter: [
        'in',
        ['get', 'class'],
        ['literal', ['residential', 'neighbourhood', 'suburb', 'school', 'hospital', 'university']],
      ],
      paint: {
        'fill-color': residentialWash,
        'fill-opacity': 0.52,
      },
    },

    // 3. Sky-soft park, garden & foothill washes
    {
      id: 'solstice-landuse-park',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'landuse',
      filter: ['in', ['get', 'class'], ['literal', ['park', 'cemetery', 'grass', 'stadium']]],
      paint: {
        'fill-color': parkWash,
        'fill-opacity': isDusk ? 0.72 : 0.68,
      },
    },
    {
      id: 'solstice-park-reserve',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'park',
      paint: {
        'fill-color': parkWash,
        'fill-opacity': isDusk ? 0.58 : 0.52,
      },
    },
    {
      id: 'solstice-landcover-green',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'landcover',
      filter: ['in', ['get', 'class'], ['literal', ['wood', 'grass', 'scrub']]],
      paint: {
        'fill-color': forestWash,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 10, 0.45, 16, 0.3],
      },
    },

    // 4. Water bodies & waterways (sky wash)
    {
      id: 'solstice-water',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'water',
      paint: {
        'fill-color': waterWash,
        'fill-outline-color': waterEdge,
      },
    },
    {
      id: 'solstice-waterway',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'waterway',
      filter: ['in', ['get', 'class'], ['literal', ['river', 'canal', 'stream']]],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': waterWash,
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.8, 15, 2.6, 18, 5],
      },
    },

    // 5. Subtle drafting graticule (below roads & footprints)
    {
      id: 'solstice-graticule-minor',
      type: 'line',
      source: 'solstice-graticule',
      filter: ['==', ['get', 'kind'], 'minor'],
      minzoom: 12,
      paint: {
        'line-color': graticuleMinor,
        'line-width': 0.75,
        'line-dasharray': [4, 6],
      },
    },
    {
      id: 'solstice-graticule-major',
      type: 'line',
      source: 'solstice-graticule',
      filter: ['==', ['get', 'kind'], 'major'],
      minzoom: 10,
      paint: {
        'line-color': graticuleMajor,
        'line-width': 0.9,
        'line-dasharray': [6, 6],
      },
    },

    // 6. Crisp architectural building footprints
    {
      id: 'solstice-buildings',
      type: 'fill',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 13,
      paint: {
        'fill-color': buildingFill,
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], 13, 0.35, 14.5, 0.72, 16, 0.88],
        'fill-outline-color': buildingOutline,
      },
    },

    // 7. Subtle district / administrative boundaries
    {
      id: 'solstice-boundary',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'boundary',
      filter: ['in', ['get', 'admin_level'], ['literal', [2, 4, 6, 8]]],
      paint: {
        'line-color': boundaryLine,
        'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.6, 14, 1],
        'line-dasharray': [5, 5],
      },
    },

    // 8. Pedestrians / paths / service roads (delicate drafting hairlines)
    {
      id: 'solstice-road-path',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 14,
      filter: ['in', ['get', 'class'], ['literal', ['path', 'track', 'pedestrian', 'footway']]],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': roadPath,
        'line-width': ['interpolate', ['linear'], ['zoom'], 14, 0.5, 17, 1.15],
        'line-dasharray': [2, 2.5],
      },
    },
    {
      id: 'solstice-road-service',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 13.5,
      filter: ['==', ['get', 'class'], 'service'],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': roadMinor,
        'line-width': ['interpolate', ['linear'], ['zoom'], 13.5, 0.6, 16, 1.8, 18, 3.2],
      },
    },

    // 9. Minor local streets (single crisp architectural stroke)
    {
      id: 'solstice-road-minor',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 12,
      filter: ['in', ['get', 'class'], ['literal', ['minor', 'residential', 'living_street']]],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': roadMinor,
        'line-width': ['interpolate', ['exponential', 1.4], ['zoom'], 12, 0.7, 15, 2.4, 18, 6.2],
      },
    },

    // 10. Double-stroke secondary & tertiary roads (casing + inner fill)
    {
      id: 'solstice-road-secondary-casing',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 10.5,
      filter: ['in', ['get', 'class'], ['literal', ['tertiary', 'secondary']]],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': roadCasingSecondary,
        'line-width': [
          'interpolate',
          ['exponential', 1.45],
          ['zoom'],
          10.5,
          1.5,
          14,
          4.6,
          18,
          11.5,
        ],
      },
    },
    {
      id: 'solstice-road-secondary-fill',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 10.5,
      filter: ['in', ['get', 'class'], ['literal', ['tertiary', 'secondary']]],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': roadFillSecondary,
        'line-width': ['interpolate', ['exponential', 1.45], ['zoom'], 10.5, 0.6, 14, 2.8, 18, 8.8],
      },
    },

    // 11. Double-stroke arterial roads (primary / trunk / motorway + center rule)
    {
      id: 'solstice-road-arterial-casing',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'trunk', 'motorway']]],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': roadCasingPrimary,
        'line-width': [
          'interpolate',
          ['exponential', 1.5],
          ['zoom'],
          8,
          1.2,
          12,
          3.6,
          15,
          7.6,
          18,
          16,
        ],
      },
    },
    {
      id: 'solstice-road-arterial-fill',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'trunk', 'motorway']]],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': roadFillPrimary,
        'line-width': [
          'interpolate',
          ['exponential', 1.5],
          ['zoom'],
          8,
          0.5,
          12,
          2.1,
          15,
          5.2,
          18,
          12.6,
        ],
      },
    },
    {
      id: 'solstice-road-arterial-axis',
      type: 'line',
      source: 'openmaptiles',
      'source-layer': 'transportation',
      minzoom: 13.5,
      filter: ['in', ['get', 'class'], ['literal', ['primary', 'trunk', 'motorway']]],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': roadAxisLine,
        'line-width': ['interpolate', ['linear'], ['zoom'], 13.5, 0.7, 17, 1.25],
      },
    },

    // 12. Localized Road Labels (zero POI clutter; zero letter-spacing on Persian)
    {
      id: 'solstice-label-road',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'transportation_name',
      minzoom: 13.2,
      filter: labelFilter([
        'in',
        ['get', 'class'],
        ['literal', ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor']],
      ]),
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 320,
        'text-field': nameExpr,
        'text-font': ['Noto Sans Regular'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 13.2, 10, 16, 11.5],
        'text-letter-spacing': roadTracking,
        'text-transform': roadTransform,
        'text-max-angle': 30,
        'text-padding': 8,
      },
      paint: {
        'text-color': labelMuted,
        'text-halo-color': labelHalo,
        'text-halo-width': 1.5,
        'text-halo-blur': 0.5,
      },
    },

    // 13. Quiet Water Labels
    {
      id: 'solstice-label-water',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'water_name',
      minzoom: 11,
      ...(isFa ? {} : { filter: labelFilter() }),
      layout: {
        'text-field': nameExpr,
        'text-font': ['Noto Sans Italic'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 11, 10.5, 15, 12],
        'text-letter-spacing': isFa ? 0 : 0.08,
        'text-padding': 12,
      },
      paint: {
        'text-color': isDusk ? hexToRgba(palette.blush, 0.55) : hexToRgba(palette.ink, 0.52),
        'text-halo-color': labelHalo,
        'text-halo-width': 1.2,
      },
    },

    // 14. Localized Neighborhood / Suburb / City Labels
    {
      id: 'solstice-label-place-minor',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      minzoom: 12,
      maxzoom: 16.5,
      filter: labelFilter([
        'in',
        ['get', 'class'],
        ['literal', ['neighbourhood', 'quarter', 'suburb']],
      ]),
      layout: {
        'text-field': nameExpr,
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 12, 10.5, 15, 12],
        'text-letter-spacing': placeTracking,
        'text-transform': placeTransform,
        'text-padding': 14,
      },
      paint: {
        'text-color': labelColor,
        'text-halo-color': labelHalo,
        'text-halo-width': 1.8,
        'text-halo-blur': 0.6,
      },
    },
    {
      id: 'solstice-label-place-major',
      type: 'symbol',
      source: 'openmaptiles',
      'source-layer': 'place',
      minzoom: 5,
      maxzoom: 14,
      filter: labelFilter(['in', ['get', 'class'], ['literal', ['city', 'town']]]),
      layout: {
        'text-field': nameExpr,
        'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 5, 11, 12, 14],
        'text-letter-spacing': placeTracking,
        'text-transform': placeTransform,
        'text-padding': 18,
      },
      paint: {
        'text-color': labelColor,
        'text-halo-color': labelHalo,
        'text-halo-width': 2,
        'text-halo-blur': 0.6,
      },
    },
  ];

  return {
    version: 8,
    name: `Solstice Architectural (${themeMode})`,
    glyphs: glyphsUrl,
    sources: {
      openmaptiles: {
        type: 'vector',
        url: vectorSourceUrl,
      },
      'solstice-graticule': {
        type: 'geojson',
        data: buildGraticuleGeoJson(center.lat, center.lng),
      },
    },
    layers,
  };
}

export function buildSmartDirectionsLinks(params: {
  lat: number;
  lng: number;
  label: string;
}): SmartDirectionsLinks {
  const { lat, lng, label } = params;
  const latStr = lat.toFixed(6);
  const lngStr = lng.toFixed(6);
  const encodedLabel = encodeURIComponent(label);

  return {
    google: `https://www.google.com/maps/search/?api=1&query=${latStr},${lngStr}`,
    apple: `https://maps.apple.com/?ll=${latStr},${lngStr}&q=${encodedLabel}`,
    geo: `geo:${latStr},${lngStr}?q=${latStr},${lngStr}(${encodedLabel})`,
    neshan: `https://neshan.org/maps/share/${latStr},${lngStr}`,
  };
}

export function buildExternalMapLinks(params: {
  lat: number;
  lng: number;
  label: string;
  locale: Locale;
}): ExternalMapLink[] {
  const { locale } = params;
  const urls = buildSmartDirectionsLinks(params);

  const links: ExternalMapLink[] = [
    {
      id: 'google',
      label: locale === 'fa' ? 'گوگل‌مپ' : 'Google Maps',
      href: urls.google,
    },
    {
      id: 'apple',
      label: locale === 'fa' ? 'اپل‌مپ' : 'Apple Maps',
      href: urls.apple,
    },
  ];

  if (locale === 'fa') {
    links.push({
      id: 'neshan',
      label: 'نشان',
      href: urls.neshan,
    });
  }

  return links;
}
