import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);

/**
 * Bidirectional pinned horizontal story chapter.
 * Works on BOTH desktop and mobile (390px+).
 *
 * Direction math:
 * - LTR (dir="ltr"): flex items start at inline-start (left) and overflow right -> translateX NEGATIVE (-distance).
 * - RTL (dir="rtl"): flex items start at inline-start (right) and overflow left -> translateX POSITIVE (+distance).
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

    const tween = gsap.to(track, {
      x: () => (isRTL ? getDistance() : -getDistance()),
      ease: 'none',
      scrollTrigger: {
        trigger: pinWrap,
        start: 'top top',
        end: () => `+=${Math.max(getDistance(), window.innerHeight * 0.9)}`,
        pin: true,
        pinSpacing: true,
        scrub: 0.7,
        anticipatePin: 1,
        invalidateOnRefresh: true,
        onUpdate: (self) => {
          if (progressBar) {
            progressBar.style.transform = `scaleX(${Math.max(0.02, self.progress)})`;
          }
          if (indexReadout) {
            const current = Math.min(totalBeats, Math.max(1, Math.floor(self.progress * totalBeats) + 1));
            indexReadout.textContent = formatter.format(current);
          }
        },
      },
    });

    tweens.push(tween);
    if (tween.scrollTrigger) {
      triggers.push(tween.scrollTrigger);
    }
  });

  // Recalculate once images/fonts settle
  const refreshTimer = window.setTimeout(() => ScrollTrigger.refresh(), 350);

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
