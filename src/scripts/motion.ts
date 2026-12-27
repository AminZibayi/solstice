import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { initTheme } from './theme';
import { initReveals, type RevealHandles } from './reveals';
import { initHorizontalStory } from './horizontal';

gsap.registerPlugin(ScrollTrigger);

let activeLenis: Lenis | null = null;
let tickerCb: ((time: number) => void) | null = null;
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

function initSunDial(): () => void {
  const els = Array.from(document.querySelectorAll<HTMLElement>('[data-sundial]'));
  if (!els.length) return () => {};

  const isFa = document.documentElement.lang === 'fa';
  const rings = els.map((el) => ({
    el,
    arc: el.querySelector<SVGCircleElement>('[data-sundial-arc]'),
    orb: el.querySelector<SVGGElement>('[data-sundial-orb]'),
    pct: el.querySelector<HTMLElement>('[data-sundial-pct]'),
    chapter: el.querySelector<HTMLElement>('[data-sundial-chapter]'),
    topBtn: el.querySelector<HTMLButtonElement>('[data-sundial-top]'),
  }));

  const chapters = Array.from(document.querySelectorAll<HTMLElement>('[data-chapter-label]'));
  const footer = document.querySelector<HTMLElement>('footer');
  const circumference = 2 * Math.PI * 22; // matches r="22"

  const update = () => {
    const doc = document.documentElement;
    const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
    const scrollY = window.scrollY;
    const progress = Math.max(0, Math.min(1, scrollY / maxScroll));
    const pctNum = Math.round(progress * 100);
    const footerNearBottom = footer
      ? footer.getBoundingClientRect().top <= window.innerHeight - 88
      : false;
    const hiddenDesktop = scrollY < 120 || progress >= 0.96 || footerNearBottom;

    let activeLabel = '';
    const midY = window.innerHeight * 0.42;
    for (const ch of chapters) {
      const rect = ch.getBoundingClientRect();
      if (rect.top <= midY && rect.bottom >= 0) {
        activeLabel = ch.dataset.chapterLabel || '';
      }
    }

    rings.forEach(({ el, arc, orb, pct, chapter, topBtn }) => {
      if (arc) {
        arc.style.strokeDasharray = `${circumference}`;
        arc.style.strokeDashoffset = `${circumference * (1 - progress)}`;
      }
      if (orb) {
        orb.style.transform = `rotate(${progress * 360}deg)`;
      }
      if (pct) {
        pct.textContent = formatPercent(pctNum, isFa);
      }
      if (chapter && activeLabel) {
        chapter.textContent = activeLabel;
      }
      el.dataset.atEnd = pctNum >= 96 ? 'true' : 'false';
      el.dataset.hiddenDesktop = hiddenDesktop ? 'true' : 'false';
      if (topBtn) {
        topBtn.dataset.ready = pctNum >= 18 ? 'true' : 'false';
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

function initHeaderSurface(): () => void {
  const header = document.querySelector<HTMLElement>('[data-site-header]');
  if (!header) return () => {};

  const update = () => {
    const scrolled = window.scrollY > 40;
    header.dataset.scrolled = scrolled ? 'true' : 'false';

    // Adaptive surface detection for top-of-page hero contrast
    const hero = document.querySelector<HTMLElement>('[data-hero-surface]');
    if (!scrolled && hero) {
      header.dataset.surface = hero.dataset.heroSurface || 'hero';
    } else {
      header.dataset.surface = 'solid';
    }
  };

  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  update();

  return () => {
    window.removeEventListener('scroll', update);
    window.removeEventListener('resize', update);
  };
}

function initScrollToTop(): (e: Event) => void {
  return (event: Event) => {
    const target = event.target as HTMLElement | null;
    const btn = target?.closest<HTMLElement>('[data-scroll-top], [data-sundial-top]');
    if (!btn) return;
    event.preventDefault();
    if (activeLenis) {
      activeLenis.scrollTo(0, { duration: 1.0 });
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

export function initMotion(): void {
  teardown();

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  initTheme();

  globalAbort = new AbortController();
  const { signal } = globalAbort;

  document.addEventListener('click', initScrollToTop(), { signal });
  document.addEventListener('click', initInquiryTriggers(), { signal });

  const stopHeader = initHeaderSurface();
  const stopSunDial = initSunDial();
  signal.addEventListener('abort', () => {
    stopHeader();
    stopSunDial();
  });

  if (!reducedMotion) {
    activeLenis = new Lenis({
      duration: 1.05,
      smoothWheel: true,
      touchMultiplier: 1.4,
      autoRaf: false,
    });

    activeLenis.on('scroll', ScrollTrigger.update);

    tickerCb = (time: number) => {
      activeLenis?.raf(time * 1000);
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

  // Refresh ScrollTrigger once fonts & images finish loading
  if (document.fonts?.ready) {
    document.fonts.ready.then(() => ScrollTrigger.refresh());
  }
  window.addEventListener('load', () => ScrollTrigger.refresh(), { once: true, signal });
}

// Run on initial page load
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initMotion(), { once: true });
} else {
  initMotion();
}

// Support Astro view transitions if enabled in future
document.addEventListener('astro:after-swap', () => initMotion());
