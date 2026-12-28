import gsap from 'gsap';
import { CustomEase } from 'gsap/CustomEase';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { initReveals, type RevealHandles } from './reveals';
import { initSunDialController, type SunDialController } from './sundial';
import { initTextChoreography } from './text-choreography';
import {
  getTheme,
  initTheme,
  measureSurfaceRegions,
  resolveSurfaceTone,
  type SurfaceRegion,
  type SurfaceTone,
} from './theme';

gsap.registerPlugin(ScrollTrigger, CustomEase);

// Signature architectural easing curves
CustomEase.create('loaderEase', '0.76, 0, 0.24, 1');
CustomEase.create('archEase', '0.22, 1, 0.36, 1');
CustomEase.create('editorialOut', '0.25, 1, 0.5, 1');
CustomEase.create('diveIn', '0.6, 0, 0, 1');
CustomEase.create('eraInOut', '0.75, 0, 0.25, 1');
CustomEase.create('eraOut', '0.25, 1, 0.5, 1');

interface HeaderToneController {
  sync: (scrollY?: number, force?: boolean) => void;
  refresh: () => void;
  cleanup: () => void;
}

let activeLenis: Lenis | null = null;
let tickerCb: ((time: number, deltaTime: number) => void) | null = null;
let cleanupReveals: RevealHandles | null = null;
let cleanupText: (() => void) | null = null;
let cleanupHorizontal: (() => void) | null = null;
let sunDialController: SunDialController | null = null;
let headerToneController: HeaderToneController | null = null;
let globalAbort: AbortController | null = null;
let preloaderCleanup: (() => void) | null = null;
let preloaderLocked = false;

/**
 * Adaptive corner chrome tone detector for `[data-site-header]`.
 * Uses cached document-flow `[data-surface]` regions (recomputed on resize / ScrollTrigger refresh)
 * so scrolling performs zero per-frame `getBoundingClientRect()` reads.
 * - Dusk mode is ALWAYS dark-ground -> `data-header-tone="dark"` (ivory ink).
 * - Dawn mode probes the topmost section under the floating header band (y = 48px).
 */
function initHeaderTone(getLenis: () => Lenis | null): HeaderToneController {
  const targets = Array.from(document.querySelectorAll<HTMLElement>('[data-site-header]'));
  if (!targets.length) {
    return {
      sync() {},
      refresh() {},
      cleanup() {},
    };
  }

  const abort = new AbortController();
  const { signal } = abort;
  let regions: SurfaceRegion[] = [];
  let lastTone: SurfaceTone | '' = '';
  let lastScrolled: boolean | null = null;
  let scrollRafId: number | null = null;
  let measureRafId: number | null = null;

  const sync = (scrollYInput?: number, force = false) => {
    const scrollY =
      typeof scrollYInput === 'number' && Number.isFinite(scrollYInput)
        ? scrollYInput
        : window.scrollY;
    const scrolled = scrollY > 48;
    const tone = resolveSurfaceTone(regions, scrollY + 48, getTheme());

    if (!force && tone === lastTone && scrolled === lastScrolled) return;
    lastTone = tone;
    lastScrolled = scrolled;

    const scrolledStr = scrolled ? 'true' : 'false';
    for (let i = 0; i < targets.length; i++) {
      const el = targets[i];
      if (el.dataset.headerTone !== tone) el.dataset.headerTone = tone;
      if (el.dataset.scrolled !== scrolledStr) el.dataset.scrolled = scrolledStr;
    }
  };

  const recompute = () => {
    if (signal.aborted) return;
    regions = measureSurfaceRegions();
    sync(undefined, true);
  };

  const scheduleMeasure = () => {
    if (signal.aborted || measureRafId !== null) return;
    measureRafId = window.requestAnimationFrame(() => {
      measureRafId = null;
      recompute();
    });
  };

  const onNativeScroll = () => {
    if (signal.aborted) return;
    const lenis = getLenis();
    if (lenis && lenis.isScrolling === 'smooth') return;
    if (scrollRafId !== null) return;
    scrollRafId = window.requestAnimationFrame(() => {
      scrollRafId = null;
      sync(window.scrollY, false);
    });
  };

  window.addEventListener('scroll', onNativeScroll, { passive: true, signal });
  window.addEventListener('resize', scheduleMeasure, { passive: true, signal });
  window.addEventListener('pageshow', scheduleMeasure, { signal });
  document.addEventListener('solstice:themechange', scheduleMeasure, { signal });
  ScrollTrigger.addEventListener('refresh', scheduleMeasure);

  recompute();

  return {
    sync,
    refresh: scheduleMeasure,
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
      ScrollTrigger.removeEventListener('refresh', scheduleMeasure);
    },
  };
}

