import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { initHorizontalTextChoreography } from './text-choreography';

gsap.registerPlugin(ScrollTrigger);

/**
 * Bidirectional pinned horizontal editorial spread (NO boxy cards!).
 * Works smoothly on BOTH desktop and mobile (`390px+`).
 *
 * Direction math:
 * - LTR (`dir="ltr"`): spreads flow inline-end (right) -> translateX NEGATIVE (`-distance`).
 * - RTL (`dir="rtl"`): spreads flow inline-end (left) -> translateX POSITIVE (`+distance`).
 *
 * Also drives multi-speed horizontal parallax on hanging bougainvillea layers
 * (`[data-h-botanical]`) and full-bleed spread photography (`[data-h-parallax]`).
 */
export function initHorizontalStory(reducedMotion: boolean): () => void {
  const sections = Array.from(document.querySelectorAll<HTMLElement>('[data-horizontal-chapter]'));
  if (!sections.length) return () => {};

  const triggers: ScrollTrigger[] = [];
  const tweens: gsap.core.Tween[] = [];
  const textCleanups: Array<() => void> = [];

  sections.forEach((section) => {
    const pinWrap = section.querySelector<HTMLElement>('[data-horizontal-pin]');
    const viewport = section.querySelector<HTMLElement>('[data-horizontal-viewport]');
    const track = section.querySelector<HTMLElement>('[data-horizontal-track]');
    const progressBar = section.querySelector<HTMLElement>('[data-horizontal-progress]');
    const indexReadout = section.querySelector<HTMLElement>('[data-horizontal-index]');

    if (!pinWrap || !viewport || !track) return;

    if (reducedMotion) {
      section.dataset.horizontalMode = 'static';
      return;
    }

    section.dataset.horizontalMode = 'pinned';
    const isRTL = document.documentElement.dir === 'rtl' || section.dir === 'rtl';

    const getDistance = (): number => {
      const scrollWidth = track.scrollWidth;
      const viewWidth = viewport.clientWidth || window.innerWidth;
      return Math.max(0, Math.ceil(scrollWidth - viewWidth));
    };

    const totalBeats = Number(section.dataset.totalBeats || '4');
    const locale = document.documentElement.lang === 'fa' ? 'fa-IR' : 'en-US';
    const formatter = new Intl.NumberFormat(locale, { minimumIntegerDigits: 2 });

    const flower01 = pinWrap.querySelector<HTMLElement>('[data-flower-swap="01"]');
    const flower04 = pinWrap.querySelector<HTMLElement>('[data-flower-swap="04"]');
    const flower02 = pinWrap.querySelector<HTMLElement>('[data-flower-swap="02"]');

    const scrollTween = gsap.to(track, {
      x: () => (isRTL ? getDistance() : -getDistance()),
      ease: 'none',
      scrollTrigger: {
        trigger: pinWrap,
        start: 'top top',
        end: () => `+=${Math.max(getDistance(), window.innerHeight * 1.1)}`,
        pin: true,
        pinSpacing: true,
        scrub: 0.65,
        anticipatePin: 1,
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          const p = self.progress;
          if (progressBar) {
            progressBar.style.transform = `scaleX(${Math.max(0.03, p)})`;
          }
          if (indexReadout) {
            const current = Math.min(totalBeats, Math.max(1, Math.floor(p * totalBeats) + 1));
            indexReadout.textContent = formatter.format(current);
          }
          // Subtle living crossfade between bougainvillea-01 and 04 on the pinned left edge (zero cut edges!)
          if (flower01 && flower04) {
            const show04 = Math.max(0, Math.min(1, (p - 0.24) / 0.22));
            const fadeOut04 = Math.max(0, Math.min(1, (p - 0.72) / 0.2));
            const op04 = Math.min(show04, 1 - fadeOut04);
            flower01.style.opacity = String((0.94 * (1 - op04)).toFixed(3));
            flower04.style.opacity = String((0.94 * op04).toFixed(3));
            flower01.style.transform = `translate3d(${(-p * 18).toFixed(1)}px, ${(Math.sin(p * Math.PI) * -6).toFixed(1)}px, 0)`;
            flower04.style.transform = `translate3d(${(-Math.max(0, p - 0.25) * 14).toFixed(1)}px, 0, 0)`;
          }
          if (flower02) {
            flower02.style.transform = `translate3d(${(p * 18).toFixed(1)}px, ${(Math.sin(p * Math.PI) * -5).toFixed(1)}px, 0)`;
          }
        },
      },
    });

    tweens.push(scrollTween);
    if (scrollTween.scrollTrigger) {
      triggers.push(scrollTween.scrollTrigger);
    }

    // Horizontal parallax strictly on spread photography inside containerAnimation
    const cStart = isRTL ? 'right left' : 'left right';
    const cEnd = isRTL ? 'left right' : 'right left';

    track.querySelectorAll<HTMLElement>('[data-h-parallax]').forEach((imgWrap) => {
      const shift = Number(imgWrap.dataset.hParallax || '8');
      const t = gsap.fromTo(
        imgWrap,
        { xPercent: isRTL ? shift : -shift },
        {
          xPercent: isRTL ? -shift : shift,
          ease: 'none',
          scrollTrigger: {
            trigger: imgWrap.closest('[data-h-spread]') || imgWrap,
            containerAnimation: scrollTween,
            start: cStart,
            end: cEnd,
            scrub: true,
          },
        },
      );
      tweens.push(t);
      if (t.scrollTrigger) triggers.push(t.scrollTrigger);
    });

    // Defer off-screen spread text reveals until each spread scrolls horizontally into view
    textCleanups.push(initHorizontalTextChoreography(track, scrollTween, reducedMotion));
  });

  // Sort all triggers into DOM order BEFORE refreshing so #chapter-story's pin-spacer height
  // is included when computing start offsets for every chapter below it.
  ScrollTrigger.sort();
  ScrollTrigger.refresh();
  const refreshTimer = window.setTimeout(() => {
    ScrollTrigger.sort();
    ScrollTrigger.refresh();
  }, 400);

  return () => {
    window.clearTimeout(refreshTimer);
    textCleanups.forEach((fn) => {
      fn();
    });
    textCleanups.length = 0;
    tweens.forEach((t) => {
      t.kill();
    });
    triggers.forEach((st) => {
      st.kill();
    });
    sections.forEach((section) => {
      delete section.dataset.horizontalMode;
      const track = section.querySelector<HTMLElement>('[data-horizontal-track]');
      if (track) track.style.transform = '';
    });
  };
}
