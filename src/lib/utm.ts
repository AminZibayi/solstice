export interface UtmPayload {
  utm_source: string;
  utm_medium: string;
  utm_campaign: string;
  utm_term: string;
  utm_content: string;
  landing_page: string;
  referrer: string;
}

const STORAGE_KEY = 'solstice_utm';
const UTM_KEYS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
] as const;

const EMPTY_UTM: UtmPayload = {
  utm_source: '',
  utm_medium: '',
  utm_campaign: '',
  utm_term: '',
  utm_content: '',
  landing_page: '',
  referrer: '',
};

function safeReadStorage(): Partial<UtmPayload> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function safeWriteStorage(data: UtmPayload): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}

export function captureUtmFromUrl(): UtmPayload {
  if (typeof window === 'undefined') return { ...EMPTY_UTM };

  const existing = safeReadStorage();
  const params = new URLSearchParams(window.location.search);

  const next: UtmPayload = {
    utm_source: existing.utm_source ?? '',
    utm_medium: existing.utm_medium ?? '',
    utm_campaign: existing.utm_campaign ?? '',
    utm_term: existing.utm_term ?? '',
    utm_content: existing.utm_content ?? '',
    landing_page: existing.landing_page || window.location.pathname + window.location.search,
    referrer: existing.referrer || document.referrer || '',
  };

  let updated = false;
  for (const key of UTM_KEYS) {
    const value = params.get(key);
    if (value) {
      next[key] = value.slice(0, 200);
      updated = true;
    }
  }

  if (updated || !existing.landing_page) {
    safeWriteStorage(next);
  }

  return next;
}

export function getStoredUtm(): UtmPayload {
  if (typeof window === 'undefined') return { ...EMPTY_UTM };
  const existing = safeReadStorage();
  return {
    utm_source: existing.utm_source ?? '',
    utm_medium: existing.utm_medium ?? '',
    utm_campaign: existing.utm_campaign ?? '',
    utm_term: existing.utm_term ?? '',
    utm_content: existing.utm_content ?? '',
    landing_page: existing.landing_page ?? '',
    referrer: existing.referrer ?? '',
  };
}

export function hydrateFormUtm(form: HTMLFormElement | null): UtmPayload {
  const utm = captureUtmFromUrl();
  if (!form) return utm;

  for (const [key, value] of Object.entries(utm)) {
    const existingInput = form.querySelector<HTMLInputElement>(`input[name="${key}"]`);
    if (existingInput) {
      existingInput.value = value;
    }
  }

  return utm;
}