/**
 * Magnetic circular SVG `data-arc` CTA rings (pointer hover/focus + smooth arc draw).
 */
function initMagneticArcs(reducedMotion: boolean): () => void {
  const buttons = Array.from(document.querySelectorAll<HTMLElement>('[data-arc-cta]'));
  if (!buttons.length || reducedMotion) return () => {};

  const abort = new AbortController();
  const { signal } = abort;
  const canHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  buttons.forEach((btn) => {
    if (!canHover) return;
    const xTo = gsap.quickTo(btn, 'x', { duration: 0.45, ease: 'power3.out' });
    const yTo = gsap.quickTo(btn, 'y', { duration: 0.45, ease: 'power3.out' });

    btn.addEventListener(
      'pointermove',
      (e) => {
        const rect = btn.getBoundingClientRect();
        const relX = (e.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
        const relY = (e.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
        xTo(relX * 10);
        yTo(relY * 10);
      },
      { signal },
    );
    btn.addEventListener(
      'pointerleave',
      () => {
        xTo(0);
        yTo(0);
      },
      { signal },
    );
  });

  return () => abort.abort();
}

function initScrollToTop(reducedMotion: boolean): (e: Event) => void {
  return (event: Event) => {
    const target = event.target as HTMLElement | null;
    const btn = target?.closest<HTMLElement>('[data-scroll-top]');
    if (!btn) return;
    event.preventDefault();
    if (activeLenis && !reducedMotion) {
      activeLenis.scrollTo(0, { duration: 1.1 });
    } else {
      window.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });
    }
  };
}

function initInquiryTriggers(signal: AbortSignal): void {
  let lastTrigger: HTMLElement | null = null;
  const dialog = document.getElementById('inquiry-dialog') as HTMLDialogElement | null;

  if (dialog) {
    dialog.addEventListener(
      'close',
      () => {
        const statusBox = dialog.querySelector<HTMLElement>('[data-form-status]');
        if (statusBox) statusBox.hidden = true;
        if (lastTrigger?.isConnected) {
          lastTrigger.focus();
        }
        lastTrigger = null;
      },
      { signal },
    );
  }

  document.addEventListener(
    'click',
    (event: Event) => {
      const target = event.target as HTMLElement | null;
      const trigger = target?.closest<HTMLElement>('[data-open-inquiry]');
      if (!trigger) return;

      const modal = document.getElementById('inquiry-dialog') as HTMLDialogElement | null;
      if (!modal) return;

      event.preventDefault();
      lastTrigger = trigger;

      // Close mobile nav-drawer before opening modal so focus & backdrop never race
      const drawer = document.getElementById('nav-drawer') as HTMLDialogElement | null;
      if (drawer?.open) {
        drawer.close();
      }

      const projectId = trigger.dataset.projectId || '';
      const projectTitle = trigger.dataset.projectTitle || '';

      const form = modal.querySelector<HTMLFormElement>('form[data-inquiry-form]');
      if (form) {
        const idInput = form.querySelector<HTMLInputElement>('input[name="project_id"]');
        const titleInput = form.querySelector<HTMLInputElement>('input[name="project_title"]');
        const badge = form.querySelector<HTMLElement>('[data-project-badge]');
        const badgeText = form.querySelector<HTMLElement>('[data-project-badge-text]');

        if (idInput) idInput.value = projectId;
        if (titleInput) titleInput.value = projectTitle;

        if (badge && badgeText) {
          if (projectId || projectTitle) {
            badgeText.textContent = [projectId, projectTitle].filter(Boolean).join(' · ');
            badge.hidden = false;
          } else {
            badge.hidden = true;
            badgeText.textContent = '';
          }
        }
      }

      if (typeof modal.showModal === 'function' && !modal.open) {
        modal.showModal();
      }
    },
    { signal },
  );
}

