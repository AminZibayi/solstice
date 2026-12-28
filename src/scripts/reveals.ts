import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';

gsap.registerPlugin(ScrollTrigger, SplitText);

export interface RevealHandles {
  splits: SplitText[];
  cleanup: () => void;
}

/**
 * CRITICAL RTL SAFEGUARD:
 * In Persian (`dir="rtl"`), SplitText must ONLY split by `lines`.
 * Splitting by `chars` breaks cursive shaping and ligatures.
 */
function isDocumentRTL(): boolean {
  return document.documentElement.dir === 'rtl';
}

function makeVisible(el: HTMLElement): void {
  el.style.opacity = '1';
  el.style.visibility = 'visible';
  el.style.transform = 'none';
}

export function initReveals(reducedMotion: boolean): RevealHandles {
  const splits: SplitText[] = [];
  const heroWaitCancels: Array<() => void> = [];
  const ctx = gsap.context(() => {
    const rtl = isDocumentRTL();

    if (reducedMotion) {
      document
        .querySelectorAll<HTMLElement>(
          '[data-split], [data-reveal], [data-arch-reveal], [data-parallax], [data-split-slit], [data-botanical-parallax]',
        )
        .forEach((el) => {
          makeVisible(el);
        });
      return;
    }

    // 1. Pinned Hero Cinematic Zoom, Bottom Bar Fade & Pool CTA Activation
    document.querySelectorAll<HTMLElement>('[data-hero-chapter]').forEach((hero) => {
      const stage = hero.querySelector<HTMLElement>('[data-hero-stage]');
      const media = hero.querySelector<HTMLElement>('[data-hero-media]');
      const titleGroup = hero.querySelector<HTMLElement>('[data-hero-title-group]');
      const poolCta = hero.querySelector<HTMLElement>('[data-hero-pool-cta]');
      const poolLink = poolCta?.querySelector<HTMLAnchorElement>('[data-arc-cta]');
      const hotspots = hero.querySelector<HTMLElement>('[data-hero-hotspots]');
      const bottomBar = hero.querySelector<HTMLElement>('[data-hero-bottom]');
      const leftBranch = hero.querySelector<HTMLElement>('[data-hero-branch="left"]');
      const rightBranch = hero.querySelector<HTMLElement>('[data-hero-branch="right"]');

      if (!stage) return;

      const setPoolActive = (active: boolean) => {
        if (!poolCta) return;
        poolCta.dataset.poolActive = active ? 'true' : 'false';
        if (poolLink) poolLink.tabIndex = active ? 0 : -1;
      };
      setPoolActive(false);

      const updateBottomChrome = (progress: number) => {
        if (!bottomBar) return;
        const opacity = Math.max(0, Math.min(1, 1 - (progress - 0.68) / 0.14));
        bottomBar.style.opacity = String(opacity);
        bottomBar.style.pointerEvents = opacity < 0.1 ? 'none' : 'auto';
      };
      updateBottomChrome(0);

      const tl = gsap.timeline({
        scrollTrigger: {
          trigger: hero,
          start: 'top top',
          end: 'bottom bottom',
          scrub: 0.65,
          invalidateOnRefresh: true,
          onUpdate: (self) => {
            setPoolActive(self.progress >= 0.24);
            updateBottomChrome(self.progress);
          },
        },
      });

      if (media) {
        const attachHeroMedia = () => {
          tl.fromTo(
            media,
            { scale: 1, yPercent: 0 },
            { scale: 1.12, yPercent: 5, ease: 'none' },
            0,
          );
        };
        const preloading = document.documentElement.dataset.preloading;
        if (preloading === 'intro' || preloading === 'short') {
          // Preloader owns [data-hero-media] scale until its bloom completes; hand off afterward
          let attached = false;
          let fallbackTimer = 0;
          const cleanupWait = () => {
            window.clearTimeout(fallbackTimer);
            window.removeEventListener('solstice:preloader-done', onPreloaderDone);
          };
          function onPreloaderDone(): void {
            if (attached) return;
            attached = true;
            cleanupWait();
            attachHeroMedia();
          }
          fallbackTimer = window.setTimeout(onPreloaderDone, 4500);
          window.addEventListener('solstice:preloader-done', onPreloaderDone, { once: true });
          heroWaitCancels.push(cleanupWait);
        } else {
          attachHeroMedia();
        }
      }
      if (titleGroup) {
        tl.fromTo(
          titleGroup,
          { yPercent: 0, opacity: 1 },
          { yPercent: -24, opacity: 0.08, ease: 'none' },
          0,
        );
      }
      if (hotspots) {
        tl.fromTo(
          hotspots,
          { opacity: 1 },
          {
            opacity: 0,
            pointerEvents: 'none',
            ease: 'power1.out',
            duration: 0.18,
          },
          0.08,
        );
      }
      if (poolCta) {
        tl.fromTo(
          poolCta,
          { scale: 0.72, opacity: 0, y: 32 },
          { scale: 1, opacity: 1, y: 0, ease: 'power2.out', duration: 0.34 },
          0.22,
        );
        tl.to(poolCta, { opacity: 0, scale: 0.94, ease: 'power1.in', duration: 0.22 }, 0.76);
      }
      if (leftBranch) {
        tl.to(leftBranch, { xPercent: -10, yPercent: -8, ease: 'none' }, 0);
      }
      if (rightBranch) {
        tl.to(rightBranch, { xPercent: 10, yPercent: -8, ease: 'none' }, 0);
      }
    });

    // 1b. Cloud Horizon volumetric parting & ridge zoom
    document.querySelectorAll<HTMLElement>('[data-cloud-horizon]').forEach((section) => {
      const media = section.querySelector<HTMLElement>('[data-cloud-media]');
      const leftBank = section.querySelector<HTMLElement>('[data-cloud-part="left"]');
      const rightBank = section.querySelector<HTMLElement>('[data-cloud-part="right"]');
      const dirSign = rtl ? -1 : 1;

      if (media) {
        gsap.fromTo(
          media,
          { scale: 1 },
          {
            scale: 1.09,
            ease: 'none',
            scrollTrigger: {
              trigger: section,
              start: 'top bottom',
              end: 'bottom top',
              scrub: true,
            },
          },
        );
      }
      if (leftBank) {
        gsap.fromTo(
          leftBank,
          { xPercent: 0, yPercent: 0 },
          {
            xPercent: -14 * dirSign,
            yPercent: -8,
            ease: 'none',
            scrollTrigger: {
              trigger: section,
              start: 'top bottom',
              end: 'bottom top',
              scrub: 0.7,
            },
          },
        );
      }
      if (rightBank) {
        gsap.fromTo(
          rightBank,
          { xPercent: 0, yPercent: 0 },
          {
            xPercent: 14 * dirSign,
            yPercent: -10,
            ease: 'none',
            scrollTrigger: {
              trigger: section,
              start: 'top bottom',
              end: 'bottom top',
              scrub: 0.7,
            },
          },
        );
      }
    });

    // 2. Persian-safe Typography Reveals (SplitText for below-fold; non-blocking immediate settle for hero LCP!)
    document.querySelectorAll<HTMLElement>('[data-split]').forEach((el) => {
      const requested = el.dataset.split || 'lines';
      const mode: 'lines' | 'words' = !rtl && requested === 'words' ? 'words' : 'lines';
      const immediate = el.dataset.splitImmediate === 'true';

      if (immediate) {
        el.style.opacity = '1';
        gsap.fromTo(
          el,
          { y: 14 },
          {
            y: 0,
            duration: 0.72,
            ease: 'power3.out',
            clearProps: 'transform',
          },
        );
        return;
      }

      const fallbackTimer = window.setTimeout(() => {
        makeVisible(el);
      }, 3800);

      try {
        const split = SplitText.create(el, {
          type: mode,
          mask: mode === 'lines' ? 'lines' : undefined,
          aria: 'none',
          autoSplit: true,
          onSplit(self) {
            const targets = mode === 'words' && self.words.length ? self.words : self.lines;
            if (!targets.length) {
              makeVisible(el);
              window.clearTimeout(fallbackTimer);
              return;
            }

            gsap.fromTo(
              targets,
              { yPercent: 105, opacity: 0.001 },
              {
                yPercent: 0,
                opacity: 1,
                duration: 0.85,
                ease: 'power3.out',
                stagger: mode === 'words' ? 0.04 : 0.075,
                clearProps: 'transform,opacity',
                scrollTrigger: {
                  trigger: el,
                  start: 'top 90%',
                  once: true,
                  onEnter: () => window.clearTimeout(fallbackTimer),
                },
              },
            );
          },
        });
        splits.push(split);
      } catch {
        window.clearTimeout(fallbackTimer);
        makeVisible(el);
      }
    });

    // 3. Fade/rise editorial reveals
    document.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => {
      const delay = Number(el.dataset.revealDelay || '0');
      const distance = Number(el.dataset.revealY || '28');
      gsap.fromTo(
        el,
        { y: distance, opacity: 0.001 },
        {
          y: 0,
          opacity: 1,
          duration: 0.85,
          delay,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: el,
            start: 'top 92%',
            once: true,
          },
        },
      );
    });

    // 4. Stagger groups
    document.querySelectorAll<HTMLElement>('[data-reveal-group]').forEach((group) => {
      const items = group.querySelectorAll<HTMLElement>('[data-reveal-item]');
      if (!items.length) return;
      gsap.fromTo(
        items,
        { y: 26, opacity: 0.001 },
        {
          y: 0,
          opacity: 1,
          duration: 0.78,
          stagger: 0.08,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          scrollTrigger: {
            trigger: group,
            start: 'top 88%',
            once: true,
          },
        },
      );
    });

    // 5. Rising Arch Curtain Parallax
    document.querySelectorAll<HTMLElement>('[data-arch-curtain]').forEach((curtain) => {
      // 1. Existing SVG rim textPath horizontal drift
      const textArc = curtain.querySelector<HTMLElement>('[data-arch-textpath]');
      if (textArc) {
        gsap.fromTo(
          textArc,
          { xPercent: rtl ? 6 : -6 },
          {
            xPercent: rtl ? -6 : 6,
            ease: 'none',
            scrollTrigger: {
              trigger: curtain,
              start: 'top bottom',
              end: 'bottom top',
              scrub: true,
            },
          },
        );
      }

      // 2. Receding parallax on preceding full-bleed dark section (zero exposed edges!)
      const prevWrap = curtain.previousElementSibling as HTMLElement | null;
      const prevMedia = prevWrap?.querySelector<HTMLElement>('[data-arch-prev-media]');
      if (prevMedia) {
        gsap.fromTo(
          prevMedia,
          { scale: 1.05, yPercent: 0, filter: 'brightness(1)' },
          {
            scale: 0.96,
            yPercent: 6,
            filter: 'brightness(0.76)',
            ease: 'none',
            scrollTrigger: {
              trigger: curtain,
              start: 'top bottom',
              end: 'top 15%',
              scrub: 0.4,
              invalidateOnRefresh: true,
            },
          },
        );
      }
    });

    // 6. Arched Photo Aperture Reveal (opens early so courtyard photo is immediately prominent!)
    document.querySelectorAll<HTMLElement>('[data-arch-reveal]').forEach((el) => {
      const innerImg = el.querySelector<HTMLElement>('img, picture img');
      gsap.fromTo(
        el,
        { clipPath: 'inset(3% 1.5% 0% 1.5% round 50% 50% 0% 0%)' },
        {
          clipPath:
            'inset(0% 0% 0% 0% round clamp(9rem, 26vw, 24rem) clamp(9rem, 26vw, 24rem) 0% 0%)',
          duration: 0.9,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: el,
            start: 'top 96%',
            end: 'top 62%',
            scrub: 0.45,
          },
        },
      );

      if (innerImg) {
        gsap.fromTo(
          innerImg,
          { scale: 1.09, yPercent: -4 },
          {
            scale: 1,
            yPercent: 4,
            ease: 'none',
            scrollTrigger: {
              trigger: el,
              start: 'top bottom',
              end: 'bottom top',
              scrub: true,
            },
          },
        );
      }
    });

    // 7. Scrubbed Vertical Split-Slit Aperture Reveal (ArchitectureSplitChapter)
    document.querySelectorAll<HTMLElement>('[data-split-slit]').forEach((section) => {
      const frame = section.querySelector<HTMLElement>('[data-slit-frame]');
      const media = section.querySelector<HTMLElement>('[data-slit-media]');
      const word = section.querySelector<HTMLElement>('[data-slit-word]');

      if (frame) {
        gsap.fromTo(
          frame,
          { clipPath: 'inset(0% 34% 0% 34% round 1.5rem)' },
          {
            clipPath: 'inset(0% 0% 0% 0% round 0rem)',
            ease: 'none',
            scrollTrigger: {
              trigger: section,
              start: 'top 78%',
              end: 'center center',
              scrub: 0.7,
              invalidateOnRefresh: true,
            },
          },
        );
      }

      if (media) {
        gsap.fromTo(
          media,
          { scale: 1.16 },
          {
            scale: 1,
            ease: 'none',
            scrollTrigger: {
              trigger: section,
              start: 'top bottom',
              end: 'bottom top',
              scrub: true,
            },
          },
        );
      }

      if (word) {
        const direction = rtl ? 1 : -1;
        gsap.fromTo(
          word,
          { xPercent: direction * -6 },
          {
            xPercent: direction * 6,
            ease: 'none',
            scrollTrigger: {
              trigger: section,
              start: 'top bottom',
              end: 'bottom top',
              scrub: true,
            },
          },
        );
      }
    });

    // 8. General subtle parallax
    document.querySelectorAll<HTMLElement>('[data-parallax]').forEach((el) => {
      const amount = Number(el.dataset.parallax || '8');
      gsap.fromTo(
        el,
        { yPercent: -amount },
        {
          yPercent: amount,
          ease: 'none',
          scrollTrigger: {
            trigger: el.parentElement || el,
            start: 'top bottom',
            end: 'bottom top',
            scrub: true,
          },
        },
      );
    });

    // 9. Multi-plane vertical botanical drift
    document.querySelectorAll<HTMLElement>('[data-botanical-parallax]').forEach((el) => {
      const driftY = Number(el.dataset.botanicalParallax || '-12');
      gsap.fromTo(
        el,
        { yPercent: 0 },
        {
          yPercent: driftY,
          ease: 'none',
          scrollTrigger: {
            trigger: el.closest('section') || el,
            start: 'top bottom',
            end: 'bottom top',
            scrub: true,
          },
        },
      );
    });

    // 10. Kinetic title drift
    document.querySelectorAll<HTMLElement>('[data-kinetic-title]').forEach((el) => {
      const direction = rtl ? 1 : -1;
      gsap.fromTo(
        el,
        { xPercent: direction * -4 },
        {
          xPercent: direction * 4,
          ease: 'none',
          scrollTrigger: {
            trigger: el,
            start: 'top bottom',
            end: 'bottom top',
            scrub: true,
          },
        },
      );
    });
  });

  // Fail-safe IntersectionObserver ensuring nothing freezes invisible
  const observer =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (entry.isIntersecting) {
                const el = entry.target as HTMLElement;
                window.setTimeout(() => {
                  if (Number(getComputedStyle(el).opacity) < 0.1) {
                    makeVisible(el);
                  }
                }, 1050);
                observer?.unobserve(el);
              }
            });
          },
          { threshold: 0.05 },
        )
      : null;

  if (!reducedMotion && observer) {
    document.querySelectorAll<HTMLElement>('[data-reveal], [data-split]').forEach((el) => {
      observer.observe(el);
    });
  }

  return {
    splits,
    cleanup() {
      observer?.disconnect();
      heroWaitCancels.forEach((cancel) => {
        cancel();
      });
      heroWaitCancels.length = 0;
      splits.forEach((s) => {
        try {
          s.revert();
        } catch {
          // Ignore already reverted
        }
      });
      ctx.revert();
    },
  };
}
