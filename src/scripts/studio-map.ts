import 'maplibre-gl/dist/maplibre-gl.css';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { Protocol as PmtilesProtocol } from 'pmtiles';
import type { Locale } from '@/lib/i18n';
import {
  buildSolsticeMapStyle,
  type MapThemeMode,
  type MapTileSource,
  type ThemePalette,
} from '@/lib/map-style';

export interface StudioMapConfig {
  locale: Locale;
  lat: number;
  lng: number;
  defaultZoom: number;
  bounds?: [number, number, number, number];
  tileSource: MapTileSource;
  pmtilesUrl?: string;
  glyphsUrl?: string;
  studioPinLabel: string;
  studioAriaLabel: string;
  recenterLabel: string;
  fallbackTitle: string;
  fallbackNote: string;
  theme: {
    dawn: ThemePalette;
    dusk: ThemePalette;
  };
}

export interface StudioMapInstance {
  recenter: () => void;
  destroy: () => void;
}

let workerConfigured = false;
let pmtilesRegistered = false;
let sharedPmtilesProtocol: PmtilesProtocol | null = null;

function ensureWorker(): void {
  if (workerConfigured) return;
  workerConfigured = true;
  maplibregl.setWorkerUrl(maplibreWorkerUrl);
}

function hasWebGL2(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: false });
    if (!gl) return false;
    const lose = gl.getExtension('WEBGL_lose_context');
    lose?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function getCurrentThemeMode(): MapThemeMode {
  return document.documentElement.dataset.theme === 'dusk' ? 'dusk' : 'dawn';
}

function resolvePmtilesUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  try {
    const rootRelative = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    return new URL(rootRelative, window.location.origin).href;
  } catch {
    return trimmed;
  }
}

function resolveGlyphsUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  // Preserve MapLibre `{fontstack}` and `{range}` placeholders without URL-encoding braces
  const rootRelative = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return `${window.location.origin}${rootRelative}`;
}

async function ensurePmtilesProtocol(url: string): Promise<boolean> {
  const { PMTiles, Protocol } = await import('pmtiles');
  if (!pmtilesRegistered || !sharedPmtilesProtocol) {
    const activeProtocol = new Protocol();
    maplibregl.addProtocol('pmtiles', (params, abortController) =>
      activeProtocol.tile(params, abortController),
    );
    sharedPmtilesProtocol = activeProtocol;
    pmtilesRegistered = true;
  }
  const archive = new PMTiles(url);
  sharedPmtilesProtocol?.add(archive);
  return true;
}

function createStudioMarkerElement(label: string, ariaLabel: string): HTMLButtonElement {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'solstice-studio-pin';
  btn.setAttribute('aria-label', ariaLabel);
  btn.dataset.studioPin = 'true';

  const pill = document.createElement('span');
  pill.className = 'solstice-studio-pin__pill';
  pill.textContent = label;

  const halo = document.createElement('span');
  halo.className = 'solstice-studio-pin__halo';
  halo.setAttribute('aria-hidden', 'true');
  halo.innerHTML =
    '<svg viewBox="0 0 88 88" width="88" height="88" fill="none">' +
    '<circle class="pin-outer" cx="44" cy="44" r="40" />' +
    '<circle class="pin-ring" cx="44" cy="44" r="25" stroke-dasharray="3 4" />' +
    '<circle class="pin-core" cx="44" cy="44" r="10.5" />' +
    '<circle class="pin-dot" cx="44" cy="44" r="3.75" />' +
    '</svg>';

  btn.append(pill, halo);
  return btn;
}

function isFatalTileError(event: unknown): boolean {
  if (!event || typeof event !== 'object') return false;
  const record = event as {
    error?: { message?: string; status?: number };
    sourceId?: string;
    tile?: unknown;
  };
  const msg = record.error?.message?.toLowerCase() ?? '';
  if (msg.includes('webgl') || msg.includes('worker failed')) {
    return true;
  }
  // Single vector tile failures are transient/non-fatal; never replace the map over one tile.
  if (record.tile) {
    return false;
  }
  // Non-tile errors on the primary vector source indicate TileJSON or PMTiles archive init failure.
  if (record.sourceId === 'openmaptiles') {
    return true;
  }
  if (msg.includes('pmtiles')) {
    return true;
  }
  return false;
}