/**
 * Synchronous anti-FOUC preloader: concentric arch portal bloom synced to Hero scale-in.
 * The veil itself is painted before first paint via `:root[data-preloading]`; this drives its exit.
 */
function runPreloaderBloom(): void {
  const root = document.documentElement;
  const mode = root.dataset.preloading;
  const preloader = document.getElementById('solstice-preloader');

  if (!preloader || !mode) {
    if (mode) delete root.dataset.preloading;
    preloaderLocked = false;
    return;
  }

  preloaderLocked = true;
  activeLenis?.stop();

  const heroMedia = document.querySelector<HTMLElement>('[data-hero-media]');
  if (heroMedia) {
    gsap.set(heroMedia, { scale: 0.78, transformOrigin: 'center top' });
  }

  const cutout = preloader.querySelector<SVGRectElement>('[data-portal-cutout]');
  const ring1 = preloader.querySelector<SVGRectElement>('[data-petal-ring="1"]');
  const ring2 = preloader.querySelector<SVGRectElement>('[data-petal-ring="2"]');
  const track = preloader.querySelector<HTMLElement>('[data-preloader-track]');
  const ui = preloader.querySelector<HTMLElement>('[data-preloader-ui]');
  const skipBtn = preloader.querySelector<HTMLElement>('[data-preloader-skip]');
  const isIntro = mode === 'intro';

  let finished = false;
  let cancelled = false;
  let tl: gsap.core.Timeline | null = null;
  let phase3Tween: gsap.core.Timeline | null = null;
  let readyTimer: number | null = null;
  let heroRevealed = false;

  const dispatchHeroReveal = () => {
    if (heroRevealed) return;
    heroRevealed = true;
    window.dispatchEvent(new CustomEvent('solstice:hero-reveal'));
  };

  const cleanup = () => {
    if (readyTimer !== null) {
      window.clearTimeout(readyTimer);
      readyTimer = null;
    }
    window.removeEventListener('keydown', onKeyDown);
    skipBtn?.removeEventListener('click', skip);
    tl?.kill();
    tl = null;
    phase3Tween = null;
    preloaderCleanup = null;
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    cleanup();

    try {
      sessionStorage.setItem('solstice_preloader_v3', '1');
    } catch {}

    delete root.dataset.preloading;
    preloader.remove();
    preloaderLocked = false;

    dispatchHeroReveal();
    window.dispatchEvent(new CustomEvent('solstice:preloader-done'));

    activeLenis?.start();
    ScrollTrigger.refresh();
  };

  const skip = () => {
    if (finished) return;
    if (tl) {
      tl.progress(1);
    }
    finish();
  };

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      skip();
    }
  }

  window.addEventListener('keydown', onKeyDown);
  skipBtn?.addEventListener('click', skip);

  preloaderCleanup = () => {
    cancelled = true;
    cleanup();
    preloaderLocked = false;
  };

  // Raycast readiness (fonts + eager hero decode) capped at 1100ms so slow networks never stall
  const fontsReady = document.fonts?.ready ?? Promise.resolve();
  const heroImg = document.querySelector<HTMLImageElement>('[data-hero-media] img');
  const heroImgDecode =
    heroImg && typeof heroImg.decode === 'function'
      ? heroImg.decode().catch(() => {})
      : Promise.resolve();

  const readinessTimeout = new Promise<void>((resolve) => {
    readyTimer = window.setTimeout(resolve, 1100);
  });

  void Promise.race([Promise.all([fontsReady, heroImgDecode]), readinessTimeout]).then(() => {
    if (cancelled || finished) return;
    if (readyTimer !== null) {
      window.clearTimeout(readyTimer);
      readyTimer = null;
    }

    const proxy = { w: 288, y: 720 };

    const applyPortal = () => {
      const half = proxy.w / 2;
      if (cutout) {
        cutout.setAttribute('x', String(600 - half));
        cutout.setAttribute('y', String(proxy.y));
        cutout.setAttribute('width', String(proxy.w));
        cutout.setAttribute('rx', String(half));
        cutout.setAttribute('ry', String(half));
      }
      if (ring1) {
        ring1.setAttribute('x', String(600 - half - 8));
        ring1.setAttribute('y', String(proxy.y - 8));
        ring1.setAttribute('width', String(proxy.w + 16));
        ring1.setAttribute('rx', String(half + 8));
        ring1.setAttribute('ry', String(half + 8));
      }
      if (ring2) {
        ring2.setAttribute('x', String(600 - half - 26));
        ring2.setAttribute('y', String(proxy.y - 20));
        ring2.setAttribute('width', String(proxy.w + 52));
        ring2.setAttribute('rx', String(half + 26));
        ring2.setAttribute('ry', String(half + 26));
      }
    };

    applyPortal();

    tl = gsap.timeline({ onComplete: finish });

    // Phase 1 (Intro only): vertical solar track fills, then UI recedes
    if (isIntro) {
      if (track) {
        track.style.scale = 'none';
        tl.fromTo(track, { scaleY: 0 }, { scaleY: 1, duration: 0.95, ease: 'loaderEase' }, 0);
      }
      if (ui) {
        tl.to(ui, { opacity: 0, y: -24, duration: 0.38, ease: 'power2.in' }, 0.95);
      }
    }

    // Phase 2: arch rise begins as the track completes, overlapping the UI fade
    tl.to(
      proxy,
      {
        w: 432,
        y: 108,
        duration: 0.78,
        ease: 'eraInOut',
        onUpdate: applyPortal,
      },
      isIntro ? 0.95 : 0,
    );

    // Phase 3: portal bloom + hero scale-in (overlapping by 0.1s)
    phase3Tween = tl.to(
      proxy,
      {
        w: 1780,
        y: -640,
        duration: 1.05,
        ease: 'diveIn',
        onUpdate: () => {
          applyPortal();
          if (phase3Tween && phase3Tween.progress() >= 0.35) {
            dispatchHeroReveal();
          }
        },
      },
      '-=0.1',
    );

    if (heroMedia) {
      tl.to(heroMedia, { scale: 1, duration: 1.0, ease: 'eraOut' }, '<');
    }
  });
}

