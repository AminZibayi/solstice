import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type Lenis from 'lenis';
import {
  formatPercent,
  formatPercentWithUnit,
  type Locale,
  progressToDisplayPercent,
} from '@/lib/i18n';
import {
  getFlowMeasureTarget,
  getTheme,
  measureSurfaceRegions,
  resolveSurfaceTone,
  type SurfaceRegion,
  type SurfaceTone,
} from './theme';

export interface SunDialControllerOptions {
  getLenis: () => Lenis | null;
  reducedMotion: boolean;
  onLayoutChange?: () => void;
}

export interface SunDialController {
  syncFromLenis: (scrollY: number, limit: number) => void;
  refresh: () => void;
  cleanup: () => void;
}

interface ChapterMetric {
  el: HTMLElement;
  id: string;
  label: string;
  top: number;
  bottom: number;
  ratio: number;
}

interface DesktopNodes {
  root: HTMLElement;
  scrubber: HTMLElement | null;
  track: HTMLElement | null;
  fill: HTMLElement | null;
  orb: HTMLElement | null;
  ticks: HTMLElement | null;
  pctValue: HTMLElement | null;
  tooltip: HTMLElement | null;
  tooltipChapter: HTMLElement | null;
  tooltipPct: HTMLElement | null;
  topBtn: HTMLButtonElement | null;
}

interface MobileNodes {
  root: HTMLElement;
  ring: HTMLElement | null;
  orb: HTMLElement | null;
  pctValue: HTMLElement | null;
  progressEl: HTMLProgressElement | null;
  topBtn: HTMLButtonElement | null;
}

const MIN_SCROLLABLE_PX = 8;
const TICK_SNAP_TOLERANCE_PX = 7;
const DRAG_THRESHOLD_PX = 3;
const FALLBACK_TRACK_HEIGHT = 152;
const SHOW_PROGRESS_THRESHOLD = 0.035;
const IDLE_FADE_MS = 2200;
const FOOTER_CLEARANCE_PX = 64;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function getDocumentLocale(): Locale {
  return document.documentElement.lang === 'fa' ? 'fa' : 'en';
}

function queryDesktopNodes(): DesktopNodes | null {
  const root = document.querySelector<HTMLElement>('aside[data-sundial="desktop"]');
  if (!root) return null;
  return {
    root,
    scrubber: root.querySelector<HTMLElement>('[data-sundial-scrubber]'),
    track: root.querySelector<HTMLElement>('[data-sundial-track]'),
    fill: root.querySelector<HTMLElement>('[data-sundial-fill]'),
    orb: root.querySelector<HTMLElement>('[data-sundial-orb]'),
    ticks: root.querySelector<HTMLElement>('[data-sundial-ticks]'),
    pctValue:
      root.querySelector<HTMLElement>('[data-sundial-pct-value]') ??
      root.querySelector<HTMLElement>('[data-sundial-pct]'),
    tooltip: root.querySelector<HTMLElement>('[data-sundial-tooltip]'),
    tooltipChapter: root.querySelector<HTMLElement>('[data-sundial-tooltip-chapter]'),
    tooltipPct: root.querySelector<HTMLElement>('[data-sundial-tooltip-pct]'),
    topBtn: root.querySelector<HTMLButtonElement>('[data-sundial-top]'),
  };
}

function queryMobileNodes(): MobileNodes | null {
  const root = document.querySelector<HTMLElement>('div[data-sundial="mobile"]');
  if (!root) return null;
  return {
    root,
    ring: root.querySelector<HTMLElement>('[data-sundial-ring]'),
    orb: root.querySelector<HTMLElement>('[data-sundial-orb]'),
    pctValue:
      root.querySelector<HTMLElement>('[data-sundial-pct-value]') ??
      root.querySelector<HTMLElement>('[data-sundial-pct]'),
    progressEl: root.querySelector<HTMLProgressElement>('[data-sundial-progress]'),
    topBtn: root.querySelector<HTMLButtonElement>('[data-sundial-top]'),
  };
}

function measureDocumentMetrics(): { maxScroll: number; viewportHeight: number } {
  const doc = document.documentElement;
  const body = document.body;
  const scrollHeight = Math.max(doc.scrollHeight, body ? body.scrollHeight : 0);
  const viewportHeight = doc.clientHeight || window.innerHeight;
  const maxScroll = Math.max(0, scrollHeight - viewportHeight);
  return { maxScroll, viewportHeight };
}

function measureChapters(maxScroll: number): ChapterMetric[] {
  const scrollY = window.scrollY;
  const els = document.querySelectorAll<HTMLElement>('main [data-chapter-label]');
  const result: ChapterMetric[] = [];

  for (let i = 0; i < els.length; i++) {
    const el = els[i];
    const label = el.dataset.chapterLabel?.trim();
    if (!label) continue;
    const rect = getFlowMeasureTarget(el).getBoundingClientRect();
    if (rect.height <= 0) continue;
    const rawTop = rect.top + scrollY;
    const rawBottom = rect.bottom + scrollY;
    const top = maxScroll > 0 ? clamp(rawTop, 0, maxScroll) : 0;
    const ratio = maxScroll > 0 ? clamp(top / maxScroll, 0, 1) : 0;
    result.push({
      el,
      id: el.id || '',
      label,
      top,
      bottom: rawBottom,
      ratio,
    });
  }

  if (result.length < 2) return [];
  result.sort((a, b) => a.top - b.top);
  return result;
}

