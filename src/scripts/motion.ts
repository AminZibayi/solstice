import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { CustomEase } from 'gsap/CustomEase';
import Lenis from 'lenis';
import { initTheme } from './theme';
import { initReveals, type RevealHandles } from './reveals';
import { initHorizontalStory } from './horizontal';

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
  const targets = Array.from(document.querySelectorAll<HTMLElement>('[data-site-header], [data-sundial]'));
  const surfaces = Array.from(document.querySelectorAll<HTMLElement>('[data-surface]'));

  const update = () => {
    const isDusk = root.dataset.theme === 'dusk';
    const scrolled = window.scrollY > 48;

    let tone: 'light' | 'dark' = isDusk ? 'dark' : 'light';
    if (!isDusk && surfaces.length) {
      const probeY = 48;
      for (const sec of surfaces) {
        const rect = sec.getBoundingClientRect();
        if (rect.top <= probeY && rect.bottom >= probeY) {
          tone = sec.dataset.surface === 'dark' ? 'dark' : 'light';
          break;
        }
      }
    }

    // Separate probe for vertical edge rail midpoint
    let railTone: 'light' | 'dark' = tone;
    if (!isDusk && surfaces.length) {
      const midY = window.innerHeight * 0.5;
      for (const sec of surfaces) {
        const rect = sec.getBoundingClientRect();
        if (rect.top <= midY && rect.bottom >= midY) {
          railTone = sec.dataset.surface === 'dark' ? 'dark' : 'light';
          break;
        }
      }
    }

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

  const footer = document.querySelector<HTMLElement>('footer');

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

function initInquiryTriggers(): (e: Event) => void {
  return (event: Event) => {
    const target = event.target as HTMLElement | null;
    const trigger = target?.closest<HTMLElement>('[data-open-inquiry]');
    if (!trigger) return;

    const dialog = document.getElementById('inquiry-dialog') as HTMLDialogElement | null;
    if (!dialog) return;

    event.preventDefault();
    const projectId = trigger.dataset.projectId || '';
    const projectTitle = trigger.dataset.projectTitle || '';

    const form = dialog.querySelector<HTMLFormElement>('form[data-inquiry-form]');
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

    if (typeof dialog.showModal === 'function' && !dialog.open) {
      dialog.showModal();
    }
  };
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

  ScrollTrigger.getAll().forEach((st) => st.kill());
}

function initLiveFlowerVideos(reducedMotion: boolean): () => void {
  const videos = Array.from(document.querySelectorAll<HTMLVideoElement>('[data-live-flower-video]'));
  if (!videos.length) return () => {};

  if (reducedMotion || typeof IntersectionObserver === 'undefined') {
    videos.forEach((v) => {
      try {
        v.pause();
      } catch {}
    });
    return () => {};
  }

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const video = entry.target as HTMLVideoElement;
        if (entry.isIntersecting) {
          video.play().catch(() => {
            // Silently keep poster visible if autoplay is blocked
          });
        } else {
          video.pause();
        }
      });
    },
    { rootMargin: '250px 0px', threshold: 0.01 },
  );

  videos.forEach((v) => observer.observe(v));
  return () => {
    observer.disconnect();
    videos.forEach((v) => {
      try {
        v.pause();
      } catch {}
    });
  };
}

export function initMotion(): void {
  teardown();

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  initTheme();

  globalAbort = new AbortController();
  const { signal } = globalAbort;

  document.addEventListener('click', initScrollToTop(), { signal });
  document.addEventListener('click', initInquiryTriggers(), { signal });

  const stopTone = initHeaderTone();
  const stopSunDial = initSunDial();
  const stopArcs = initMagneticArcs(reducedMotion);
  const stopVideos = initLiveFlowerVideos(reducedMotion);
  signal.addEventListener('abort', () => {
    stopTone();
    stopSunDial();
    stopArcs();
    stopVideos();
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

    activeLenis.on('scroll', (e: any) => {
      ScrollTrigger.update();
      scrollVelocity = typeof e.velocity === 'number' ? Math.max(-40, Math.min(40, e.velocity)) : 0;
    });

    tickerCb = (time: number, deltaTime: number) => {
      activeLenis?.raf(time * 1000);
      const dt = Math.min(deltaTime / 1000, 0.05);
      // Smoothly decay scroll velocity if Lenis isn't emitting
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

  cleanupReveals = initReveals(reducedMotion);
  cleanupHorizontal = initHorizontalStory(reducedMotion);

  // Stop Lenis when a modal dialog opens, resume on close
  const syncLenisWithDialogs = () => {
    const anyOpen = Boolean(document.querySelector('dialog[open]'));
    if (anyOpen) activeLenis?.stop();
    else activeLenis?.start();
  };
  const mutationObserver = new MutationObserver(syncLenisWithDialogs);
  mutationObserver.observe(document.body, { attributes: true, subtree: true, attributeFilter: ['open'] });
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
