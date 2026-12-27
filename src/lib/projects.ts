import type { Locale } from './i18n';

export type ProjectTypology =
  | 'courtyard-villa'
  | 'residential-block'
  | 'penthouse-duplex'
  | 'cultural-pavilion';

export type ProjectStatus = 'available' | 'reserved' | 'completed' | 'in-progress';

export type ProjectSortOption = 'newest' | 'area-desc' | 'area-asc' | 'year-asc';

export interface ProjectSpec {
  label: string;
  value: string;
}

export interface ProjectItem {
  locale: Locale;
  slug: string;
  code: string;
  title: string;
  subtitle: string;
  typology: ProjectTypology;
  typologyLabel: string;
  status: ProjectStatus;
  statusLabel: string;
  location: string;
  year: number;
  area: number;
  terraceArea?: number;
  gardenArea?: number;
  bedrooms?: number;
  floors: number;
  client?: string;
  featured: boolean;
  heroImage: string;
  gallery: string[];
  floorPlanId?: string;
  highlights: string[];
  specs: ProjectSpec[];
  summary: string;
}

export interface ProjectFilterParams {
  type?: string | null;
  status?: string | null;
  location?: string | null;
  bed?: string | number | null;
  sort?: ProjectSortOption | string | null;
}

function normalizeToken(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

export function filterAndSortProjects<T extends ProjectItem>(
  projects: readonly T[],
  params: ProjectFilterParams = {}
): T[] {
  const typeFilter = normalizeToken(params.type);
  const statusFilter = normalizeToken(params.status);
  const locationFilter = normalizeToken(params.location);
  const bedRaw = params.bed !== null && params.bed !== undefined ? String(params.bed).trim() : '';
  const minBeds = bedRaw && bedRaw !== 'all' ? Number.parseInt(bedRaw, 10) : NaN;
  const sortMode = (normalizeToken(params.sort) || 'newest') as ProjectSortOption;

  const filtered = projects.filter((project) => {
    if (typeFilter && typeFilter !== 'all' && project.typology.toLowerCase() !== typeFilter) {
      return false;
    }
    if (statusFilter && statusFilter !== 'all' && project.status.toLowerCase() !== statusFilter) {
      return false;
    }
    if (
      locationFilter &&
      locationFilter !== 'all' &&
      !project.location.toLowerCase().includes(locationFilter)
    ) {
      return false;
    }
    if (!Number.isNaN(minBeds) && minBeds > 0) {
      const beds = project.bedrooms ?? 0;
      if (minBeds >= 4 ? beds < 4 : beds !== minBeds) {
        return false;
      }
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    switch (sortMode) {
      case 'area-desc':
        return b.area - a.area || b.year - a.year;
      case 'area-asc':
        return a.area - b.area || b.year - a.year;
      case 'year-asc':
        return a.year - b.year || a.code.localeCompare(b.code);
      case 'newest':
      default:
        return b.year - a.year || Number(b.featured) - Number(a.featured) || a.code.localeCompare(b.code);
    }
  });

  return sorted;
}

/**
 * Selects similar projects prioritizing matching typology, then location,
 * then featured status. Strictly excludes `current.slug`.
 */
export function getSimilarProjects<T extends ProjectItem>(
  current: ProjectItem,
  allProjects: readonly T[],
  limit = 3
): T[] {
  const candidates = allProjects.filter((item) => item.slug !== current.slug);

  const scored = candidates.map((item) => {
    let score = 0;
    if (item.typology === current.typology) score += 4;
    if (item.location.toLowerCase() === current.location.toLowerCase()) score += 2;
    if (item.status === current.status) score += 1;
    if (item.featured) score += 0.5;
    const areaDelta = Math.abs(item.area - current.area);
    return { item, score, areaDelta };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.areaDelta - b.areaDelta;
  });

  return scored.slice(0, limit).map((entry) => entry.item);
}