export async function mountStudioMap(
  root: HTMLElement,
  config: StudioMapConfig,
): Promise<StudioMapInstance> {
  const canvasHost = root.querySelector<HTMLElement>('[data-map-canvas]');
  const statusEl = root.querySelector<HTMLElement>('[data-map-status]');
  const fallbackNoteEl = root.querySelector<HTMLElement>('[data-map-fallback-note]');
  const btnZoomIn = root.querySelector<HTMLButtonElement>('[data-map-zoom-in]');
  const btnZoomOut = root.querySelector<HTMLButtonElement>('[data-map-zoom-out]');
  const btnRecenter = root.querySelector<HTMLButtonElement>('[data-map-recenter]');
  const btnCompass = root.querySelector<HTMLButtonElement>('[data-map-compass]');
  const compassNeedle = root.querySelector<HTMLElement>('[data-map-compass-needle]');

  const markers: maplibregl.Marker[] = [];
  const abort = new AbortController();
  const { signal } = abort;
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  let map: maplibregl.Map | null = null;
  let themeObserver: MutationObserver | null = null;
  let loadTimer: number | null = null;
  let destroyed = false;
  let isFallback = false;
  let hasReadySignal = false;
  let hasRenderedTiles = false;
  let hasFatalSourceError = false;
  let activeTheme: MapThemeMode = getCurrentThemeMode();

  const resolvedGlyphsUrl = config.glyphsUrl ? resolveGlyphsUrl(config.glyphsUrl) : undefined;

  const setState = (state: 'loading' | 'ready' | 'fallback', note?: string) => {
    root.dataset.mapState = state;
    if (note && fallbackNoteEl) {
      fallbackNoteEl.textContent = note;
    }
  };

  const clearLoadTimer = () => {
    if (loadTimer !== null) {
      window.clearTimeout(loadTimer);
      loadTimer = null;
    }
  };

  const activateFallback = (reason?: string) => {
    if (destroyed || isFallback) return;
    isFallback = true;
    clearLoadTimer();
    setState('fallback', reason ?? config.fallbackNote);
    if (statusEl) {
      statusEl.textContent = reason ?? config.fallbackNote;
    }
    if (btnZoomIn) btnZoomIn.disabled = true;
    if (btnZoomOut) btnZoomOut.disabled = true;
    if (btnRecenter) btnRecenter.disabled = true;
    if (btnCompass) btnCompass.disabled = true;
    markers.forEach((m) => {
      m.remove();
    });
    markers.length = 0;
    if (map) {
      try {
        map.remove();
      } catch {}
      map = null;
    }
  };

  const moveCamera = (lng: number, lat: number, zoom: number, bearing = 0) => {
    if (!map || destroyed || isFallback) return;
    const isReduced = reducedMotionQuery.matches;
    if (isReduced) {
      map.jumpTo({ center: [lng, lat], zoom, bearing });
    } else {
      map.flyTo({
        center: [lng, lat],
        zoom,
        bearing,
        duration: 950,
        essential: false,
      });
    }
  };

  const recenter = () => {
    if (statusEl) {
      statusEl.textContent = config.recenterLabel;
    }
    moveCamera(config.lng, config.lat, config.defaultZoom, 0);
  };

  const applyMapTheme = (nextTheme: MapThemeMode) => {
    if (destroyed || isFallback || !map || nextTheme === activeTheme) return;
    activeTheme = nextTheme;
    const nextStyle = buildSolsticeMapStyle({
      palette: config.theme[nextTheme],
      themeMode: nextTheme,
      locale: config.locale,
      center: { lat: config.lat, lng: config.lng },
      source: {
        tileSource: config.tileSource,
        pmtilesUrl:
          config.tileSource === 'pmtiles' && config.pmtilesUrl
            ? resolvePmtilesUrl(config.pmtilesUrl)
            : undefined,
        glyphsUrl: resolvedGlyphsUrl,
      },
    });
    try {
      map.setStyle(nextStyle, { diff: true });
    } catch {
      map.setStyle(nextStyle);
    }
  };

  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    clearLoadTimer();
    abort.abort();
    themeObserver?.disconnect();
    themeObserver = null;
    markers.forEach((m) => {
      m.remove();
    });
    markers.length = 0;
    if (map) {
      try {
        map.remove();
      } catch {}
      map = null;
    }
  };

  // Pre-flight WebGL2 capability check (MapLibre GL v6 requires WebGL2)
  if (!canvasHost || !hasWebGL2()) {
    activateFallback(config.fallbackNote);
    return { recenter, destroy };
  }

  let resolvedPmtilesUrl = '';
  if (config.tileSource === 'pmtiles') {
    resolvedPmtilesUrl = resolvePmtilesUrl(config.pmtilesUrl ?? '');
    if (!resolvedPmtilesUrl) {
      activateFallback(config.fallbackNote);
      return { recenter, destroy };
    }
    try {
      ensureWorker();
      await ensurePmtilesProtocol(resolvedPmtilesUrl);
    } catch {
      activateFallback(config.fallbackNote);
      return { recenter, destroy };
    }
  } else {
    ensureWorker();
  }

  if (destroyed) {
    return { recenter, destroy };
  }

  try {
    const initialStyle = buildSolsticeMapStyle({
      palette: config.theme[activeTheme],
      themeMode: activeTheme,
      locale: config.locale,
      center: { lat: config.lat, lng: config.lng },
      source: {
        tileSource: config.tileSource,
        pmtilesUrl: config.tileSource === 'pmtiles' ? resolvedPmtilesUrl : undefined,
        glyphsUrl: resolvedGlyphsUrl,
      },
    });

    const mapOptions: maplibregl.MapOptions = {
      container: canvasHost,
      style: initialStyle,
      center: [config.lng, config.lat],
      zoom: config.defaultZoom,
      minZoom: 4,
      maxZoom: 18.5,
      scrollZoom: false,
      touchZoomRotate: true,
      pitchWithRotate: false,
      attributionControl: false,
      dragRotate: true,
      touchPitch: false,
      fadeDuration: reducedMotionQuery.matches ? 0 : 220,
    };

    if (config.bounds && config.bounds.length === 4) {
      mapOptions.maxBounds = [
        [config.bounds[0], config.bounds[1]],
        [config.bounds[2], config.bounds[3]],
      ];
    }

    map = new maplibregl.Map(mapOptions);
  } catch {
    activateFallback(config.fallbackNote);
    return { recenter, destroy };
  }

  const instance = map;

  // Enable trackpad pinch-to-zoom (ctrlKey) and Cmd/Ctrl+wheel zoom without
  // hijacking regular mouse-wheel page scrolling (managed by Lenis / native scroll).
  const onWheelCapture = (e: WheelEvent) => {
    if (!map || isFallback) return;
    if (e.ctrlKey || e.metaKey) {
      map.scrollZoom.enable();
    } else {
      map.scrollZoom.disable();
    }
  };
  const onWheelBubble = (e: WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.stopPropagation();
    }
  };
  canvasHost.addEventListener('wheel', onWheelCapture, { capture: true, passive: true, signal });
  canvasHost.addEventListener('wheel', onWheelBubble, { passive: true, signal });

  // Safari desktop trackpad pinch emits non-standard gesture* events instead of ctrl+wheel.
  interface SafariGestureEvent extends Event {
    scale: number;
    clientX: number;
    clientY: number;
  }
  let gestureLastScale = 1;
  let gestureZoomActive = false;
  const onGestureStart = (raw: Event) => {
    if (!map || isFallback) return;
    raw.preventDefault();
    if (map.touchZoomRotate.isActive()) return;
    const e = raw as SafariGestureEvent;
    gestureLastScale = e.scale || 1;
    gestureZoomActive = true;
  };
  const onGestureChange = (raw: Event) => {
    if (!map || isFallback) return;
    raw.preventDefault();
    if (!gestureZoomActive || map.touchZoomRotate.isActive()) return;
    const e = raw as SafariGestureEvent;
    const nextScale = e.scale || gestureLastScale;
    if (nextScale > 0 && gestureLastScale > 0) {
      const rect = canvasHost.getBoundingClientRect();
      const around = map.unproject([e.clientX - rect.left, e.clientY - rect.top]);
      const zoomDelta = Math.log2(nextScale / gestureLastScale);
      const nextZoom = Math.max(
        map.getMinZoom(),
        Math.min(map.getMaxZoom(), map.getZoom() + zoomDelta),
      );
      map.zoomTo(nextZoom, { around, duration: 0 });
      gestureLastScale = nextScale;
    }
  };
  const onGestureEnd = () => {
    gestureZoomActive = false;
    gestureLastScale = 1;
  };
  canvasHost.addEventListener('gesturestart', onGestureStart, { passive: false, signal });
  canvasHost.addEventListener('gesturechange', onGestureChange, { passive: false, signal });
  canvasHost.addEventListener('gestureend', onGestureEnd, { passive: true, signal });

  // Bind custom Solstice chrome buttons
  btnZoomIn?.addEventListener(
    'click',
    () => {
      if (!map || isFallback) return;
      if (reducedMotionQuery.matches) map.setZoom(map.getZoom() + 1);
      else map.zoomIn({ duration: 360 });
    },
    { signal },
  );

  btnZoomOut?.addEventListener(
    'click',
    () => {
      if (!map || isFallback) return;
      if (reducedMotionQuery.matches) map.setZoom(map.getZoom() - 1);
      else map.zoomOut({ duration: 360 });
    },
    { signal },
  );

  btnRecenter?.addEventListener('click', recenter, { signal });

  btnCompass?.addEventListener(
    'click',
    () => {
      if (!map || isFallback) return;
      if (reducedMotionQuery.matches) map.setBearing(0);
      else map.resetNorthPitch({ duration: 480 });
    },
    { signal },
  );

  const syncCompass = () => {
    if (!compassNeedle || !map) return;
    const bearing = map.getBearing();
    compassNeedle.style.transform = `rotate(${-bearing}deg)`;
  };
  instance.on('rotate', syncCompass);

  // Mount the single Solstice studio pin (concentric halo)
  const studioPinEl = createStudioMarkerElement(config.studioPinLabel, config.studioAriaLabel);
  studioPinEl.addEventListener('click', recenter, { signal });
  const studioMarker = new maplibregl.Marker({
    element: studioPinEl,
    anchor: 'center',
  })
    .setLngLat([config.lng, config.lat])
    .addTo(instance);
  markers.push(studioMarker);

  // React to both custom theme event and direct data-theme attribute mutations
  document.addEventListener(
    'solstice:themechange',
    (e) => {
      const detail = (e as CustomEvent<{ theme?: string }>).detail;
      applyMapTheme(detail?.theme === 'dusk' ? 'dusk' : 'dawn');
    },
    { signal },
  );

  themeObserver = new MutationObserver(() => {
    applyMapTheme(getCurrentThemeMode());
  });
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme'],
  });

  // Reveal map once style & tiles are ready; only fall back on TileJSON/PMTiles init failure,
  // WebGL loss, or load timeout with zero rendered tiles.
  const markReady = () => {
    if (hasReadySignal || isFallback || hasFatalSourceError || destroyed) return;
    hasReadySignal = true;
    clearLoadTimer();
    setState('ready');
  };

  instance.on('sourcedata', (ev) => {
    if (ev.sourceId !== 'openmaptiles' || isFallback || hasFatalSourceError) return;
    if (ev.tile) {
      hasRenderedTiles = true;
    }
    if (ev.isSourceLoaded && (ev.sourceDataType === 'content' || hasRenderedTiles)) {
      markReady();
    }
  });

  instance.on('load', () => {
    if (destroyed || isFallback || hasFatalSourceError) return;
    if (instance.isSourceLoaded('openmaptiles')) {
      markReady();
    }
  });

  instance.on('error', (ev) => {
    if (destroyed || isFallback) return;
    if (isFatalTileError(ev)) {
      const msg =
        typeof ev === 'object' && ev !== null && 'error' in ev
          ? String((ev as { error?: { message?: string } }).error?.message ?? '').toLowerCase()
          : '';
      const isHardRuntimeFailure = msg.includes('webgl') || msg.includes('worker failed');
      hasFatalSourceError = true;
      if (!hasReadySignal || isHardRuntimeFailure) {
        activateFallback(config.fallbackNote);
      }
    }
  });

  instance.on('webglcontextlost', () => {
    activateFallback(config.fallbackNote);
  });

  // Safety timeout: only fall back if no tiles rendered within 12s
  loadTimer = window.setTimeout(() => {
    if (destroyed || isFallback || hasReadySignal) return;
    if (hasRenderedTiles) {
      markReady();
    } else {
      activateFallback(config.fallbackNote);
    }
  }, 12_000);

  return {
    recenter,
    destroy,
  };
}
