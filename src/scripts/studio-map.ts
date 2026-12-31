import 'maplibre-gl/dist/maplibre-gl.css';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { Protocol as PmtilesProtocol } from 'pmtiles';
import { formatNumber, type Locale } from '@/lib/i18n';
import {
  buildSolsticeMapStyle,
  type MapThemeMode,
  type MapTileSource,
  type ThemePalette,
} from '@/lib/map-style';

export interface LandmarkPoint {
  index: number;
  label: string;
  note: string;
  lat?: number;
  lng?: number;
  zoom?: number;
}

export interface StudioMapConfig {
  locale: Locale;
  lat: number;
  lng: number;
  defaultZoom: number;
  bounds?: [number, number, number, number];
  tileSource: MapTileSource;
  pmtilesUrl?: string;
  studioPinLabel: string;
  studioAriaLabel: string;
  recenterLabel: string;
  fallbackTitle: string;
  fallbackNote: string;
  theme: {
    dawn: ThemePalette;
    dusk: ThemePalette;
  };
  landmarks: LandmarkPoint[];
}

export interface StudioMapInstance {
  flyToLandmark: (index: number) => void;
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
    return new URL(trimmed, window.location.href).href;
  } catch {
    return trimmed;
  }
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
  btn.setAttribute('aria-pressed', 'true');
  btn.dataset.mapPinIndex = '0';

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

function createLandmarkMarkerElement(
  index: number,
  landmark: LandmarkPoint,
  locale: Locale,
): HTMLButtonElement {
  const num = formatNumber(index + 1, locale);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'solstice-landmark-pin';
  btn.setAttribute('aria-label', `${num}: ${landmark.label}`);
  btn.setAttribute('aria-pressed', 'false');
  btn.dataset.mapPinIndex = String(index);

  const span = document.createElement('span');
  span.className = 'tabular-nums';
  span.textContent = num;
  btn.append(span);
  return btn;
}

function isSamePoint(latA: number, lngA: number, latB: number, lngB: number): boolean {
  return Math.abs(latA - latB) < 0.00025 && Math.abs(lngA - lngB) < 0.00025;
}

function isFatalTileError(event: unknown): boolean {
  if (!event || typeof event !== 'object') return false;
  const record = event as { error?: { message?: string; status?: number }; sourceId?: string };
  if (record.sourceId === 'openmaptiles') return true;
  const msg = record.error?.message?.toLowerCase() ?? '';
  if (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('err_name_not_resolved') ||
    msg.includes('webgl') ||
    msg.includes('pmtiles') ||
    msg.includes('cors') ||
    msg.includes('404') ||
    msg.includes('500')
  ) {
    return true;
  }
  if (typeof record.error?.status === 'number' && record.error.status >= 400) {
    return true;
  }
  return false;
}

