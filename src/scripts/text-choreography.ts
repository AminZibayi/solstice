import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';

gsap.registerPlugin(ScrollTrigger, SplitText);

/**
 * ERA-style three-grammar bilingual text choreography.
 *
 * Three distinct SplitText motion grammars keyed off `data-text`:
 *  - `h` : display headlines — 3D rotate-in (EN chars / FA words, never chars)
 *  - `a` : script accents (`.font-accent`) — rotateX sweep (EN) / RTL calligraphic wipe (FA)
 *  - `p` : editorial paragraphs & quotes — masked line rise
 *
 * CRITICAL RTL SAFEGUARD: Persian is never split by characters — cursive shaping and
 * ligatures would break. FA grammars degrade to word/line splits or unsplit clip wipes.
 */

type TextGrammar = 'h' | 'a' | 'p';
type TextTrigger = 'scroll' | 'hero' | 'horizontal';

interface TextRevealContext {
  reducedMotion: boolean;
  delay: number;
  trigger: TextTrigger;
  containerAnimation?: gsap.core.Animation;
  splits: SplitText[];
  cleanups: Array<() => void>;
}

function isDocumentRTL(): boolean {
  return document.documentElement.dir === 'rtl';
}

function makeVisible(el: HTMLElement): void {
  el.dataset.textReady = 'true';
  el.style.opacity = '1';
  el.style.visibility = 'visible';
  el.style.transform = 'none';
}

/** Force-reveal an element plus any SplitText children (fail-safe backstop). */
function forceRevealText(el: HTMLElement): void {
  el.dataset.textReady = 'true';
  el.style.opacity = '1';
  el.style.visibility = 'visible';
  el.style.transform = 'none';
  el.querySelectorAll('.split-line, .split-word, .split-char, .split-mask').forEach((node) => {
    const child = node as HTMLElement;
    child.style.opacity = '1';
    child.style.visibility = 'visible';
    child.style.transform = 'none';
  });
}

function getTranslateY(transform: string): number {
  if (!transform || transform === 'none') return 0;
  try {
    return new DOMMatrixReadOnly(transform).m42;
  } catch {
    return 0;
  }
}

/**
 * Returns true if the root element OR any split child is stuck hidden (opacity < 0.1)
 * or translated outside its line mask (|translateY| > 2px) while no tween is actively running.
 */
function hasStuckTextNode(el: HTMLElement): boolean {
  const candidates: Element[] = [
    el,
    ...Array.from(el.querySelectorAll('.split-char, .split-word, .split-line')),
  ];
  for (const node of candidates) {
    if (gsap.isTweening(node)) continue;
    const cs = getComputedStyle(node);
    if (Number(cs.opacity) < 0.1) return true;
    if (node.classList.contains('split-line') && Math.abs(getTranslateY(cs.transform)) > 2) {
      return true;
    }
  }
  return false;
}

/**
 * Shared reveal driver matching era-residence.com's exact `initial` -> `reveal` lifecycle:
 *  1. `gsap.set(targets, fromVars)` puts EVERY child into its hidden starting pose synchronously.
 *  2. Marks `el.dataset.textReady = 'true'` and `visibility: visible` (zero unsplit or stagger flash).
 *  3. Triggers `gsap.to(targets, toVars)` on enter (never staggered `fromTo` inside `scrollTrigger`,
 *     which leaves later staggered lines visibly flashing at y: 0 until their delay starts).
 */