function teardown(): void {
  preloaderCleanup?.();
  preloaderCleanup = null;
  preloaderLocked = false;

  globalAbort?.abort();
  globalAbort = null;

  sunDialController?.cleanup();
  sunDialController = null;

  headerToneController?.cleanup();
  headerToneController = null;

  cleanupHorizontal?.();
  cleanupHorizontal = null;

  cleanupReveals?.cleanup();
  cleanupReveals = null;

  cleanupText?.();
  cleanupText = null;

  if (tickerCb) {
    gsap.ticker.remove(tickerCb);
    tickerCb = null;
  }

  activeLenis?.destroy();
  activeLenis = null;

  ScrollTrigger.getAll().forEach((st) => {
    st.kill();
  });
}

function scheduleIdle(cb: () => void, timeoutMs = 600): void {
  const win = window as Window & {
    requestIdleCallback?: (fn: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof win.requestIdleCallback === 'function') {
    win.requestIdleCallback(cb, { timeout: timeoutMs });
  } else {
    window.setTimeout(cb, 0);
  }
}

function hydrateVideoPoster(video: HTMLVideoElement): void {
  const poster = video.dataset.poster;
  if (poster && !video.poster) {
    video.poster = poster;
    delete video.dataset.poster;
  }
}

function initLiveFlowerVideos(reducedMotion: boolean): () => void {
  const videos = Array.from(
    document.querySelectorAll<HTMLVideoElement>('[data-live-flower-video]'),
  );
  if (!videos.length) return () => {};

  if (typeof IntersectionObserver === 'undefined') {
    videos.forEach((v) => {
      hydrateVideoPoster(v);
      if (!reducedMotion) {
        v.play().catch(() => {});
      }
    });
    return () => {};
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const video = entry.target as HTMLVideoElement;
        if (entry.isIntersecting) {
          hydrateVideoPoster(video);
          if (!reducedMotion) {
            video.play().catch(() => {
              // Keep poster visible if autoplay is blocked
            });
          }
        } else {
          video.pause();
        }
      });
    },
    { rootMargin: '600px 0px', threshold: 0.01 },
  );

  videos.forEach((v) => {
    observer.observe(v);
  });
  return () => {
    observer.disconnect();
    videos.forEach((v) => {
      try {
        v.pause();
      } catch {}
    });
  };
}

