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
  const surfaces = Array.from(document.querySelectorAll<HTMLElement>('[data-surface]'));
  const probeTone = (probeY: number): 'light' | 'dark' => {
    if (theme === 'dusk') return 'dark';
    for (const sec of surfaces) {
      const rect = sec.getBoundingClientRect();
      if (rect.top <= probeY && rect.bottom >= probeY) {
        return sec.dataset.surface === 'dark' ? 'dark' : 'light';
      }
    }
    return 'light';
  };
  const headerTone = probeTone(48);
  const railTone = probeTone(window.innerHeight * 0.5);
  document.querySelectorAll<HTMLElement>('[data-site-header]').forEach((el) => {
    el.dataset.headerTone = headerTone;
  });
  document.querySelectorAll<HTMLElement>('[data-sundial]').forEach((el) => {
    el.dataset.headerTone = railTone;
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
