import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';

gsap.registerPlugin(ScrollTrigger, SplitText);

export interface RevealHandles {
  splits: SplitText[];
  cleanup: () => void;
}

/**
 * Check whether the current document is RTL (Persian).
 * CRITICAL: In RTL (Persian/Arabic), SplitText must ONLY split by `lines`.
 * Splitting by `chars` or `words` breaks cursive shaping and ligatures.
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
  const ctx = gsap.context(() => {
    const rtl = isDocumentRTL();

    if (reducedMotion) {
      document.querySelectorAll<HTMLElement>('[data-split], [data-reveal], [data-arch-reveal], [data-parallax]').forEach((el) => {
        makeVisible(el);
      });
      return;
    }

    // 1. Typography reveals — Persian-safe SplitText
    document.querySelectorAll<HTMLElement>('[data-split]').forEach((el) => {
      const requested = el.dataset.split || 'lines';
      // Enforce lines-only in RTL regardless of attribute
      const mode: 'lines' | 'words' = !rtl && requested === 'words' ? 'words' : 'lines';
      const immediate = el.dataset.splitImmediate === 'true';

      // Fail-safe fallback timer so text never remains invisible
      const fallbackTimer = window.setTimeout(() => {
        makeVisible(el);
      }, immediate ? 1400 : 4000);

      try {
        const split = SplitText.create(el, {
          type: mode,
          mask: mode === 'lines' ? 'lines' : undefined,
          autoSplit: true,
          onSplit(self) {
            const targets = mode === 'words' && self.words.length ? self.words : self.lines;
            if (!targets.length) {
              makeVisible(el);
              window.clearTimeout(fallbackTimer);
              return;
            }

            if (immediate) {
              gsap.fromTo(
                targets,
                { yPercent: 105, opacity: 0.001 },
                {
                  yPercent: 0,
                  opacity: 1,
                  duration: 0.85,
                  ease: 'power3.out',
                  stagger: mode === 'words' ? 0.045 : 0.08,
                  clearProps: 'transform,opacity',
                  onComplete: () => window.clearTimeout(fallbackTimer),
                },
              );
              return;
            }

            gsap.fromTo(
              targets,
              { yPercent: 105, opacity: 0.001 },
              {
                yPercent: 0,
                opacity: 1,
                duration: 0.8,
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

    // 2. Editorial fade/rise reveals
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

    // 3. Stagger groups
    document.querySelectorAll<HTMLElement>('[data-reveal-group]').forEach((group) => {
      const items = group.querySelectorAll<HTMLElement>('[data-reveal-item]');
      if (!items.length) return;
      gsap.fromTo(
        items,
        { y: 24, opacity: 0.001 },
        {
          y: 0,
          opacity: 1,
          duration: 0.75,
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

    // 4. Arched aperture reveals — fluid clamp()-tuned radii on mobile & desktop
    document.querySelectorAll<HTMLElement>('[data-arch-reveal]').forEach((el) => {
      const innerImg = el.querySelector<HTMLElement>('img, picture img');
      gsap.fromTo(
        el,
        { clipPath: 'inset(10% 4% 0% 4% round 50% 50% 0% 0%)' },
        {
          clipPath: 'inset(0% 0% 0% 0% round clamp(9rem, 26vw, 22rem) clamp(9rem, 26vw, 22rem) 0% 0%)',
          duration: 1.05,
          ease: 'power3.out',
          scrollTrigger: {
            trigger: el,
            start: 'top 86%',
            end: 'top 30%',
            scrub: 0.6,
          },
        },
      );

      if (innerImg) {
        gsap.fromTo(
          innerImg,
          { scale: 1.12 },
          {
            scale: 1,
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

    // 5. Aperture split scrub (ArchitectureSplitChapter)
    document.querySelectorAll<HTMLElement>('[data-aperture-split]').forEach((section) => {
      const media = section.querySelector<HTMLElement>('[data-aperture-media]');
      const word = section.querySelector<HTMLElement>('[data-aperture-word]');
      if (media) {
        gsap.fromTo(
          media,
          { yPercent: 8, scale: 1.08 },
          {
            yPercent: -6,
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
          { xPercent: direction * -4 },
          {
            xPercent: direction * 4,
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

    // 6. Subtle parallax on media frames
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

    // 7. Kinetic marquee / display drift
    document.querySelectorAll<HTMLElement>('[data-kinetic-title]').forEach((el) => {
      const direction = rtl ? 1 : -1;
      gsap.fromTo(
        el,
        { xPercent: direction * -3 },
        {
          xPercent: direction * 3,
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

  // Fail-safe observer for elements that enter viewport while ScrollTrigger calculates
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
                }, 1100);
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