function initDeferredClouds(): () => void {
  const imgs = Array.from(document.querySelectorAll<HTMLImageElement>('img[data-cloud-src]'));
  if (!imgs.length) return () => {};

  const hydrate = (img: HTMLImageElement) => {
    const src = img.dataset.cloudSrc;
    if (src && !img.getAttribute('src')) {
      img.src = src;
      delete img.dataset.cloudSrc;
    }
  };

  if (typeof IntersectionObserver === 'undefined') {
    imgs.forEach((img) => {
      hydrate(img);
    });
    return () => {};
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          const img = entry.target as HTMLImageElement;
          hydrate(img);
          observer.unobserve(img);
        }
      });
    },
    { rootMargin: '800px 0px', threshold: 0.01 },
  );

  imgs.forEach((img) => {
    observer.observe(img);
  });
  return () => observer.disconnect();
}

function initDuskHeroHydration(signal: AbortSignal): void {
  const duskPicture = document.querySelector<HTMLPictureElement>('[data-hero-dusk-picture]');
  if (!duskPicture) return;

  let hydrated = false;
  const hydrate = () => {
    if (hydrated) return;
    hydrated = true;
    const isMobile = window.matchMedia('(max-width: 767px)').matches;
    duskPicture.querySelectorAll<HTMLSourceElement>('source[data-srcset]').forEach((srcEl) => {
      if (srcEl.dataset.srcset) {
        srcEl.srcset = srcEl.dataset.srcset;
        delete srcEl.dataset.srcset;
      }
    });
    const img = duskPicture.querySelector<HTMLImageElement>('img[data-src]');
    if (img) {
      const targetSrc = (isMobile && img.dataset.mobileSrc) || img.dataset.src;
      if (targetSrc) {
        img.src = targetSrc;
      }
      delete img.dataset.src;
      delete img.dataset.mobileSrc;
    }
  };

  if (document.documentElement.dataset.theme === 'dusk') {
    hydrate();
    return;
  }

  document.addEventListener(
    'solstice:themechange',
    (e) => {
      const detail = (e as CustomEvent<{ theme?: string }>).detail;
      if (detail?.theme === 'dusk') hydrate();
    },
    { signal },
  );

  scheduleIdle(() => {
    if (!signal.aborted) hydrate();
  }, 3500);
}

