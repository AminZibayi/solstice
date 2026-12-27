import gsap from 'gsap';
import { CustomEase } from 'gsap/CustomEase';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { initReveals, type RevealHandles } from './reveals';
import { initTheme } from './theme';

gsap.registerPlugin(ScrollTrigger, CustomEase);

// Signature architectural easing curves
CustomEase.create('loaderEase', '0.76, 0, 0.24, 1');
CustomEase.create('archEase', '0.22, 1, 0.36, 1');
CustomEase.create('editorialOut', '0.25, 1, 0.5, 1');

let activeLenis: Lenis | null = null;
let tickerCb: ((time: number, deltaTime: number) => void) | null = null;
let cleanupReveals: RevealHandles | null = null;
let cleanupHorizontal: (() => void) | null = null;
let globalAbort: AbortController | null = null;

function formatPercent(val: number, isFa: boolean): string {
  const clamped = Math.max(0, Math.min(100, Math.round(val)));
  const str = String(clamped).padStart(2, '0');
  if (!isFa) return str;
  const faDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return str.replace(/\d/g, (d) => faDigits[Number(d)] ?? d);
}

/**
 * Adaptive corner chrome tone detector.
 * - Dusk mode is ALWAYS dark-ground -> `data-header-tone="dark"` (ivory ink #F3F3EC).
 * - Dawn mode inspects the section under the top header band (y = 48px) for `data-surface="light" | "dark"`.
 */
function initHeaderTone(): () => void {
  const root = document.documentElement;
  const targets = Array.from(
    document.querySelectorAll<HTMLElement>('[data-site-header], [data-sundial]'),
  );
  const surfaces = Array.from(document.querySelectorAll<HTMLElement>('[data-surface]'));

  const getToneAtY = (probeY: number): 'light' | 'dark' => {
    if (root.dataset.theme === 'dusk') return 'dark';
    for (let i = surfaces.length - 1; i >= 0; i--) {
      const rect = surfaces[i].getBoundingClientRect();
      if (rect.top <= probeY && rect.bottom >= probeY) {
        return surfaces[i].dataset.surface === 'dark' ? 'dark' : 'light';
      }
    }
    return 'light';
  };

  const update = () => {
    const scrolled = window.scrollY > 48;
    const tone = getToneAtY(48);
    const railTone = getToneAtY(window.innerHeight * 0.5);

    targets.forEach((el) => {
      const isRail = el.hasAttribute('data-sundial');
      el.dataset.headerTone = isRail ? railTone : tone;
      el.dataset.scrolled = scrolled ? 'true' : 'false';
    });
  };

  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  document.addEventListener('solstice:themechange', update);
  update();

  return () => {
    window.removeEventListener('scroll', update);
    window.removeEventListener('resize', update);
    document.removeEventListener('solstice:themechange', update);
  };
}

/**
 * Razor-thin vertical edge Sun-Dial scroll rail + mobile floating corner ring.
 */
function initSunDial(): () => void {
  const els = Array.from(document.querySelectorAll<HTMLElement>('[data-sundial]'));
  if (!els.length) return () => {};

  const isFa = document.documentElement.lang === 'fa';
  const circumference = 2 * Math.PI * 22;

  const nodes = els.map((el) => ({
    el,
    arc: el.querySelector<SVGCircleElement>('[data-sundial-arc]'),
    orb: el.querySelector<SVGGElement>('[data-sundial-orb]'),
    thumb: el.querySelector<HTMLElement>('[data-sundial-thumb]'),
    pct: el.querySelector<HTMLElement>('[data-sundial-pct]'),
    topBtn: el.querySelector<HTMLButtonElement>('[data-sundial-top]'),
  }));

  const footer = document.querySelector<HTMLElement>('[data-site-footer], body > footer');

  const update = () => {
    const doc = document.documentElement;
    const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
    const scrollY = window.scrollY;
    const progress = Math.max(0, Math.min(1, scrollY / maxScroll));
    const pctNum = Math.round(progress * 100);
    const atEnd = pctNum >= 94;
    const footerVisible = footer
      ? footer.getBoundingClientRect().top <= window.innerHeight - 64
      : false;

    nodes.forEach(({ el, arc, orb, thumb, pct, topBtn }) => {
      if (arc) {
        arc.style.strokeDasharray = `${circumference}`;
        arc.style.strokeDashoffset = `${circumference * (1 - progress)}`;
      }
      if (orb) {
        orb.style.transform = `rotate(${progress * 360}deg)`;
      }
      if (thumb) {
        thumb.style.transform = `translateY(${progress * 100}%)`;
      }
      if (pct) {
        pct.textContent = formatPercent(pctNum, isFa);
      }
      el.dataset.atEnd = atEnd ? 'true' : 'false';
      el.dataset.footerNear = footerVisible ? 'true' : 'false';
      el.dataset.atTop = scrollY < 100 ? 'true' : 'false';
      if (topBtn) {
        topBtn.dataset.ready = pctNum >= 14 ? 'true' : 'false';
      }
    });
  };

  let ticking = false;
  const onScroll = () => {
    if (!ticking) {
      ticking = true;
      requestAnimationFrame(() => {
        update();
        ticking = false;
      });
    }
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  update();

  return () => {
    window.removeEventListener('scroll', onScroll);
    window.removeEventListener('resize', onScroll);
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

function initScrollToTop(): (e: Event) => void {
  return (event: Event) => {
    const target = event.target as HTMLElement | null;
    const btn = target?.closest<HTMLElement>('[data-scroll-top], [data-sundial-top]');
    if (!btn) return;
    event.preventDefault();
    if (activeLenis) {
      activeLenis.scrollTo(0, { duration: 1.1 });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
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

function teardown(): void {
  globalAbort?.abort();
  globalAbort = null;

  cleanupHorizontal?.();
  cleanupHorizontal = null;

  cleanupReveals?.cleanup();
  cleanupReveals = null;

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

  document.addEventListener('click', initScrollToTop(), { signal });
  initInquiryTriggers(signal);

  const stopTone = initHeaderTone();
  const stopSunDial = initSunDial();
  const stopArcs = initMagneticArcs(reducedMotion);
  const stopVideos = initLiveFlowerVideos(reducedMotion);
  const stopClouds = initDeferredClouds();
  initDuskHeroHydration(signal);
  signal.addEventListener('abort', () => {
    stopTone();
    stopSunDial();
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

    activeLenis.on('scroll', (e: { velocity?: number }) => {
      ScrollTrigger.update();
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

  // Defer scroll-reveal setup & conditional horizontal chunk off the critical initial frame to slash TBT
  scheduleIdle(() => {
    if (signal.aborted) return;
    cleanupReveals = initReveals(reducedMotion);
    if (document.querySelector('[data-horizontal-chapter]')) {
      import('./horizontal')
        .then(({ initHorizontalStory }) => {
          if (!signal.aborted) {
            cleanupHorizontal = initHorizontalStory(reducedMotion);
          }
        })
        .catch(() => {});
    }
  }, 600);

  // Stop Lenis when a modal dialog opens, resume on close
  const syncLenisWithDialogs = () => {
    const anyOpen = Boolean(document.querySelector('dialog[open]'));
    if (anyOpen) activeLenis?.stop();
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
    document.fonts.ready.then(() => ScrollTrigger.refresh());
  }
  window.addEventListener('load', () => ScrollTrigger.refresh(), { once: true, signal });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initMotion(), { once: true });
} else {
  initMotion();
}

document.addEventListener('astro:after-swap', () => initMotion());