function playReveal(
  el: HTMLElement,
  targets: Element[] | null,
  fromVars: gsap.TweenVars,
  toVars: gsap.TweenVars,
  ctx: TextRevealContext,
): void {
  if (!targets || targets.length === 0 || ctx.reducedMotion) {
    makeVisible(el);
    return;
  }

  const baseDelay = typeof toVars.delay === 'number' ? toVars.delay : 0;
  const vars: gsap.TweenVars = {
    ...toVars,
    ease: 'eraOut',
    delay: baseDelay + ctx.delay,
    overwrite: true,
  };

  // Lock every split child into its starting pose BEFORE unveiling the parent container
  gsap.set(targets, fromVars);
  el.dataset.textReady = 'true';
  el.style.visibility = 'visible';

  // Hero-triggered text waits for the preloader's aperture bloom to open.
  if (ctx.trigger === 'hero' && document.documentElement.dataset.preloading) {
    let played = false;
    const play = () => {
      if (played) return;
      played = true;
      gsap.to(targets, vars);
    };
    window.addEventListener('solstice:hero-reveal', play, { once: true });
    const fallback = window.setTimeout(play, 4000);
    ctx.cleanups.push(() => {
      window.removeEventListener('solstice:hero-reveal', play);
      window.clearTimeout(fallback);
      gsap.killTweensOf(targets);
    });
    return;
  }

  if (ctx.trigger === 'hero') {
    // No preloader on this page — play the hero lockup immediately from the hidden initial pose.
    gsap.to(targets, vars);
    return;
  }

  if (ctx.trigger === 'horizontal' && ctx.containerAnimation) {
    const isRTL = isDocumentRTL();
    let played = false;
    const st = ScrollTrigger.create({
      trigger: el,
      containerAnimation: ctx.containerAnimation,
      start: isRTL ? 'right 8%' : 'left 92%',
      once: true,
      onEnter: () => {
        if (played) return;
        played = true;
        gsap.to(targets, vars);
      },
    });
    ctx.cleanups.push(() => {
      st.kill();
      gsap.killTweensOf(targets);
    });
    return;
  }

  let played = false;
  const reveal = () => {
    if (played) return;
    played = true;
    gsap.to(targets, vars);
  };

  const st = ScrollTrigger.create({
    trigger: el,
    start: 'top bottom',
    once: true,
    onEnter: reveal,
  });

  // Ensure elements already above the fold reveal immediately (subpage hero headings, etc.)
  const rect = el.getBoundingClientRect();
  if (rect.top < window.innerHeight && rect.bottom > 0) {
    st.kill();
    reveal();
  }

  ctx.cleanups.push(() => {
    st.kill();
    gsap.killTweensOf(targets);
  });
}

/** `data-text="h"` — display headline grammar. */
export function animateTextH(el: HTMLElement, ctx: TextRevealContext): SplitText | null {
  const rtl = isDocumentRTL();
  try {
    const split = SplitText.create(el, {
      type: rtl ? 'words' : 'words,chars',
      smartWrap: !rtl,
      aria: 'none',
      wordsClass: 'split-word',
      charsClass: 'split-char',
      onSplit(self) {
        const targets = rtl
          ? (self.words as Element[])
          : (self.chars as Element[])?.length
            ? (self.chars as Element[])
            : (self.words as Element[]);
        playReveal(
          el,
          targets,
          rtl
            ? { rotateX: 44, yPercent: 50, opacity: 0 }
            : { rotateY: 90, yPercent: 50, opacity: 0 },
          rtl
            ? { rotateX: 0, yPercent: 0, opacity: 1, duration: 1.2, stagger: 0.09 }
            : {
                rotateY: 0,
                yPercent: 0,
                opacity: 1,
                duration: 1.2,
                stagger: targets.length > 18 ? { amount: 0.75, from: 'start' } : 0.05,
              },
          ctx,
        );
      },
    });
    ctx.splits.push(split);
    return split;
  } catch {
    makeVisible(el);
    return null;
  }
}

/** `data-text="a"` — script accent (`.font-accent`) grammar. */
export function animateTextA(el: HTMLElement, ctx: TextRevealContext): SplitText | null {
  const rtl = isDocumentRTL();

  // FA: unsplit right-to-left calligraphic clip wipe (preserves every ligature).
  if (rtl) {
    if (ctx.reducedMotion) {
      makeVisible(el);
      return null;
    }
    const fromVars = { clipPath: 'inset(0% 0% 0% 100%)', x: 14, opacity: 0 };
    const toVars = { clipPath: 'inset(0% 0% 0% 0%)', x: 0, opacity: 1, duration: 1.2 };
    playReveal(el, [el], fromVars, toVars, ctx);
    return null;
  }

  // EN: per-character rotateX sweep rising from the baseline.
  try {
    const split = SplitText.create(el, {
      type: 'chars',
      smartWrap: true,
      aria: 'none',
      charsClass: 'split-char',
      onSplit(self) {
        playReveal(
          el,
          self.chars as Element[],
          { rotateX: 90, x: '4rem', transformOrigin: 'center bottom', opacity: 0 },
          { rotateX: 0, x: 0, opacity: 1, duration: 1.2, stagger: 0.055 },
          ctx,
        );
      },
    });
    ctx.splits.push(split);
    return split;
  } catch {
    makeVisible(el);
    return null;
  }
}

/** `data-text="p"` — editorial paragraph / quote grammar (masked line rise). */
export function animateTextP(el: HTMLElement, ctx: TextRevealContext): SplitText | null {
  const rtl = isDocumentRTL();
  try {
    const split = SplitText.create(el, {
      type: rtl ? 'lines' : 'lines,words',
      mask: 'lines',
      aria: 'none',
      linesClass: 'split-line',
      wordsClass: 'split-word',
      onSplit(self) {
        playReveal(
          el,
          self.lines as Element[],
          { yPercent: 110 },
          { yPercent: 0, duration: 1.2, stagger: 0.1 },
          ctx,
        );
      },
    });
    ctx.splits.push(split);
    return split;
  } catch {
    makeVisible(el);
    return null;
  }
}

