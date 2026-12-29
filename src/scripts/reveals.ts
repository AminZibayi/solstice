import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

function isDocumentRTL(): boolean {
  return document.documentElement.dir === 'rtl';
}

function makeVisible(el: HTMLElement): void {
  el.style.opacity = '1';
  el.style.visibility = 'visible';
  el.style.transform = 'none';
}

function setupHeroObsidianIwan(
  hero: HTMLElement,
  reducedMotion: boolean,
  heroWaitCancels: Array<() => void>,
): void {
  const stage = hero.querySelector<HTMLElement>('[data-hero-stage]');
  const media = hero.querySelector<HTMLElement>('[data-hero-media]');
  const titleGroup = hero.querySelector<HTMLElement>('[data-hero-title-group]');
  const poolCta = hero.querySelector<HTMLElement>('[data-hero-pool-cta]');
  const iwanLink = poolCta?.querySelector<HTMLAnchorElement>('[data-iwan-cta]');
  const lineLeft = poolCta?.querySelector<HTMLElement>('[data-iwan-line="left"]');
  const lineRight = poolCta?.querySelector<HTMLElement>('[data-iwan-line="right"]');
  const iwanDisc = poolCta?.querySelector<HTMLElement>('[data-iwan-disc]');
  const ghostA = poolCta?.querySelector<HTMLElement>('[data-iwan-ghost="a"]');
  const ghostB = poolCta?.querySelector<HTMLElement>('[data-iwan-ghost="b"]');
  const hotspots = hero.querySelector<HTMLElement>('[data-hero-hotspots]');
  const bottomBar = hero.querySelector<HTMLElement>('[data-hero-bottom]');
  const leftBranch = hero.querySelector<HTMLElement>('[data-hero-branch="left"]');
  const rightBranch = hero.querySelector<HTMLElement>('[data-hero-branch="right"]');

  if (!stage) return;

  const setPoolActive = (active: boolean) => {
    if (!poolCta) return;
    poolCta.dataset.poolActive = active ? 'true' : 'false';
    if (iwanLink) iwanLink.tabIndex = active ? 0 : -1;
  };

  if (reducedMotion) {
    setPoolActive(true);
    if (lineLeft) lineLeft.style.display = 'none';
    if (lineRight) lineRight.style.display = 'none';
    if (iwanDisc) {
      iwanDisc.style.clipPath = 'none';
      iwanDisc.style.opacity = '1';
    }
    if (ghostA) ghostA.style.opacity = '1';
    if (ghostB) ghostB.style.opacity = '1';
    return;
  }

  setPoolActive(false);

  const updateBottomChrome = (progress: number) => {
    if (!bottomBar) return;
    const opacity = Math.max(0, Math.min(1, 1 - (progress - 0.7) / 0.14));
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
        setPoolActive(self.progress >= 0.34 && self.progress <= 0.86);
        updateBottomChrome(self.progress);
        if (titleGroup) {
          const hidden = Number(getComputedStyle(titleGroup).opacity) <= 0.02;
          titleGroup.style.visibility = hidden ? 'hidden' : 'visible';
          titleGroup.style.pointerEvents = 'none';
        }
      },
    },
  });

  // 1. Zooming hero media (hand off cleanly after preloader bloom)
  if (media) {
    const attachHeroMedia = () => {
      tl.fromTo(
        media,
        { scale: 1, yPercent: 0 },
        { scale: 1.12, yPercent: 5, ease: 'none', duration: 1 },
        0,
      );
    };
    const preloading = document.documentElement.dataset.preloading;
    if (preloading === 'intro' || preloading === 'short') {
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

  // 2. Title clears cleanly to TRUE opacity 0 by progress = 0.22 (no ghost behind stamp!)
  if (titleGroup) {
    tl.fromTo(
      titleGroup,
      { yPercent: 0, opacity: 1 },
      { yPercent: -24, opacity: 0, ease: 'power1.out', duration: 0.22 },
      0,
    );
  }

  // 3. Hotspots fade out early (0.05 -> 0.17)
  if (hotspots) {
    tl.fromTo(
      hotspots,
      { opacity: 1 },
      { opacity: 0, pointerEvents: 'none', ease: 'power1.out', duration: 0.12 },
      0.05,
    );
  }

  // 4. Obsidian Iwan Doors vertical shutter choreography
  if (poolCta && iwanDisc) {
    const shutterTravel = window.matchMedia('(min-width: 640px)').matches ? 92 : 82;

    // 4a. Draw vertical shutter hairlines at center (0.14 -> 0.25)
    if (lineLeft && lineRight) {
      tl.fromTo(
        [lineLeft, lineRight],
        { scaleY: 0, opacity: 0, x: 0 },
        { scaleY: 1, opacity: 1, ease: 'power2.out', duration: 0.11 },
        0.14,
      );
      // 4b. Part left & right like Persian iwan doors (0.22 -> 0.43)
      tl.to(lineLeft, { x: -shutterTravel, ease: 'power2.out', duration: 0.21 }, 0.22);
      tl.to(lineRight, { x: shutterTravel, ease: 'power2.out', duration: 0.21 }, 0.22);
      // 4c. Dissolve hairlines once stamp is unveiled (0.38 -> 0.50)
      tl.to([lineLeft, lineRight], { opacity: 0, ease: 'power1.in', duration: 0.12 }, 0.38);
    }

    // 4d. Unclip obsidian disc horizontally from 50% vertical seam (0.22 -> 0.43)
    tl.fromTo(
      iwanDisc,
      {
        clipPath: 'inset(0 50% 0 50% round 999px)',
        opacity: 0,
      },
      {
        clipPath: 'inset(0 0% 0 0% round 999px)',
        opacity: 1,
        ease: 'power2.out',
        duration: 0.21,
      },
      0.22,
    );

    // 4e. Dual opposing ghost rings settle in (0.34 -> 0.48)
    if (ghostA && ghostB) {
      tl.fromTo(
        [ghostA, ghostB],
        { opacity: 0 },
        { opacity: 1, ease: 'power1.out', duration: 0.14 },
        0.34,
      );
    }

    // 4f. Graceful exit as Section 2 arch climbs (0.78 -> 0.94)
    tl.to(poolCta, { opacity: 0, y: -12, ease: 'power1.in', duration: 0.16 }, 0.78);
  }

  // 5. Botanical corner parallax
  if (leftBranch) {
    tl.to(leftBranch, { xPercent: -10, yPercent: -8, ease: 'none', duration: 1 }, 0);
  }
  if (rightBranch) {
    tl.to(rightBranch, { xPercent: 10, yPercent: -8, ease: 'none', duration: 1 }, 0);
  }
}

export function initReveals(reducedMotion: boolean): () => void {
  const heroWaitCancels: Array<() => void> = [];
  const ctx = gsap.context(() => {
    const rtl = isDocumentRTL();

    if (reducedMotion) {
      document
        .querySelectorAll<HTMLElement>(
          '[data-reveal], [data-arch-reveal], [data-parallax], [data-split-slit], [data-botanical-parallax]',
        )
        .forEach((el) => {
          makeVisible(el);
        });
      document.querySelectorAll<HTMLElement>('[data-hero-chapter]').forEach((hero) => {
        setupHeroObsidianIwan(hero, true, heroWaitCancels);
      });
      return;
    }

    // 1. Pinned Hero Cinematic Zoom, Bottom Bar Fade & Obsidian Iwan Doors Shutter CTA
    document.querySelectorAll<HTMLElement>('[data-hero-chapter]').forEach((hero) => {
      setupHeroObsidianIwan(hero, false, heroWaitCancels);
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

    // 2. Typography reveals ([data-split] / [data-text]) are owned by text-choreography.ts

    // 3. Fade/rise editorial reveals
    document.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => {
      const delay = Number(el.dataset.revealDelay || '0');
      const distance = Number(el.dataset.revealY || '28');
      const isHeroTrigger = el.dataset.revealTrigger === 'hero';
      const toVars: gsap.TweenVars = {
        y: 0,
        opacity: 1,
        duration: 0.85,
        delay,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
      };

      if (isHeroTrigger && document.documentElement.dataset.preloading) {
        const tween = gsap.fromTo(el, { y: distance, opacity: 0.001 }, { ...toVars, paused: true });
        let played = false;
        const play = () => {
          if (played) return;
          played = true;
          tween.play();
        };
        const fallbackTimer = window.setTimeout(play, 4000);
        window.addEventListener('solstice:hero-reveal', play, { once: true });
        heroWaitCancels.push(() => {
          window.clearTimeout(fallbackTimer);
          window.removeEventListener('solstice:hero-reveal', play);
          tween.kill();
        });
        return;
      }

      if (isHeroTrigger) {
        gsap.fromTo(el, { y: distance, opacity: 0.001 }, toVars);
        return;
      }

      let played = false;
      const reveal = () => {
        if (played) return;
        played = true;
        gsap.to(el, { ...toVars, overwrite: true });
      };

      gsap.set(el, { y: distance, opacity: 0.001 });
      const st = ScrollTrigger.create({
        trigger: el,
        start: 'top 95%',
        once: true,
        onEnter: reveal,
      });
      if (
        el.getBoundingClientRect().top < window.innerHeight &&
        el.getBoundingClientRect().bottom > 0
      ) {
        st.kill();
        reveal();
      }
    });

    // 4. Stagger groups (set all items hidden upfront so later items never flash before stagger)
    document.querySelectorAll<HTMLElement>('[data-reveal-group]').forEach((group) => {
      const items = group.querySelectorAll<HTMLElement>('[data-reveal-item]');
      if (!items.length) return;
      let played = false;
      const reveal = () => {
        if (played) return;
        played = true;
        gsap.to(items, {
          y: 0,
          opacity: 1,
          duration: 0.78,
          stagger: 0.08,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          overwrite: true,
        });
      };

      gsap.set(items, { y: 26, opacity: 0.001 });
      const st = ScrollTrigger.create({
        trigger: group,
        start: 'top 92%',
        once: true,
        onEnter: reveal,
      });
      if (
        group.getBoundingClientRect().top < window.innerHeight &&
        group.getBoundingClientRect().bottom > 0
      ) {
        st.kill();
        reveal();
      }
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

      // 2. Receding parallax on preceding full-bleed dark section (scale >= 1.0 keeps all edges full-bleed)
      const prevSection = curtain.previousElementSibling as HTMLElement | null;
      const prevMedia = prevSection?.querySelector<HTMLElement>('[data-arch-prev-media]');
      if (prevMedia) {
        gsap.fromTo(
          prevMedia,
          { scale: 1.08, yPercent: 0, filter: 'brightness(1)' },
          {
            scale: 1.0,
            yPercent: 0,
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
                  if (
                    el.dataset.revealTrigger === 'hero' &&
                    document.documentElement.dataset.preloading
                  ) {
                    return;
                  }
                  if (!gsap.isTweening(el) && Number(getComputedStyle(el).opacity) < 0.1) {
                    makeVisible(el);
                  }
                }, 1400);
                observer?.unobserve(el);
              }
            });
          },
          { threshold: 0.05 },
        )
      : null;

  if (!reducedMotion && observer) {
    document.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => {
      if (el.dataset.revealTrigger === 'hero' && document.documentElement.dataset.preloading) {
        return;
      }
      observer.observe(el);
    });
  }

  return () => {
    observer?.disconnect();
    heroWaitCancels.forEach((cancel) => {
      cancel();
    });
    heroWaitCancels.length = 0;
    ctx.revert();
  };
}