export function initMotion(): void {
  teardown();

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  initTheme();

  globalAbort = new AbortController();
  const { signal } = globalAbort;

  document.addEventListener('click', initScrollToTop(reducedMotion), { signal });
  initInquiryTriggers(signal);

  const stopArcs = initMagneticArcs(reducedMotion);
  const stopVideos = initLiveFlowerVideos(reducedMotion);
  const stopClouds = initDeferredClouds();
  initDuskHeroHydration(signal);
  signal.addEventListener('abort', () => {
    stopArcs();
    stopVideos();
    stopClouds();
  });

  // Scroll-velocity-driven continuous emblem rotation (~24deg/s base speed)
  const spinEmblems = Array.from(document.querySelectorAll<HTMLElement>('[data-spin-emblem]'));
  let emblemAngle = 0;
  let lastScrollY = window.scrollY;
  let scrollVelocity = 0;

  if (!reducedMotion) {
    activeLenis = new Lenis({
      duration: 1.1,
      smoothWheel: true,
      touchMultiplier: 1.35,
      autoRaf: false,
    });

    activeLenis.on('scroll', (e: Lenis) => {
      ScrollTrigger.update();
      sunDialController?.syncFromLenis(e.scroll, e.limit);
      headerToneController?.sync(e.scroll);
      scrollVelocity = typeof e.velocity === 'number' ? Math.max(-40, Math.min(40, e.velocity)) : 0;
    });

    tickerCb = (time: number, deltaTime: number) => {
      activeLenis?.raf(time * 1000);
      const dt = Math.min(deltaTime / 1000, 0.05);
      const currentY = window.scrollY;
      const dy = currentY - lastScrollY;
      lastScrollY = currentY;
      scrollVelocity = scrollVelocity * 0.9 + dy * 0.15;

      if (spinEmblems.length) {
        const dirSign = document.documentElement.dir === 'rtl' ? -1 : 1;
        const speed = 24 * dirSign + Math.max(-180, Math.min(180, scrollVelocity * 6));
        emblemAngle = (emblemAngle + speed * dt) % 36000;
        const tf = `rotate(${emblemAngle.toFixed(2)}deg)`;
        for (let i = 0; i < spinEmblems.length; i++) {
          spinEmblems[i].style.transform = tf;
        }
      }
    };
    gsap.ticker.add(tickerCb);
    gsap.ticker.lagSmoothing(0);
  }

  if (reducedMotion) {
    delete document.documentElement.dataset.preloading;
    preloaderLocked = false;
  } else {
    runPreloaderBloom();
  }

  // Register scroll-reveal + text choreography immediately on boot (no 600ms idle pop-in);
  // only the heavy horizontal-story chunk stays deferred off the critical frame.
  if (!signal.aborted) {
    cleanupReveals = initReveals(reducedMotion);
    cleanupText = initTextChoreography(reducedMotion);
  }
  if (document.querySelector('[data-horizontal-chapter]')) {
    scheduleIdle(() => {
      if (signal.aborted) return;
      import('./horizontal')
        .then(({ initHorizontalStory }) => {
          if (!signal.aborted) {
            cleanupHorizontal = initHorizontalStory(reducedMotion);
          }
        })
        .catch(() => {});
    }, 600);
  }

  // Mount tone and SunDial controllers AFTER ScrollTrigger pin-spacers are created
  headerToneController = initHeaderTone(() => activeLenis);
  sunDialController = initSunDialController({
    getLenis: () => activeLenis,
    reducedMotion,
    onLayoutChange: () => headerToneController?.refresh(),
  });

  // Stop Lenis when a modal dialog opens, resume on close
  const syncLenisWithDialogs = () => {
    const anyOpen = Boolean(document.querySelector('dialog[open]'));
    if (anyOpen || preloaderLocked) activeLenis?.stop();
    else activeLenis?.start();
  };
  const mutationObserver = new MutationObserver(syncLenisWithDialogs);
  mutationObserver.observe(document.body, {
    attributes: true,
    subtree: true,
    attributeFilter: ['open'],
  });
  signal.addEventListener('abort', () => mutationObserver.disconnect());

  if (document.fonts?.ready) {
    document.fonts.ready.then(() => {
      if (signal.aborted) return;
      ScrollTrigger.refresh();
      headerToneController?.refresh();
      sunDialController?.refresh();
    });
  }
  window.addEventListener(
    'load',
    () => {
      if (signal.aborted) return;
      ScrollTrigger.refresh();
      headerToneController?.refresh();
      sunDialController?.refresh();
    },
    { once: true, signal },
  );
}

let initializedBody: HTMLElement | null = null;

function bootMotion(): void {
  if (initializedBody === document.body) return;
  initializedBody = document.body;
  initMotion();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootMotion, { once: true });
} else {
  bootMotion();
}

document.addEventListener('astro:after-swap', () => {
  initializedBody = document.body;
  initMotion();
});

document.addEventListener('astro:page-load', () => {
  bootMotion();
});
