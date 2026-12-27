export type SolsticeTheme = 'dawn' | 'dusk';

const STORAGE_KEY = 'solstice-theme';

export function getTheme(): SolsticeTheme {
  const current = document.documentElement.dataset.theme;
  return current === 'dusk' ? 'dusk' : 'dawn';
}

export function applyTheme(theme: SolsticeTheme, persist = true): void {
  const root = document.documentElement;
  root.dataset.theme = theme;

  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore storage failures (private browsing / restricted storage)
    }
  }

  syncThemeControls(theme);
  document.dispatchEvent(new CustomEvent('solstice:themechange', { detail: { theme } }));
}

export type SurfaceTone = 'light' | 'dark';

export interface SurfaceRegion {
  top: number;
  bottom: number;
  tone: SurfaceTone;
}

/**
 * Resolve the flow-stable element for measuring document coordinates.
 * When GSAP ScrollTrigger pins an element directly, its parent `.pin-spacer`
 * preserves true document-flow top/bottom even while the child is `position: fixed`.
 */
export function getFlowMeasureTarget(el: HTMLElement): HTMLElement {
  const parent = el.parentElement;
  return parent?.classList.contains('pin-spacer') ? parent : el;
}

export function measureSurfaceRegions(): SurfaceRegion[] {
  const scrollY = window.scrollY;
  const surfaces = document.querySelectorAll<HTMLElement>('[data-surface]');
  const regions: SurfaceRegion[] = [];
  for (let i = 0; i < surfaces.length; i++) {
    const el = surfaces[i];
    const rect = getFlowMeasureTarget(el).getBoundingClientRect();
    if (rect.height <= 0) continue;
    regions.push({
      top: rect.top + scrollY,
      bottom: rect.bottom + scrollY,
      tone: el.dataset.surface === 'dark' ? 'dark' : 'light',
    });
  }
  return regions;
}

/**
 * Probe cached document-flow `[data-surface]` regions in reverse DOM order
 * so visually topmost overlapping negative-margin sections win.
 */
export function resolveSurfaceTone(
  regions: readonly SurfaceRegion[],
  docY: number,
  theme: SolsticeTheme = getTheme(),
): SurfaceTone {
  if (theme === 'dusk') return 'dark';
  for (let i = regions.length - 1; i >= 0; i--) {
    const region = regions[i];
    if (region.top <= docY && region.bottom >= docY) {
      return region.tone;
    }
  }
  return 'light';
}

export function syncThemeControls(theme: SolsticeTheme = getTheme()): void {
  document.querySelectorAll<HTMLElement>('[data-theme-toggle]').forEach((btn) => {
    const isDusk = theme === 'dusk';
    btn.setAttribute('aria-pressed', String(isDusk));
    const labelDawn = btn.dataset.labelDawn;
    const labelDusk = btn.dataset.labelDusk;
    if (labelDawn && labelDusk) {
      btn.setAttribute('aria-label', isDusk ? labelDawn : labelDusk);
    }
    btn.dataset.activeTheme = theme;
  });

  document.querySelectorAll<HTMLElement>('[data-set-theme]').forEach((btn) => {
    const target = btn.dataset.setTheme;
    const active = target === theme;
    btn.setAttribute('aria-pressed', String(active));
    btn.dataset.active = String(active);
  });

  document.querySelectorAll<HTMLElement>('[data-theme-indicator]').forEach((el) => {
    el.dataset.theme = theme;
  });

  const themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (themeColorMeta) {
    themeColorMeta.content = theme === 'dusk' ? '#240A19' : '#F3F3EC';
  }

  // Synchronously refresh corner chrome tone so toggling Dawn<->Dusk never leaves a stale frame
  const regions = measureSurfaceRegions();
  const scrollY = window.scrollY;
  const vh = document.documentElement.clientHeight || window.innerHeight;
  const headerTone = resolveSurfaceTone(regions, scrollY + 48, theme);
  const desktopRailTone = resolveSurfaceTone(regions, scrollY + vh * 0.5, theme);
  const mobileRailTone = resolveSurfaceTone(regions, scrollY + Math.max(0, vh - 40), theme);

  document.querySelectorAll<HTMLElement>('[data-site-header]').forEach((el) => {
    el.dataset.headerTone = headerTone;
  });
  document.querySelectorAll<HTMLElement>('[data-sundial]').forEach((el) => {
    el.dataset.headerTone = el.dataset.sundial === 'mobile' ? mobileRailTone : desktopRailTone;
  });
}

let themeAbort: AbortController | null = null;

export function initTheme(): void {
  themeAbort?.abort();
  themeAbort = new AbortController();
  const { signal } = themeAbort;

  let initial: SolsticeTheme = getTheme();
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored === 'dawn' || stored === 'dusk') {
      initial = stored;
    }
  } catch {
    // Keep DOM attribute default
  }

  document.documentElement.dataset.theme = initial;
  syncThemeControls(initial);

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;

      const explicitBtn = target.closest<HTMLElement>('[data-set-theme]');
      if (explicitBtn) {
        const next = explicitBtn.dataset.setTheme === 'dusk' ? 'dusk' : 'dawn';
        applyTheme(next, true);
        return;
      }

      const toggleBtn = target.closest<HTMLElement>('[data-theme-toggle]');
      if (toggleBtn) {
        const next: SolsticeTheme = getTheme() === 'dusk' ? 'dawn' : 'dusk';
        applyTheme(next, true);
      }
    },
    { signal },
  );
}
