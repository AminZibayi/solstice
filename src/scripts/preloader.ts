import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import type Lenis from 'lenis';

export interface PreloaderBloomOptions {
  getLenis: () => Lenis | null;
  onLockChange: (locked: boolean) => void;
  onCleanupRegister: (cleanup: (() => void) | null) => void;
}

/**
 * Synchronous anti-FOUC preloader: concentric arch portal bloom synced to Hero scale-in.
 * The veil itself is painted before first paint via `:root[data-preloading]`; this drives its exit.
 */
export function runPreloaderBloom({
  getLenis,
  onLockChange,
  onCleanupRegister,
}: PreloaderBloomOptions): void {
  const root = document.documentElement;
  const mode = root.dataset.preloading;
  const preloader = document.getElementById('solstice-preloader');

  if (!preloader || !mode) {
    if (mode) delete root.dataset.preloading;
    onLockChange(false);
    onCleanupRegister(null);
    return;
  }

  onLockChange(true);
  getLenis()?.stop();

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
    onCleanupRegister(null);
  };

  const finish = () => {
    if (finished) return;
    finished = true;
    cleanup();

    if (heroMedia) {
      gsap.set(heroMedia, { clearProps: 'scale,transformOrigin' });
    }

    try {
      sessionStorage.setItem('solstice_preloader_v3', '1');
    } catch {}

    delete root.dataset.preloading;
    preloader.remove();
    onLockChange(false);

    dispatchHeroReveal();
    window.dispatchEvent(new CustomEvent('solstice:preloader-done'));

    getLenis()?.start();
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

  onCleanupRegister(() => {
    cancelled = true;
    cleanup();
    if (heroMedia) {
      gsap.set(heroMedia, { clearProps: 'scale,transformOrigin' });
    }
    onLockChange(false);
  });

  // Raycast readiness (fonts + eager hero decode) capped at 750ms so slow networks never stall
  // and worst-case intro runtime (750ms + 2680ms = 3430ms) stays within the 3500ms budget.
  const fontsReady = document.fonts?.ready ?? Promise.resolve();
  const heroImg = document.querySelector<HTMLImageElement>('[data-hero-media] img');
  const heroImgDecode =
    heroImg && typeof heroImg.decode === 'function'
      ? heroImg.decode().catch(() => {})
      : Promise.resolve();

  const readinessTimeout = new Promise<void>((resolve) => {
    readyTimer = window.setTimeout(resolve, 750);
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

    // Phase 3: portal bloom + hero scale-in (overlapping Phase 2 by 0.1s).
    // Schedule hero reveal explicitly at 35% of the 1.05s bloom (~0.37s after 'phase3').
    tl.addLabel('phase3', '-=0.1');
    tl.to(
      proxy,
      {
        w: 1780,
        y: -640,
        duration: 1.05,
        ease: 'diveIn',
        onUpdate: applyPortal,
      },
      'phase3',
    );
    tl.call(dispatchHeroReveal, undefined, 'phase3+=0.37');

    if (heroMedia) {
      tl.to(heroMedia, { scale: 1, duration: 1.0, ease: 'eraOut' }, 'phase3');
    }
  });
}