/**
 * Bind `[data-text-trigger="horizontal"]` elements inside a horizontal track to
 * its `containerAnimation` so off-screen spreads animate as they enter horizontally.
 */
export function initHorizontalTextChoreography(
  track: HTMLElement,
  containerAnimation: gsap.core.Animation,
  reducedMotion: boolean,
): () => void {
  const splits: SplitText[] = [];
  const cleanups: Array<() => void> = [];
  const elements = track.querySelectorAll<HTMLElement>('[data-text-trigger="horizontal"]');

  if (!elements.length) return () => {};

  const ctx = gsap.context(() => {
    elements.forEach((el) => {
      if (reducedMotion) {
        makeVisible(el);
        return;
      }

      const grammar = (el.dataset.text ?? 'p') as TextGrammar;
      const delay = Number(el.dataset.textDelay ?? '0') || 0;
      const opts: TextRevealContext = {
        reducedMotion,
        delay,
        trigger: 'horizontal',
        containerAnimation,
        splits,
        cleanups,
      };

      if (grammar === 'h') {
        animateTextH(el, opts);
      } else if (grammar === 'a') {
        animateTextA(el, opts);
      } else {
        animateTextP(el, opts);
      }
    });
  }, track);

  return () => {
    ctx.revert();
    splits.forEach((split) => {
      try {
        split.revert();
      } catch {
        // Ignore already reverted
      }
    });
    cleanups.forEach((fn) => {
      try {
        fn();
      } catch {
        // Ignore
      }
    });
    cleanups.length = 0;
    splits.length = 0;
  };
}

/**
 * Boot the choreography for every `[data-text]` (and legacy `[data-split]`, aliased to `p`).
 * Returns a cleanup function that reverts splits, tweens, triggers and listeners.
 */
export function initTextChoreography(reducedMotion: boolean): () => void {
  const splits: SplitText[] = [];
  const cleanups: Array<() => void> = [];
  const failSafeTimers: number[] = [];

  const ctx = gsap.context(() => {
    const elements = document.querySelectorAll<HTMLElement>('[data-text], [data-split]');

    elements.forEach((el) => {
      if (reducedMotion) {
        makeVisible(el);
        return;
      }

      // Off-screen horizontal-track spreads are wired by horizontal.ts via containerAnimation.
      if (el.dataset.textTrigger === 'horizontal') return;

      const grammar = (el.dataset.text ?? 'p') as TextGrammar;
      const delay = Number(el.dataset.textDelay ?? '0') || 0;
      const trigger: TextTrigger = el.dataset.textTrigger === 'hero' ? 'hero' : 'scroll';
      const opts: TextRevealContext = { reducedMotion, delay, trigger, splits, cleanups };

      if (grammar === 'h') {
        animateTextH(el, opts);
      } else if (grammar === 'a') {
        animateTextA(el, opts);
      } else {
        animateTextP(el, opts);
      }
    });

    // Splitting changes line boxes; recompute ScrollTrigger metrics once layout settles.
    ScrollTrigger.refresh();
  });

  // Fail-safe IntersectionObserver: nothing may freeze invisible or masked off-line.
  const observer =
    !reducedMotion && typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(
          (entries) => {
            entries.forEach((entry) => {
              if (!entry.isIntersecting) return;
              const el = entry.target as HTMLElement;
              const timer = window.setTimeout(() => {
                if (
                  el.dataset.textTrigger === 'hero' &&
                  document.documentElement.dataset.preloading
                ) {
                  return;
                }
                if (hasStuckTextNode(el)) {
                  forceRevealText(el);
                }
              }, 1400);
              failSafeTimers.push(timer);
              observer?.unobserve(el);
            });
          },
          { threshold: 0.05 },
        )
      : null;

  if (observer && !reducedMotion) {
    document.querySelectorAll<HTMLElement>('[data-text], [data-split]').forEach((el) => {
      if (el.dataset.textTrigger === 'horizontal') return;
      if (el.dataset.textTrigger === 'hero' && document.documentElement.dataset.preloading) {
        return;
      }
      observer?.observe(el);
    });
  }

  return () => {
    observer?.disconnect();
    failSafeTimers.forEach((id) => {
      window.clearTimeout(id);
    });
    failSafeTimers.length = 0;
    ctx.revert();
    splits.forEach((split) => {
      try {
        split.revert();
      } catch {
        // Ignore already reverted
      }
    });
    cleanups.forEach((fn) => {
      try {
        fn();
      } catch {
        // Ignore
      }
    });
    cleanups.length = 0;
    splits.length = 0;
  };
}