export async function mountStudioMap(
  root: HTMLElement,
  config: StudioMapConfig,
  initialLandmarkIndex?: number,
): Promise<StudioMapInstance> {
  const section = root.closest<HTMLElement>('[data-map-section]') ?? root;
  const canvasHost = root.querySelector<HTMLElement>('[data-map-canvas]');
  const statusEl = root.querySelector<HTMLElement>('[data-map-status]');
  const fallbackNoteEl = root.querySelector<HTMLElement>('[data-map-fallback-note]');
  const btnZoomIn = root.querySelector<HTMLButtonElement>('[data-map-zoom-in]');
  const btnZoomOut = root.querySelector<HTMLButtonElement>('[data-map-zoom-out]');
  const btnRecenter = root.querySelector<HTMLButtonElement>('[data-map-recenter]');
  const btnCompass = root.querySelector<HTMLButtonElement>('[data-map-compass]');
  const compassNeedle = root.querySelector<HTMLElement>('[data-map-compass-needle]');
  const ledgerButtons = Array.from(
    section.querySelectorAll<HTMLButtonElement>('[data-landmark-btn]'),
  );

  const pinButtons = new Map<number, HTMLButtonElement>();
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
  let activeTheme: MapThemeMode = getCurrentThemeMode();
  let activeLandmark = initialLandmarkIndex ?? 0;

  const setActiveLandmarkUi = (index: number, announce = false) => {
    activeLandmark = index;
    ledgerButtons.forEach((btn) => {
      const idx = Number(btn.dataset.landmarkIndex ?? '-1');
      btn.setAttribute('aria-pressed', idx === index ? 'true' : 'false');
    });
    pinButtons.forEach((btn, idx) => {
      btn.setAttribute('aria-pressed', idx === index ? 'true' : 'false');
    });
    if (announce && statusEl) {
      const mark = config.landmarks[index];
      if (mark) {
        statusEl.textContent = `${formatNumber(index + 1, config.locale)}: ${mark.label}`;
      }
    }
  };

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
    pinButtons.clear();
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

  const flyToLandmark = (index: number) => {
    const landmark = config.landmarks[index];
    if (!landmark) return;
    setActiveLandmarkUi(index, true);
    if (typeof landmark.lat === 'number' && typeof landmark.lng === 'number') {
      const targetZoom =
        typeof landmark.zoom === 'number' ? landmark.zoom : Math.max(config.defaultZoom, 15.2);
      moveCamera(landmark.lng, landmark.lat, targetZoom, 0);
    }
  };

  const recenter = () => {
    setActiveLandmarkUi(0, true);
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
    pinButtons.clear();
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
    return { flyToLandmark, recenter, destroy };
  }

  let resolvedPmtilesUrl = '';
  if (config.tileSource === 'pmtiles') {
    resolvedPmtilesUrl = resolvePmtilesUrl(config.pmtilesUrl ?? '');
    if (!resolvedPmtilesUrl) {
      activateFallback(config.fallbackNote);
      return { flyToLandmark, recenter, destroy };
    }
    try {
      ensureWorker();
      await ensurePmtilesProtocol(resolvedPmtilesUrl);
    } catch {
      activateFallback(config.fallbackNote);
      return { flyToLandmark, recenter, destroy };
    }
  } else {
    ensureWorker();
  }

  if (destroyed) {
    return { flyToLandmark, recenter, destroy };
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
    return { flyToLandmark, recenter, destroy };
  }

  const instance = map;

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

  // Mount Studio Concentric Halo Marker (couples with landmark 0)
  const studioPinEl = createStudioMarkerElement(config.studioPinLabel, config.studioAriaLabel);
  studioPinEl.addEventListener(
    'click',
    () => {
      flyToLandmark(0);
    },
    { signal },
  );
  const studioMarker = new maplibregl.Marker({
    element: studioPinEl,
    anchor: 'center',
  })
    .setLngLat([config.lng, config.lat])
    .addTo(instance);
  markers.push(studioMarker);
  pinButtons.set(0, studioPinEl);

  // Mount Numbered Landmark Pins (skip duplicates sharing exact studio coordinate)
  config.landmarks.forEach((landmark, idx) => {
    if (typeof landmark.lat !== 'number' || typeof landmark.lng !== 'number') return;
    if (isSamePoint(landmark.lat, landmark.lng, config.lat, config.lng)) {
      if (idx !== 0) {
        pinButtons.set(idx, studioPinEl);
      }
      return;
    }
    const pinEl = createLandmarkMarkerElement(idx, landmark, config.locale);
    pinEl.addEventListener(
      'click',
      () => {
        flyToLandmark(idx);
      },
      { signal },
    );
    const marker = new maplibregl.Marker({
      element: pinEl,
      anchor: 'center',
    })
      .setLngLat([landmark.lng, landmark.lat])
      .addTo(instance);
    markers.push(marker);
    pinButtons.set(idx, pinEl);
  });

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

  // Reveal map only once style & initial tiles are ready; fail cleanly if unreachable
  let sourceErrorCount = 0;
  instance.on('sourcedata', (ev) => {
    if (ev.sourceId === 'openmaptiles' && ev.isSourceLoaded && !hasReadySignal && !isFallback) {
      hasReadySignal = true;
      clearLoadTimer();
      setState('ready');
    }
  });

  instance.on('load', () => {
    if (destroyed || isFallback) return;
    if (instance.isSourceLoaded('openmaptiles') || sourceErrorCount === 0) {
      // Wait briefly if TileJSON is still resolving; otherwise flip to ready on next frame
      if (instance.isSourceLoaded('openmaptiles')) {
        hasReadySignal = true;
        clearLoadTimer();
        setState('ready');
      }
    }
    if (typeof initialLandmarkIndex === 'number' && initialLandmarkIndex > 0) {
      flyToLandmark(initialLandmarkIndex);
    } else {
      setActiveLandmarkUi(activeLandmark, false);
    }
  });

  instance.on('error', (ev) => {
    if (destroyed || isFallback) return;
    if (isFatalTileError(ev)) {
      sourceErrorCount += 1;
      if (!hasReadySignal) {
        activateFallback(config.fallbackNote);
      }
    }
  });

  instance.on('webglcontextlost', () => {
    activateFallback(config.fallbackNote);
  });

  // Safety timeout: if neither tiles nor error arrive within 12s, reveal fallback card
  loadTimer = window.setTimeout(() => {
    if (!hasReadySignal && !destroyed && !isFallback) {
      activateFallback(config.fallbackNote);
    }
  }, 12_000);

  return {
    flyToLandmark,
    recenter,
    destroy,
  };
}
