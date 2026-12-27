import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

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
          if (progressBar) {
            progressBar.style.transform = `scaleX(${Math.max(0.03, self.progress)})`;
          }
          if (indexReadout) {
            const current = Math.min(totalBeats, Math.max(1, Math.floor(self.progress * totalBeats) + 1));
            indexReadout.textContent = formatter.format(current);
          }
        },
      },
    });

    tweens.push(scrollTween);
    if (scrollTween.scrollTrigger) {
      triggers.push(scrollTween.scrollTrigger);
    }

    // Multi-speed depth parallax for botanical drapes & spread photography inside containerAnimation
    const cStart = isRTL ? 'right left' : 'left right';
    const cEnd = isRTL ? 'left right' : 'right left';

    track.querySelectorAll<HTMLElement>('[data-h-botanical]').forEach((branch) => {
      const speed = Number(branch.dataset.hBotanical || '120');
      const t = gsap.fromTo(
        branch,
        { x: isRTL ? -speed * 0.4 : speed * 0.4 },
        {
          x: isRTL ? speed * 0.6 : -speed * 0.6,
          ease: 'none',
          scrollTrigger: {
            trigger: branch.closest('[data-h-spread]') || branch,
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
  });

  const refreshTimer = window.setTimeout(() => ScrollTrigger.refresh(), 400);

  return () => {
    window.clearTimeout(refreshTimer);
    tweens.forEach((t) => t.kill());
    triggers.forEach((st) => st.kill());
    sections.forEach((section) => {
      delete section.dataset.horizontalMode;
      const track = section.querySelector<HTMLElement>('[data-horizontal-track]');
      if (track) track.style.transform = '';
    });
  };
}