export function initSunDialController(options: SunDialControllerOptions): SunDialController {
  const desktop = queryDesktopNodes();
  const mobile = queryMobileNodes();

  if (!desktop && !mobile) {
    return {
      syncFromLenis() {},
      refresh() {},
      cleanup() {},
    };
  }

  const locale = getDocumentLocale();
  const { getLenis, reducedMotion } = options;
  const abort = new AbortController();
  const { signal } = abort;
  const desktopMql = window.matchMedia('(min-width: 1024px)');

  let isDesktop = desktopMql.matches;
  let cachedMaxScroll = 0;
  let cachedViewportHeight = document.documentElement.clientHeight || window.innerHeight;
  let cachedTrackHeight = FALLBACK_TRACK_HEIGHT;
  let cachedFooterTop: number | null = null;
  let cachedStoryRange: { top: number; bottom: number } | null = null;
  let surfaceRegions: SurfaceRegion[] = [];
  let chapters: ChapterMetric[] = [];
  let tickEls: HTMLSpanElement[] = [];

  // Frame/render state
  let currentProgress = 0;
  let currentScrollY = 0;
  let activeChapterIndex = -1;
  let isScrollable = false;
  let scrollRafId: number | null = null;
  let measureRafId: number | null = null;

  // Auto-fade visibility state
  let hasScrolledSinceLoad = false;
  let isScrollActive = false;
  let isFooterReached = false;
  let isInStoryChapter = false;
  let isRootHovered = false;
  let isRootFocused = false;
  let isClickAwake = false;
  let idleTimerId: number | null = null;
  let clickAwakeTimerId: number | null = null;
  let lastDesktopVisible: boolean | null = null;
  let lastMobileVisible: boolean | null = null;
  let lastFooterNear: boolean | null = null;
  let lastInStory: boolean | null = null;

  // Dirty-checking caches (avoid redundant DOM/style writes)
  let lastRenderedProgress = -1;
  let lastRenderedScrollY = -1;
  let lastScrollable: boolean | null = null;
  let lastHasChapters: boolean | null = null;

  let lastDesktopPct = -1;
  let lastDesktopAriaNow = -1;
  let lastDesktopValueText = '';
  let lastDesktopTone: SurfaceTone | '' = '';
  let lastDesktopAtTop: boolean | null = null;
  let lastDesktopAtEnd: boolean | null = null;
  let lastDesktopTopReady: boolean | null = null;
  let lastTickActiveIdx = -2;

  let lastMobilePct = -1;
  let lastMobileValueText = '';
  let lastMobileTone: SurfaceTone | '' = '';
  let lastMobileAtTop: boolean | null = null;
  let lastMobileAtEnd: boolean | null = null;
  let lastMobileTopReady: boolean | null = null;

  // Pointer/hover/tooltip state
  let isPointerDown = false;
  let isDragging = false;
  let activePointerId: number | null = null;
  let pointerDownClientY = 0;
  let isHovering = false;
  let isFocused = false;
  let tooltipVisible = false;
  let tooltipDismissedByEsc = false;
  let lastTooltipChapter: string | null = null;
  let lastTooltipPct = '';
  let lastTooltipY = -9999;

  const setReady = (ready: boolean) => {
    const val = ready ? 'true' : 'false';
    if (desktop) desktop.root.dataset.sundialReady = val;
    if (mobile) mobile.root.dataset.sundialReady = val;
  };

  const syncVisibility = (force = false) => {
    const isInteracting = isRootHovered || isRootFocused || isDragging || isClickAwake;
    const pastTopThreshold = currentProgress >= SHOW_PROGRESS_THRESHOLD;
    const baseVisible =
      isScrollable &&
      (isInteracting ||
        (hasScrolledSinceLoad && isScrollActive && pastTopThreshold && !isFooterReached));
    const desktopVisible = baseVisible;
    const mobileVisible =
      isScrollable &&
      (isInteracting ||
        (hasScrolledSinceLoad &&
          isScrollActive &&
          pastTopThreshold &&
          !isFooterReached &&
          !isInStoryChapter));

    if (isFooterReached !== lastFooterNear || force) {
      const footerVal = isFooterReached ? 'true' : 'false';
      if (desktop) desktop.root.dataset.footerNear = footerVal;
      if (mobile) mobile.root.dataset.footerNear = footerVal;
      lastFooterNear = isFooterReached;
    }

    if (isInStoryChapter !== lastInStory || force) {
      if (mobile) mobile.root.dataset.inStory = isInStoryChapter ? 'true' : 'false';
      lastInStory = isInStoryChapter;
    }

    if (desktopVisible !== lastDesktopVisible || force) {
      if (desktop) desktop.root.dataset.visible = desktopVisible ? 'true' : 'false';
      lastDesktopVisible = desktopVisible;
    }

    if (mobileVisible !== lastMobileVisible || force) {
      if (mobile) mobile.root.dataset.visible = mobileVisible ? 'true' : 'false';
      lastMobileVisible = mobileVisible;
    }
  };

  const markScrollActivity = () => {
    hasScrolledSinceLoad = true;
    isScrollActive = true;
    if (idleTimerId !== null) {
      window.clearTimeout(idleTimerId);
    }
    idleTimerId = window.setTimeout(() => {
      idleTimerId = null;
      isScrollActive = false;
      syncVisibility();
    }, IDLE_FADE_MS);
  };

  const wakeFromInteraction = () => {
    isClickAwake = true;
    if (clickAwakeTimerId !== null) {
      window.clearTimeout(clickAwakeTimerId);
    }
    clickAwakeTimerId = window.setTimeout(() => {
      clickAwakeTimerId = null;
      isClickAwake = false;
      syncVisibility();
    }, IDLE_FADE_MS);
    syncVisibility();
  };

  const computeActiveChapterIndex = (scrollY: number, limit: number): number => {
    if (chapters.length < 2) return -1;
    if (scrollY <= 4) return 0;
    if (limit > 0 && scrollY >= limit - 4) return chapters.length - 1;
    const probeDocY = scrollY + Math.min(cachedViewportHeight * 0.28, 240);
    for (let i = chapters.length - 1; i >= 0; i--) {
      if (chapters[i].top <= probeDocY) return i;
    }
    return 0;
  };

  const syncTickDom = () => {
    if (!desktop) return;
    const hasChapters = chapters.length >= 2;
    if (hasChapters !== lastHasChapters) {
      desktop.root.dataset.hasChapters = hasChapters ? 'true' : 'false';
      lastHasChapters = hasChapters;
    }

    const host = desktop.ticks;
    if (!host) return;

    if (!hasChapters) {
      if (tickEls.length > 0) {
        host.textContent = '';
        tickEls = [];
        lastTickActiveIdx = -2;
      }
      return;
    }

    if (tickEls.length !== chapters.length) {
      const frag = document.createDocumentFragment();
      const nextTicks: HTMLSpanElement[] = [];
      for (let i = 0; i < chapters.length; i++) {
        const tick = document.createElement('span');
        tick.className = 'sundial-tick';
        tick.dataset.sundialTickIndex = String(i);
        tick.dataset.state = 'upcoming';
        tick.setAttribute('aria-hidden', 'true');
        tick.style.top = `${(chapters[i].ratio * 100).toFixed(3)}%`;
        frag.appendChild(tick);
        nextTicks.push(tick);
      }
      host.textContent = '';
      host.appendChild(frag);
      tickEls = nextTicks;
      lastTickActiveIdx = -2;
    } else {
      for (let i = 0; i < chapters.length; i++) {
        tickEls[i].style.top = `${(chapters[i].ratio * 100).toFixed(3)}%`;
      }
    }
  };

  const updateTickStates = (activeIdx: number, force = false) => {
    if (!tickEls.length) return;
    if (!force && activeIdx === lastTickActiveIdx) return;
    for (let i = 0; i < tickEls.length; i++) {
      const state = i < activeIdx ? 'passed' : i === activeIdx ? 'active' : 'upcoming';
      if (tickEls[i].dataset.state !== state) {
        tickEls[i].dataset.state = state;
      }
    }
    lastTickActiveIdx = activeIdx;
  };

  const setTooltipVisible = (visible: boolean) => {
    if (!desktop?.tooltip) return;
    if (tooltipVisible === visible) return;
    tooltipVisible = visible;
    desktop.tooltip.dataset.visible = visible ? 'true' : 'false';
    desktop.tooltip.setAttribute('aria-hidden', visible ? 'false' : 'true');
  };

  const hideTooltip = () => {
    setTooltipVisible(false);
  };

  const updateTooltip = (ratio: number, chapterLabel: string | null) => {
    if (!desktop?.tooltip || !isDesktop || !isScrollable || tooltipDismissedByEsc) {
      hideTooltip();
      return;
    }

    const displayPct = progressToDisplayPercent(ratio);
    const pctText = formatPercentWithUnit(displayPct, locale);
    const chapterText = chapterLabel ?? '';

    if (desktop.tooltipChapter && chapterText !== lastTooltipChapter) {
      desktop.tooltipChapter.textContent = chapterText;
      desktop.tooltipChapter.hidden = chapterText.length === 0;
      lastTooltipChapter = chapterText;
    }

    if (desktop.tooltipPct && pctText !== lastTooltipPct) {
      desktop.tooltipPct.textContent = pctText;
      lastTooltipPct = pctText;
    }

    const trackH = cachedTrackHeight || FALLBACK_TRACK_HEIGHT;
    const clampedY = clamp(ratio * trackH, 0, trackH);
    if (Math.abs(clampedY - lastTooltipY) >= 0.25) {
      desktop.tooltip.style.transform = `translate3d(0, ${clampedY.toFixed(1)}px, 0)`;
      lastTooltipY = clampedY;
    }

    setTooltipVisible(true);
  };

  const scrollToPosition = (targetY: number, opts?: { immediate?: boolean; duration?: number }) => {
    const clamped = clamp(targetY, 0, cachedMaxScroll);
    const immediate = Boolean(opts?.immediate) || reducedMotion;
    const lenis = getLenis();

    if (lenis) {
      if (immediate) {
        lenis.scrollTo(clamped, { immediate: true, force: true });
        render(clamped, cachedMaxScroll, false);
      } else {
        lenis.scrollTo(clamped, { duration: opts?.duration ?? 0.85, force: true });
      }
      return;
    }

    if (immediate) {
      window.scrollTo({
        top: clamped,
        behavior: reducedMotion ? 'auto' : ('instant' as ScrollBehavior),
      });
      render(clamped, cachedMaxScroll, false);
    } else {
      window.scrollTo({ top: clamped, behavior: 'smooth' });
    }
  };

  const render = (scrollYInput?: number, limitInput?: number, force = false) => {
    const limit =
      typeof limitInput === 'number' && Number.isFinite(limitInput) && limitInput > 0
        ? limitInput
        : cachedMaxScroll;

    const scrollable = limit >= MIN_SCROLLABLE_PX;
    isScrollable = scrollable;

    if (scrollable !== lastScrollable || force) {
      const val = scrollable ? 'true' : 'false';
      if (desktop) desktop.root.dataset.scrollable = val;
      if (mobile) mobile.root.dataset.scrollable = val;
      lastScrollable = scrollable;
      if (!scrollable) {
        hideTooltip();
      }
    }

    if (!scrollable) {
      currentProgress = 0;
      currentScrollY = 0;
      isFooterReached = false;
      isInStoryChapter = false;
      syncVisibility(force);
      return;
    }

    const rawScrollY =
      typeof scrollYInput === 'number' && Number.isFinite(scrollYInput)
        ? scrollYInput
        : window.scrollY;
    const scrollY = clamp(rawScrollY, 0, limit);
    const rawProgress = limit > 0 ? scrollY / limit : 0;
    const progress = rawProgress < 1e-5 ? 0 : rawProgress > 1 - 1e-5 ? 1 : rawProgress;

    if (
      !force &&
      Math.abs(progress - lastRenderedProgress) < 1e-5 &&
      Math.abs(scrollY - lastRenderedScrollY) < 0.05
    ) {
      return;
    }

    const movedByUser = hasInitialized && Math.abs(scrollY - lastRenderedScrollY) >= 0.5;

    lastRenderedProgress = progress;
    lastRenderedScrollY = scrollY;
    currentProgress = progress;
    currentScrollY = scrollY;

    if (movedByUser && progress >= SHOW_PROGRESS_THRESHOLD) {
      markScrollActivity();
    }

    isFooterReached =
      cachedFooterTop !== null &&
      scrollY + cachedViewportHeight - FOOTER_CLEARANCE_PX >= cachedFooterTop;
    // Hide mobile dial while #chapter-story's bottom hairline progress row occupies the corner
    isInStoryChapter =
      cachedStoryRange !== null &&
      scrollY + cachedViewportHeight > cachedStoryRange.top + 80 &&
      scrollY < cachedStoryRange.bottom - cachedViewportHeight + 12;
    syncVisibility(force);

    const displayPct = progressToDisplayPercent(progress);
    const atTop = progress <= 0.01;
    const atEnd = progress >= 0.95;
    const topReady = progress >= 0.08;
    const nextChapterIdx = computeActiveChapterIndex(scrollY, limit);
    activeChapterIndex = nextChapterIdx;
    const activeChapter = nextChapterIdx >= 0 ? chapters[nextChapterIdx] : null;
    const theme = getTheme();

    const pctDigits = formatPercent(displayPct, locale);
    const pctWithUnit = formatPercentWithUnit(displayPct, locale);
    const valueText = activeChapter ? `${pctWithUnit} — ${activeChapter.label}` : pctWithUnit;

    if (isDesktop && desktop) {
      const tone = resolveSurfaceTone(surfaceRegions, scrollY + cachedViewportHeight * 0.5, theme);
      if (tone !== lastDesktopTone || force) {
        desktop.root.dataset.headerTone = tone;
        lastDesktopTone = tone;
      }

      if (desktop.fill) {
        const scaleStr = progress === 0 ? '0' : progress === 1 ? '1' : progress.toFixed(5);
        desktop.fill.style.transform = `scaleY(${scaleStr})`;
      }

      if (desktop.orb) {
        const orbY = progress * cachedTrackHeight;
        desktop.orb.style.transform = `translate3d(0, ${orbY.toFixed(2)}px, 0)`;
      }

      if (desktop.pctValue && (displayPct !== lastDesktopPct || force)) {
        desktop.pctValue.textContent = pctDigits;
        lastDesktopPct = displayPct;
      }

      if (desktop.scrubber) {
        if (displayPct !== lastDesktopAriaNow || force) {
          desktop.scrubber.setAttribute('aria-valuenow', String(displayPct));
          lastDesktopAriaNow = displayPct;
        }
        if (valueText !== lastDesktopValueText || force) {
          desktop.scrubber.setAttribute('aria-valuetext', valueText);
          lastDesktopValueText = valueText;
        }
      }

      if (atTop !== lastDesktopAtTop || force) {
        desktop.root.dataset.atTop = atTop ? 'true' : 'false';
        lastDesktopAtTop = atTop;
      }
      if (atEnd !== lastDesktopAtEnd || force) {
        desktop.root.dataset.atEnd = atEnd ? 'true' : 'false';
        lastDesktopAtEnd = atEnd;
      }
      if (desktop.topBtn && (topReady !== lastDesktopTopReady || force)) {
        desktop.topBtn.dataset.ready = topReady ? 'true' : 'false';
        lastDesktopTopReady = topReady;
      }

      updateTickStates(nextChapterIdx, force);

      if (isFocused && !isHovering && !isDragging && !tooltipDismissedByEsc) {
        updateTooltip(progress, activeChapter ? activeChapter.label : null);
      }
    }

    if (!isDesktop && mobile) {
      const tone = resolveSurfaceTone(
        surfaceRegions,
        scrollY + Math.max(0, cachedViewportHeight - 40),
        theme,
      );
      if (tone !== lastMobileTone || force) {
        mobile.root.dataset.headerTone = tone;
        lastMobileTone = tone;
      }

      if (mobile.ring) {
        const pStr = progress === 0 ? '0' : progress === 1 ? '1' : progress.toFixed(5);
        mobile.ring.style.setProperty('--sundial-p', pStr);
      }

      if (mobile.orb) {
        mobile.orb.style.transform = `rotate(${(progress * 360).toFixed(2)}deg)`;
      }

      if (mobile.pctValue && (displayPct !== lastMobilePct || force)) {
        mobile.pctValue.textContent = pctDigits;
        lastMobilePct = displayPct;
      }

      if (mobile.progressEl) {
        if (mobile.progressEl.value !== displayPct || force) {
          mobile.progressEl.value = displayPct;
        }
        if (valueText !== lastMobileValueText || force) {
          mobile.progressEl.setAttribute('aria-valuetext', valueText);
          lastMobileValueText = valueText;
        }
      }

      if (atTop !== lastMobileAtTop || force) {
        mobile.root.dataset.atTop = atTop ? 'true' : 'false';
        lastMobileAtTop = atTop;
      }
      if (atEnd !== lastMobileAtEnd || force) {
        mobile.root.dataset.atEnd = atEnd ? 'true' : 'false';
        lastMobileAtEnd = atEnd;
      }
      if (mobile.topBtn && (topReady !== lastMobileTopReady || force)) {
        mobile.topBtn.dataset.ready = topReady ? 'true' : 'false';
        lastMobileTopReady = topReady;
      }
    }
  };

  let hasInitialized = false;

  const recomputeMetrics = () => {
    if (signal.aborted) return;

    const prevMaxScroll = cachedMaxScroll;
    const { maxScroll, viewportHeight } = measureDocumentMetrics();
    const maxScrollChanged = !hasInitialized || Math.abs(maxScroll - prevMaxScroll) > 1;
    cachedMaxScroll = maxScroll;
    cachedViewportHeight = viewportHeight;

    if (desktop?.track) {
      const measured = desktop.track.clientHeight;
      if (measured > 0) {
        cachedTrackHeight = measured;
      }
    }

    surfaceRegions = measureSurfaceRegions();
    chapters = measureChapters(maxScroll);
    const footerEl = document.querySelector<HTMLElement>('body > footer');
    cachedFooterTop = footerEl
      ? getFlowMeasureTarget(footerEl).getBoundingClientRect().top + window.scrollY
      : null;
    const storyEl = document.getElementById('chapter-story');
    if (storyEl) {
      const sRect = getFlowMeasureTarget(storyEl).getBoundingClientRect();
      cachedStoryRange =
        sRect.height > 0
          ? { top: sRect.top + window.scrollY, bottom: sRect.bottom + window.scrollY }
          : null;
    } else {
      cachedStoryRange = null;
    }
    syncTickDom();

    // Keep Lenis's internal scroll limit synchronized when dynamic heights change
    const lenis = getLenis();
    if (lenis && !isDragging && maxScrollChanged && Math.abs(lenis.limit - maxScroll) > 1) {
      lenis.resize();
    }

    if (hasInitialized && maxScrollChanged) {
      options.onLayoutChange?.();
    }

    // Sync tones on both roots on metrics refresh so switching breakpoints never flashes stale tone
    const theme = getTheme();
    const scrollY = window.scrollY;
    if (desktop) {
      const dTone = resolveSurfaceTone(surfaceRegions, scrollY + viewportHeight * 0.5, theme);
      desktop.root.dataset.headerTone = dTone;
      lastDesktopTone = dTone;
    }
    if (mobile) {
      const mTone = resolveSurfaceTone(
        surfaceRegions,
        scrollY + Math.max(0, viewportHeight - 40),
        theme,
      );
      mobile.root.dataset.headerTone = mTone;
      lastMobileTone = mTone;
    }

    hasInitialized = true;
    render(undefined, maxScroll, true);
  };

  const scheduleMeasure = () => {
    if (signal.aborted || measureRafId !== null) return;
    measureRafId = window.requestAnimationFrame(() => {
      measureRafId = null;
      recomputeMetrics();
    });
  };

  const scheduleNativeRender = () => {
    if (signal.aborted) return;
    const lenis = getLenis();
    if (lenis && lenis.isScrolling === 'smooth') return;
    if (scrollRafId !== null) return;
    scrollRafId = window.requestAnimationFrame(() => {
      scrollRafId = null;
      render(window.scrollY, cachedMaxScroll, false);
    });
  };

  // Interactive desktop scrubber handlers
  if (desktop?.scrubber) {
    const scrubber = desktop.scrubber;

    const getPointerMetrics = (clientY: number) => {
      const rect = (desktop.track ?? scrubber).getBoundingClientRect();
      const trackH = rect.height > 0 ? rect.height : cachedTrackHeight || FALLBACK_TRACK_HEIGHT;
      cachedTrackHeight = trackH;
      const localY = clamp(clientY - rect.top, 0, trackH);
      const ratio = trackH > 0 ? localY / trackH : 0;
      return { ratio, localY, trackH };
    };

    const findChapterNearLocalY = (localY: number, trackH: number): ChapterMetric | null => {
      if (chapters.length < 2 || trackH <= 0) return null;
      let nearest: ChapterMetric | null = null;
      let minDist = TICK_SNAP_TOLERANCE_PX + 0.001;
      for (let i = 0; i < chapters.length; i++) {
        const dist = Math.abs(chapters[i].ratio * trackH - localY);
        if (dist <= TICK_SNAP_TOLERANCE_PX && dist < minDist) {
          minDist = dist;
          nearest = chapters[i];
        }
      }
      return nearest;
    };

    const previewAtPointer = (clientY: number) => {
      const { ratio, localY, trackH } = getPointerMetrics(clientY);
      const snapped = findChapterNearLocalY(localY, trackH);
      if (snapped) {
        updateTooltip(snapped.ratio, snapped.label);
      } else {
        const chIdx = computeActiveChapterIndex(ratio * cachedMaxScroll, cachedMaxScroll);
        const ch = chIdx >= 0 ? chapters[chIdx] : null;
        updateTooltip(ratio, ch ? ch.label : null);
      }
      return { ratio, localY, trackH, snapped };
    };

    scrubber.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (!isScrollable) return;
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        isPointerDown = true;
        isDragging = false;
        activePointerId = e.pointerId;
        pointerDownClientY = e.clientY;
        tooltipDismissedByEsc = false;
        try {
          scrubber.setPointerCapture(e.pointerId);
        } catch {
          // Ignore synthetic pointer events that lack an active pointer ID
        }
        previewAtPointer(e.clientY);
      },
      { signal },
    );

    scrubber.addEventListener(
      'pointermove',
      (e: PointerEvent) => {
        if (!isScrollable) return;

        if (isPointerDown && e.pointerId === activePointerId) {
          const { ratio } = getPointerMetrics(e.clientY);
          if (!isDragging && Math.abs(e.clientY - pointerDownClientY) > DRAG_THRESHOLD_PX) {
            isDragging = true;
            desktop.root.dataset.scrubbing = 'true';
          }
          if (isDragging) {
            const targetY = ratio * cachedMaxScroll;
            scrollToPosition(targetY, { immediate: true });
            const chIdx = computeActiveChapterIndex(targetY, cachedMaxScroll);
            const ch = chIdx >= 0 ? chapters[chIdx] : null;
            updateTooltip(ratio, ch ? ch.label : null);
          }
          return;
        }

        if (e.pointerType !== 'touch') {
          isHovering = true;
          tooltipDismissedByEsc = false;
          previewAtPointer(e.clientY);
        }
      },
      { signal },
    );

    const finishPointer = (e: PointerEvent, commitClick: boolean) => {
      if (!isPointerDown || e.pointerId !== activePointerId) return;
      const wasDragging = isDragging;
      isPointerDown = false;
      isDragging = false;
      activePointerId = null;
      desktop.root.dataset.scrubbing = 'false';

      try {
        if (scrubber.hasPointerCapture(e.pointerId)) {
          scrubber.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore release failures on disconnected pointers
      }

      if (commitClick && !wasDragging && isScrollable) {
        const { ratio, localY, trackH } = getPointerMetrics(e.clientY);
        const snapped = findChapterNearLocalY(localY, trackH);
        const targetY = snapped ? snapped.top : ratio * cachedMaxScroll;
        scrollToPosition(targetY, { duration: 0.85 });
      }

      if (!isHovering && !isFocused) {
        hideTooltip();
      }
    };

    scrubber.addEventListener('pointerup', (e: PointerEvent) => finishPointer(e, true), { signal });
    scrubber.addEventListener('pointercancel', (e: PointerEvent) => finishPointer(e, false), {
      signal,
    });

    scrubber.addEventListener(
      'pointerenter',
      (e: PointerEvent) => {
        if (e.pointerType === 'touch' || !isScrollable) return;
        isHovering = true;
        tooltipDismissedByEsc = false;
        previewAtPointer(e.clientY);
      },
      { signal },
    );

    scrubber.addEventListener(
      'pointerleave',
      () => {
        isHovering = false;
        if (!isDragging && !isFocused) {
          hideTooltip();
        }
      },
      { signal },
    );

    scrubber.addEventListener(
      'focus',
      () => {
        const showFocusTooltip = scrubber.matches(':focus-visible');
        isFocused = showFocusTooltip;
        if (showFocusTooltip && isScrollable) {
          tooltipDismissedByEsc = false;
          const ch = activeChapterIndex >= 0 ? chapters[activeChapterIndex] : null;
          updateTooltip(currentProgress, ch ? ch.label : null);
        }
      },
      { signal },
    );

    scrubber.addEventListener(
      'blur',
      () => {
        isFocused = false;
        if (!isHovering && !isDragging) {
          hideTooltip();
        }
      },
      { signal },
    );

    scrubber.addEventListener(
      'keydown',
      (e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          tooltipDismissedByEsc = true;
          hideTooltip();
          return;
        }
        if (!isScrollable) return;

        const lenis = getLenis();
        const baseScrollY =
          lenis && lenis.isScrolling === 'smooth' ? lenis.targetScroll : currentScrollY;
        const baseProgress = cachedMaxScroll > 0 ? clamp(baseScrollY / cachedMaxScroll, 0, 1) : 0;
        const baseChapterIdx = computeActiveChapterIndex(baseScrollY, cachedMaxScroll);

        let targetY: number | null = null;
        let duration = 0.45;

        switch (e.key) {
          case 'ArrowDown':
            targetY = (baseProgress + 0.05) * cachedMaxScroll;
            duration = 0.35;
            break;
          case 'ArrowUp':
            targetY = (baseProgress - 0.05) * cachedMaxScroll;
            duration = 0.35;
            break;
          case 'PageDown':
            if (chapters.length >= 2) {
              const nextIdx = Math.min(chapters.length - 1, baseChapterIdx + 1);
              targetY =
                baseChapterIdx >= chapters.length - 1 ? cachedMaxScroll : chapters[nextIdx].top;
            } else {
              targetY = (baseProgress + 0.15) * cachedMaxScroll;
            }
            duration = 0.7;
            break;
          case 'PageUp':
            if (chapters.length >= 2) {
              const curChapter = chapters[Math.max(0, baseChapterIdx)];
              if (curChapter && baseScrollY > curChapter.top + 24) {
                targetY = curChapter.top;
              } else {
                const prevIdx = Math.max(0, baseChapterIdx - 1);
                targetY = chapters[prevIdx].top;
              }
            } else {
              targetY = (baseProgress - 0.15) * cachedMaxScroll;
            }
            duration = 0.7;
            break;
          case 'Home':
            targetY = 0;
            duration = 0.85;
            break;
          case 'End':
            targetY = cachedMaxScroll;
            duration = 0.85;
            break;
          default:
            return;
        }

        e.preventDefault();
        tooltipDismissedByEsc = false;
        isFocused = true;
        scrollToPosition(targetY, { duration });
      },
      { signal },
    );
  }

  // WCAG 1.4.13 dismissible tooltip on Escape even while hovered
  document.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.key === 'Escape' && tooltipVisible) {
        tooltipDismissedByEsc = true;
        hideTooltip();
      }
    },
    { signal },
  );

  const resetWakeForTopButton = (btn: HTMLButtonElement, isPointerClick: boolean) => {
    if (clickAwakeTimerId !== null) {
      window.clearTimeout(clickAwakeTimerId);
      clickAwakeTimerId = null;
    }
    isClickAwake = false;
    if (idleTimerId !== null) {
      window.clearTimeout(idleTimerId);
      idleTimerId = null;
    }
    isScrollActive = false;
    if (isPointerClick) {
      isRootFocused = false;
      isFocused = false;
      btn.blur();
    }
    syncVisibility();
  };

  // Desktop back-to-top button
  if (desktop?.topBtn) {
    const topBtn = desktop.topBtn;
    topBtn.addEventListener(
      'click',
      (e: MouseEvent) => {
        e.preventDefault();
        resetWakeForTopButton(topBtn, e.detail > 0);
        scrollToPosition(0, { duration: 1.0 });
      },
      { signal },
    );
  }

  // Mobile dial button: return to top when scrolled, or advance cleanly when at top
  if (mobile?.topBtn) {
    const topBtn = mobile.topBtn;
    topBtn.addEventListener(
      'click',
      (e: MouseEvent) => {
        e.preventDefault();
        if (!isScrollable) return;
        // First tap while hidden inside #chapter-story wakes the dial instead of jumping to top
        if (isInStoryChapter && !lastMobileVisible) {
          wakeFromInteraction();
          return;
        }
        const y = currentScrollY || window.scrollY;
        if (y > 40) {
          resetWakeForTopButton(topBtn, e.detail > 0);
          scrollToPosition(0, { duration: 1.0 });
        } else {
          const nextChapter = chapters.find((ch) => ch.top > 40);
          const target = nextChapter
            ? nextChapter.top
            : Math.min(cachedMaxScroll, Math.round(cachedViewportHeight * 0.85));
          scrollToPosition(target, { duration: 0.85 });
        }
      },
      { signal },
    );
  }

  const matchesFocusVisible = (el: EventTarget | null): boolean => {
    if (!(el instanceof Element)) return false;
    try {
      return el.matches(':focus-visible');
    } catch {
      return true;
    }
  };

  const isTopButtonTarget = (el: EventTarget | null): boolean => {
    return el instanceof Element && el.closest('[data-sundial-top]') !== null;
  };

  // Wake & keep visible when hovered, clicked, or keyboard-focused
  const attachRootVisibilityListeners = (root: HTMLElement) => {
    root.addEventListener(
      'pointerenter',
      (e: PointerEvent) => {
        if (e.pointerType === 'touch') return;
        isRootHovered = true;
        syncVisibility();
      },
      { signal },
    );
    root.addEventListener(
      'pointerleave',
      (e: PointerEvent) => {
        if (e.pointerType === 'touch') return;
        isRootHovered = false;
        syncVisibility();
      },
      { signal },
    );
    root.addEventListener(
      'pointerdown',
      (e: PointerEvent) => {
        if (isTopButtonTarget(e.target)) return;
        wakeFromInteraction();
      },
      { signal },
    );
    root.addEventListener(
      'click',
      (e: MouseEvent) => {
        if (isTopButtonTarget(e.target)) return;
        wakeFromInteraction();
      },
      { signal },
    );
    root.addEventListener(
      'focusin',
      (e: FocusEvent) => {
        if (!matchesFocusVisible(e.target)) return;
        isRootFocused = true;
        syncVisibility();
      },
      { signal },
    );
    root.addEventListener(
      'focusout',
      (e: FocusEvent) => {
        const nextTarget = e.relatedTarget as Node | null;
        if (!nextTarget || !root.contains(nextTarget)) {
          isRootFocused = false;
          syncVisibility();
        }
      },
      { signal },
    );
  };

  if (desktop) attachRootVisibilityListeners(desktop.root);
  if (mobile) attachRootVisibilityListeners(mobile.root);

  // Breakpoint change listener
  desktopMql.addEventListener(
    'change',
    (e: MediaQueryListEvent) => {
      isDesktop = e.matches;
      if (!isDesktop) hideTooltip();
      scheduleMeasure();
    },
    { signal },
  );

  // Scroll, resize, theme, details toggle, BFCache, and ScrollTrigger refresh hooks
  window.addEventListener('scroll', scheduleNativeRender, { passive: true, signal });
  window.addEventListener('resize', scheduleMeasure, { passive: true, signal });
  window.addEventListener('load', scheduleMeasure, { once: true, signal });
  window.addEventListener('pageshow', scheduleMeasure, { signal });
  document.addEventListener('solstice:themechange', scheduleMeasure, { signal });
  document.addEventListener('toggle', scheduleMeasure, { capture: true, signal });
  ScrollTrigger.addEventListener('refresh', scheduleMeasure);

  const resizeObserver =
    typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleMeasure) : null;
  if (resizeObserver) {
    resizeObserver.observe(document.documentElement);
    if (document.body) resizeObserver.observe(document.body);
  }

  if (document.fonts?.ready) {
    document.fonts.ready.then(() => {
      if (!signal.aborted) scheduleMeasure();
    });
  }

  // Initial synchronous measurement & activation
  setReady(true);
  recomputeMetrics();

  return {
    syncFromLenis(scrollY: number, limit: number) {
      if (signal.aborted) return;
      render(scrollY, limit > 0 ? limit : cachedMaxScroll, false);
    },
    refresh() {
      scheduleMeasure();
    },
    cleanup() {
      abort.abort();
      if (scrollRafId !== null) {
        window.cancelAnimationFrame(scrollRafId);
        scrollRafId = null;
      }
      if (measureRafId !== null) {
        window.cancelAnimationFrame(measureRafId);
        measureRafId = null;
      }
      if (idleTimerId !== null) {
        window.clearTimeout(idleTimerId);
        idleTimerId = null;
      }
      if (clickAwakeTimerId !== null) {
        window.clearTimeout(clickAwakeTimerId);
        clickAwakeTimerId = null;
      }
      resizeObserver?.disconnect();
      ScrollTrigger.removeEventListener('refresh', scheduleMeasure);
    },
  };
}
