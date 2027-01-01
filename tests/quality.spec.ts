import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const ROUTES = [
  { path: '/solstice/', dir: 'ltr' },
  { path: '/solstice/fa/', dir: 'rtl' },
  { path: '/solstice/projects', dir: 'ltr' },
  { path: '/solstice/floor-plans', dir: 'ltr' },
  { path: '/solstice/contact', dir: 'ltr' },
] as const;

async function dismissPreloader(page: Page): Promise<void> {
  const preloader = page.locator('[data-preloader]');
  if ((await preloader.count()) === 0) return;

  const isVisible = await preloader
    .first()
    .isVisible()
    .catch(() => false);
  if (isVisible) {
    await page.keyboard.press('Escape').catch(() => {});
  }

  await page
    .waitForFunction(
      () => {
        const el = document.querySelector<HTMLElement>('[data-preloader]');
        if (!el) return true;
        const style = window.getComputedStyle(el);
        return (
          style.display === 'none' ||
          style.visibility === 'hidden' ||
          style.pointerEvents === 'none' ||
          Number.parseFloat(style.opacity || '1') < 0.05
        );
      },
      undefined,
      { timeout: 3000 },
    )
    .catch(() => {});
}

async function openReadyPage(page: Page, routePath: string): Promise<void> {
  await page.addInitScript(() => {
    try {
      sessionStorage.setItem('solstice_preloader_v3', '1');
    } catch {}
  });
  const response = await page.goto(routePath, { waitUntil: 'load' });
  expect(response?.status()).toBe(200);
  await page.evaluate(() => document.fonts.ready);
  // dismissPreloader waits until the veil is removed (normal) or display:none (reduced motion)
  await dismissPreloader(page);
  await page.waitForTimeout(300);
}

async function scrollInstantToRatio(page: Page, ratio: number): Promise<void> {
  await page.evaluate((r) => {
    const maxScroll = Math.max(
      0,
      Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) -
        (document.documentElement.clientHeight || window.innerHeight),
    );
    window.scrollTo({ top: Math.round(maxScroll * r), behavior: 'instant' });
  }, ratio);
  await page.waitForTimeout(220);
}

async function scrollThroughPage(page: Page, step = 480): Promise<void> {
  const height = await page.evaluate(() =>
    Math.max(
      document.body ? document.body.scrollHeight : 0,
      document.documentElement ? document.documentElement.scrollHeight : 0,
    ),
  );
  for (let y = 0; y <= height; y += step) {
    await page.evaluate((yy) => window.scrollTo({ top: yy, behavior: 'instant' }), y);
    await page.waitForTimeout(70);
  }
  // Let once-triggered reveals + the IntersectionObserver fail-safe settle
  await page.waitForTimeout(1300);
}

async function waitForScrollSettled(page: Page, timeoutMs = 2600): Promise<number> {
  const start = Date.now();
  let lastY = await page.evaluate(() => window.scrollY);
  let stableFrames = 0;
  while (Date.now() - start < timeoutMs) {
    await page.waitForTimeout(80);
    const nextY = await page.evaluate(() => window.scrollY);
    if (Math.abs(nextY - lastY) < 1) {
      stableFrames++;
      if (stableFrames >= 3) return nextY;
    } else {
      stableFrames = 0;
      lastY = nextY;
    }
  }
  return lastY;
}

for (const { path: routePath, dir } of ROUTES) {
  test(`quality, overflow & WCAG 2.2 AA gate: ${routePath}`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    const response = await page.goto(routePath, { waitUntil: 'load' });
    expect(response?.status()).toBe(200);
    await dismissPreloader(page);

    expect(pageErrors).toEqual([]);

    // Document direction & single H1 outline
    await expect(page.locator('html')).toHaveAttribute('dir', dir);
    expect(await page.locator('h1').count()).toBe(1);

    // Zero horizontal overflow on desktop & mobile
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(hasOverflow).toBe(false);

    // Zero broken images (skip intentionally deferred placeholders without src before scroll hydration)
    const brokenImgs = await page.evaluate(() =>
      [...document.querySelectorAll('img')]
        .filter((img) => {
          const src = img.getAttribute('src');
          if (!src && (img.hasAttribute('data-cloud-src') || img.hasAttribute('data-src'))) {
            return false;
          }
          return img.complete && img.naturalWidth === 0;
        })
        .map((img) => img.src || img.outerHTML.slice(0, 80)),
    );
    expect(brokenImgs).toEqual([]);

    // Automated WCAG 2.0 / 2.1 / 2.2 AA accessibility scan
    const axeResults = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(axeResults.violations).toEqual([]);
  });
}

test('Variant D chameleon header switches dark -> light -> dark across chapters', async ({
  page,
}) => {
  await page.goto('/solstice/', { waitUntil: 'load' });
  await dismissPreloader(page);

  const header = page.locator('header[data-site-header]');
  await expect(header).toHaveAttribute('data-header-tone', 'dark');

  await page.locator('#chapter-location').scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  await expect(header).toHaveAttribute('data-header-tone', 'light');

  await page.locator('#chapter-disciplines').scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  await expect(header).toHaveAttribute('data-header-tone', 'dark');
});

test('Footer legal links resolve cleanly with /solstice base path', async ({ page, request }) => {
  await page.goto('/solstice/', { waitUntil: 'load' });
  await dismissPreloader(page);

  const privacyLink = page.locator('footer a[href$="/contact/#privacy"]').first();
  const termsLink = page.locator('footer a[href$="/contact/#terms"]').first();

  await expect(privacyLink).toHaveAttribute('href', /\/solstice\/contact\/#privacy$/);
  await expect(termsLink).toHaveAttribute('href', /\/solstice\/contact\/#terms$/);

  const privacyRes = await request.get('/solstice/contact/');
  expect(privacyRes.status()).toBe(200);
});

test('og:image meta tag exists and resolves HTTP 200', async ({ page, request }) => {
  await page.goto('/solstice/', { waitUntil: 'load' });

  const ogImage = await page.locator('meta[property="og:image"]').getAttribute('content');
  expect(ogImage).toBeTruthy();

  const ogUrl = new URL(ogImage as string);
  const localPath = ogUrl.pathname;
  const res = await request.get(localPath);
  expect(res.status()).toBe(200);
});

test('brand icons, apple-touch-icon, and base-aware webmanifest resolve HTTP 200', async ({
  page,
  request,
}) => {
  await page.goto('/solstice/', { waitUntil: 'load' });

  const svgIconHref = await page
    .locator('link[rel="icon"][type="image/svg+xml"]')
    .getAttribute('href');
  const icoIconHref = await page
    .locator('link[rel="icon"][href$="favicon.ico"]')
    .getAttribute('href');
  const appleIconHref = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  const manifestHref = await page.locator('link[rel="manifest"]').getAttribute('href');

  expect(svgIconHref).toBe('/solstice/favicon.svg');
  expect(icoIconHref).toBe('/solstice/favicon.ico');
  expect(appleIconHref).toBe('/solstice/apple-touch-icon.png');
  expect(manifestHref).toBe('/solstice/site.webmanifest');

  for (const href of [svgIconHref, icoIconHref, appleIconHref, manifestHref]) {
    const res = await request.get(href as string);
    expect(res.status(), `${href} should return 200`).toBe(200);
  }

  const manifestRes = await request.get(manifestHref as string);
  const manifest = (await manifestRes.json()) as {
    id: string;
    start_url: string;
    scope: string;
    icons: Array<{ src: string; sizes: string; purpose?: string }>;
  };

  expect(manifest.id).toBe('/solstice/');
  expect(manifest.start_url).toBe('/solstice/');
  expect(manifest.scope).toBe('/solstice/');
  expect(manifest.icons.length).toBeGreaterThanOrEqual(4);

  const purposes = new Set(manifest.icons.map((i) => `${i.sizes}:${i.purpose ?? 'any'}`));
  expect(purposes.has('192x192:any')).toBe(true);
  expect(purposes.has('512x512:any')).toBe(true);
  expect(purposes.has('192x192:maskable')).toBe(true);
  expect(purposes.has('512x512:maskable')).toBe(true);

  for (const icon of manifest.icons) {
    expect(icon.src.startsWith('/solstice/icons/')).toBe(true);
    const iconRes = await request.get(icon.src);
    expect(iconRes.status(), `Manifest icon ${icon.src} should return 200`).toBe(200);
  }
});

test('Persian preloader renders Persepolis 8-Petal astrolabe emblem without English ring text', async ({
  page,
}) => {
  await page.goto('/solstice/fa/', { waitUntil: 'domcontentloaded' });

  const emblem = page.locator('#solstice-preloader svg[data-brand-emblem]');
  await expect(emblem).toHaveAttribute('data-emblem-locale', 'fa');
  await expect(emblem.locator('[data-astrolabe-ring] line')).toHaveCount(24);
  await expect(emblem.locator('[data-persepolis-lotus] [data-lotus-petal]')).toHaveCount(2);
  await expect(emblem.locator('textPath')).toHaveCount(0);

  const emblemText = (await emblem.textContent()) ?? '';
  expect(emblemText).not.toMatch(/SOLSTICE|ARCHITECTS/i);
});

test('Hero hotspot pin 2 opens without navigating and morphs to close icon on desktop', async ({
  page,
  isMobile,
}) => {
  await page.goto('/solstice/', { waitUntil: 'load' });
  await dismissPreloader(page);

  const secondWrap = page.locator('[data-hotspot-wrap]').nth(1);
  const secondTrigger = secondWrap.locator('[data-hotspot-trigger]');

  await secondTrigger.click();
  await expect(secondWrap).toHaveAttribute('data-open', 'true');
  await expect(secondTrigger).toHaveAttribute('aria-expanded', 'true');
  expect(page.url()).not.toContain('/projects');

  if (!isMobile) {
    await expect(secondTrigger.locator('.hotspot-x-icon')).toHaveCSS('opacity', '1');
  }
});

test('SunDialProgress hides native scrollbar, auto-fades at load/idle/footer, and wakes on scroll/hover/click', async ({
  page,
  isMobile,
}) => {
  await page.goto('/solstice/', { waitUntil: 'load' });
  await dismissPreloader(page);

  const scrollbarWidth = await page.evaluate(() =>
    window.getComputedStyle(document.documentElement).getPropertyValue('scrollbar-width').trim(),
  );
  expect(scrollbarWidth).toBe('none');

  const sundial = isMobile
    ? page.locator('button[data-sundial], div[data-sundial]').first()
    : page.locator('aside[data-sundial]').first();

  // Faded on initial page load before scrolling
  await expect(sundial).toHaveAttribute('data-visible', 'false');

  // Remains hidden below the 3.5% scroll threshold
  await scrollInstantToRatio(page, 0.02);
  await page.waitForTimeout(150);
  await expect(sundial).toHaveAttribute('data-visible', 'false');

  // Wakes on scroll inside #chapter-story and #chapter-facts
  await page.locator('#chapter-story').scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  await expect(sundial).toHaveAttribute('data-visible', 'true');
  const storyOpacity = await sundial.evaluate((el) => window.getComputedStyle(el).opacity);
  expect(storyOpacity).toBe('1');

  await page.locator('#chapter-facts').scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  await expect(sundial).toHaveAttribute('data-visible', 'true');
  const factsOpacity = await sundial.evaluate((el) => window.getComputedStyle(el).opacity);
  expect(factsOpacity).toBe('1');

  // Fades when reaching the footer
  await scrollInstantToRatio(page, 1);
  await expect(sundial).toHaveAttribute('data-footer-near', 'true');
  await expect(sundial).toHaveAttribute('data-visible', 'false');

  // Wakes on hover (desktop) or pointer interaction (mobile) even in the footer
  if (isMobile) {
    await sundial.dispatchEvent('pointerdown');
    await expect(sundial).toHaveAttribute('data-visible', 'true');
  } else {
    await sundial.hover();
    await expect(sundial).toHaveAttribute('data-visible', 'true');
    await page.waitForTimeout(300);
    const hoverOpacity = await sundial.evaluate((el) => window.getComputedStyle(el).opacity);
    expect(hoverOpacity).toBe('1');

    // Clicking the top button and moving the pointer away must fade back to hidden at top
    await sundial.locator('[data-sundial-top]').click();
    await page.mouse.move(10, 10);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeLessThan(10);
    await expect(sundial).toHaveAttribute('data-visible', 'false');
    await expect
      .poll(() => sundial.evaluate((el) => Number.parseFloat(window.getComputedStyle(el).opacity)))
      .toBe(0);
  }
});

test('SunDialProgress tracks 0%-100% accurately across pinned #chapter-story and resize', async ({
  page,
  isMobile,
}) => {
  await openReadyPage(page, '/solstice/');

  const rootSelector = isMobile ? 'div[data-sundial="mobile"]' : 'aside[data-sundial="desktop"]';
  const root = page.locator(rootSelector);
  await expect(root).toHaveAttribute('data-sundial-ready', 'true');
  await expect(root).toHaveAttribute('data-scrollable', 'true');

  for (const ratio of [0, 0.25, 0.5, 0.75, 1]) {
    await scrollInstantToRatio(page, ratio);

    const metrics = await page.evaluate(
      ({ sel, mobile }) => {
        const el = document.querySelector<HTMLElement>(sel);
        if (!el) throw new Error(`Missing ${sel}`);
        const maxScroll = Math.max(
          1,
          Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) -
            (document.documentElement.clientHeight || window.innerHeight),
        );
        const expectedRatio = Math.max(0, Math.min(1, window.scrollY / maxScroll));
        const pctVal = el
          .querySelector<HTMLElement>('[data-sundial-pct-value]')
          ?.textContent?.trim();
        const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
        const opacity = window.getComputedStyle(el).opacity;

        if (!mobile) {
          const scrubber = el.querySelector<HTMLElement>('[data-sundial-scrubber]');
          const track = el.querySelector<HTMLElement>('[data-sundial-track]');
          const fill = el.querySelector<HTMLElement>('[data-sundial-fill]');
          const orb = el.querySelector<HTMLElement>('[data-sundial-orb]');
          const trackRect = track?.getBoundingClientRect();
          const fillRect = fill?.getBoundingClientRect();
          const orbRect = orb?.getBoundingClientRect();
          return {
            expectedRatio,
            pctVal,
            overflow,
            opacity,
            atTop: el.dataset.atTop,
            atEnd: el.dataset.atEnd,
            ariaNow: Number(scrubber?.getAttribute('aria-valuenow') ?? '-1'),
            trackTopDelta: trackRect && fillRect ? fillRect.top - trackRect.top : 99,
            fillRatio:
              trackRect && fillRect && trackRect.height > 0
                ? fillRect.height / trackRect.height
                : -1,
            orbRatio:
              trackRect && orbRect && trackRect.height > 0
                ? (orbRect.top + orbRect.height / 2 - trackRect.top) / trackRect.height
                : -1,
          };
        }

        const ring = el.querySelector<HTMLElement>('[data-sundial-ring]');
        const orb = el.querySelector<HTMLElement>('[data-sundial-orb]');
        const prog = el.querySelector<HTMLProgressElement>('[data-sundial-progress]');
        const btn = el.querySelector<HTMLElement>('[data-sundial-top]');
        const btnRect = btn?.getBoundingClientRect();
        const orbMatch = (orb?.style.transform || '').match(/rotate\(([-\d.]+)deg\)/);
        return {
          expectedRatio,
          pctVal,
          overflow,
          opacity,
          atTop: el.dataset.atTop,
          atEnd: el.dataset.atEnd,
          ariaNow: prog ? prog.value : -1,
          ringP: Number.parseFloat(ring?.style.getPropertyValue('--sundial-p') || '-1'),
          orbDeg: orbMatch ? Number.parseFloat(orbMatch[1]) : -1,
          btnWidth: btnRect?.width ?? 0,
          btnHeight: btnRect?.height ?? 0,
          btnReady: btn?.dataset.ready,
        };
      },
      { sel: rootSelector, mobile: isMobile },
    );

    const expectedPct = Math.round(metrics.expectedRatio * 100);
    if (ratio > 0 && ratio < 1) {
      await expect(root).toHaveAttribute('data-visible', 'true');
    }
    expect(metrics.overflow).toBe(false);
    expect(Math.abs(metrics.ariaNow - expectedPct)).toBeLessThanOrEqual(1);
    expect(Number(metrics.pctVal)).toBe(metrics.ariaNow);

    if (ratio === 0) {
      expect(metrics.ariaNow).toBe(0);
      expect(metrics.pctVal).toBe('00');
      expect(metrics.atTop).toBe('true');
      expect(metrics.atEnd).toBe('false');
    } else if (ratio === 1) {
      expect(metrics.ariaNow).toBe(100);
      expect(metrics.pctVal).toBe('100');
      expect(metrics.atEnd).toBe('true');
    }

    if (!isMobile) {
      expect(Math.abs(metrics.trackTopDelta as number)).toBeLessThanOrEqual(0.6);
      expect(Math.abs((metrics.fillRatio as number) - metrics.expectedRatio)).toBeLessThanOrEqual(
        0.015,
      );
      expect(Math.abs((metrics.orbRatio as number) - metrics.expectedRatio)).toBeLessThanOrEqual(
        0.015,
      );
    } else {
      expect(Math.abs((metrics.ringP as number) - metrics.expectedRatio)).toBeLessThanOrEqual(
        0.015,
      );
      expect(
        Math.abs((metrics.orbDeg as number) - metrics.expectedRatio * 360),
      ).toBeLessThanOrEqual(2);
      expect(metrics.btnWidth).toBeGreaterThanOrEqual(44);
      expect(metrics.btnHeight).toBeGreaterThanOrEqual(44);
      if (ratio >= 0.25) {
        expect(metrics.btnReady).toBe('true');
      }
    }
  }

  // Verify monotonic progress entering, traversing, and exiting pinned #chapter-story
  const storyRange = await page.evaluate(() => {
    const story = document.getElementById('chapter-story');
    const pinTarget = story?.parentElement?.classList.contains('pin-spacer')
      ? story.parentElement
      : story;
    const maxScroll = Math.max(
      1,
      Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) -
        (document.documentElement.clientHeight || window.innerHeight),
    );
    const rect = pinTarget?.getBoundingClientRect();
    const top = rect ? rect.top + window.scrollY : 0;
    const bottom = rect ? rect.bottom + window.scrollY : 0;
    return { top, bottom, maxScroll };
  });

  const pinSamples: number[] = [];
  for (const frac of [0.05, 0.4, 0.75, 1.08]) {
    const y = Math.min(
      storyRange.maxScroll,
      Math.max(0, storyRange.top + (storyRange.bottom - storyRange.top) * frac),
    );
    await page.evaluate((pos) => window.scrollTo({ top: Math.round(pos), behavior: 'instant' }), y);
    await page.waitForTimeout(180);
    const val = await page.evaluate(
      ({ sel, mobile }) => {
        const el = document.querySelector<HTMLElement>(sel);
        if (!el) return -1;
        return mobile
          ? (el.querySelector<HTMLProgressElement>('[data-sundial-progress]')?.value ?? -1)
          : Number(
              el
                .querySelector<HTMLElement>('[data-sundial-scrubber]')
                ?.getAttribute('aria-valuenow') ?? '-1',
            );
      },
      { sel: rootSelector, mobile: isMobile },
    );
    pinSamples.push(val);
  }
  expect(pinSamples[0]).toBeLessThan(pinSamples[1]);
  expect(pinSamples[1]).toBeLessThan(pinSamples[2]);
  expect(pinSamples[2]).toBeLessThan(pinSamples[3]);

  // Trigger resize mid-pin and verify viewport resize recalculates maxScroll accurately
  const resizedViewport = isMobile ? { width: 390, height: 680 } : { width: 1280, height: 720 };
  await page.setViewportSize(resizedViewport);
  await page.waitForTimeout(450);

  if (!isMobile) {
    const tickOrderOk = await page.evaluate(() => {
      const tops = [
        ...document.querySelectorAll<HTMLElement>('[data-sundial-ticks] .sundial-tick'),
      ].map((t) => Number.parseFloat(t.style.top || '0'));
      return tops.length >= 9 && tops.every((v, i) => i === 0 || v >= tops[i - 1] - 0.01);
    });
    expect(tickOrderOk).toBe(true);
  }

  await scrollInstantToRatio(page, 0.5);
  const midAfterResize = await page.evaluate(
    ({ sel, mobile }) => {
      const el = document.querySelector<HTMLElement>(sel);
      return mobile
        ? (el?.querySelector<HTMLProgressElement>('[data-sundial-progress]')?.value ?? -1)
        : Number(
            el
              ?.querySelector<HTMLElement>('[data-sundial-scrubber]')
              ?.getAttribute('aria-valuenow') ?? '-1',
          );
    },
    { sel: rootSelector, mobile: isMobile },
  );
  expect(Math.abs(midAfterResize - 50)).toBeLessThanOrEqual(2);

  await scrollInstantToRatio(page, 1);
  const endAfterResize = await page.evaluate(
    ({ sel, mobile }) => {
      const el = document.querySelector<HTMLElement>(sel);
      return mobile
        ? (el?.querySelector<HTMLProgressElement>('[data-sundial-progress]')?.value ?? -1)
        : Number(
            el
              ?.querySelector<HTMLElement>('[data-sundial-scrubber]')
              ?.getAttribute('aria-valuenow') ?? '-1',
          );
    },
    { sel: rootSelector, mobile: isMobile },
  );
  expect(endAfterResize).toBe(100);
});

test('SunDialProgress has zero conflicting CSS transitions and updates smoothly per rAF frame', async ({
  page,
  isMobile,
}) => {
  await openReadyPage(page, '/solstice/');

  const transitionCheck = await page.evaluate((mobile) => {
    const hasNonZeroTransitionOn = (el: Element | null, props: string[]) => {
      if (!el) return false;
      const cs = window.getComputedStyle(el);
      const names = cs.transitionProperty.split(',').map((s) => s.trim());
      const durs = cs.transitionDuration.split(',').map((s) => Number.parseFloat(s) || 0);
      return names.some((name, i) => {
        const dur = durs[i % durs.length] ?? 0;
        if (dur <= 0) return false;
        return name === 'all' || props.includes(name);
      });
    };

    if (!mobile) {
      const fill = document.querySelector('aside[data-sundial="desktop"] [data-sundial-fill]');
      const orb = document.querySelector('aside[data-sundial="desktop"] [data-sundial-orb]');
      return {
        fillConflict: hasNonZeroTransitionOn(fill, ['transform', 'height', 'scale']),
        orbConflict: hasNonZeroTransitionOn(orb, ['transform', 'top', 'translate']),
      };
    }

    const ring = document.querySelector('div[data-sundial="mobile"] [data-sundial-ring]');
    const orb = document.querySelector('div[data-sundial="mobile"] [data-sundial-orb]');
    return {
      ringConflict: hasNonZeroTransitionOn(ring, ['--sundial-p', 'background', 'background-image']),
      orbConflict: hasNonZeroTransitionOn(orb, ['transform', 'rotate']),
    };
  }, isMobile);

  expect(Object.values(transitionCheck).every((v) => v === false)).toBe(true);

  if (!isMobile) {
    // Sample consecutive rAF frames during Lenis wheel scroll to verify monotonic frame-locked sync
    const framePromise = page.evaluate(
      () =>
        new Promise<Array<{ scrollRatio: number; fillScale: number }>>((resolve) => {
          const fill = document.querySelector<HTMLElement>(
            'aside[data-sundial="desktop"] [data-sundial-fill]',
          );
          const samples: Array<{ scrollRatio: number; fillScale: number }> = [];
          const start = performance.now();
          const step = () => {
            const maxScroll = Math.max(
              1,
              Math.max(document.documentElement.scrollHeight, document.body.scrollHeight) -
                (document.documentElement.clientHeight || window.innerHeight),
            );
            const tf = fill?.style.transform || '';
            const m = tf.match(/scaleY\(([-\d.]+)\)/);
            samples.push({
              scrollRatio: window.scrollY / maxScroll,
              fillScale: m ? Number.parseFloat(m[1]) : 0,
            });
            if (performance.now() - start < 750) {
              requestAnimationFrame(step);
            } else {
              resolve(samples);
            }
          };
          requestAnimationFrame(step);
        }),
    );

    await page.mouse.move(720, 450);
    await page.mouse.wheel(0, 520);
    await page.waitForTimeout(120);
    await page.mouse.wheel(0, 520);
    await page.waitForTimeout(120);
    await page.mouse.wheel(0, 520);

    const samples = await framePromise;
    const uniqueScales = new Set(samples.map((s) => s.fillScale.toFixed(4)));
    expect(uniqueScales.size).toBeGreaterThanOrEqual(8);

    // Every sampled frame should remain monotonic and closely locked to scrollRatio
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i].fillScale).toBeGreaterThanOrEqual(samples[i - 1].fillScale - 0.001);
      expect(Math.abs(samples[i].fillScale - samples[i].scrollRatio)).toBeLessThanOrEqual(0.025);
    }
  }
});

test('SunDialProgress desktop scrubbing, chapter ticks, tooltip, keyboard, and back-to-top work', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Desktop vertical scrubber interactions');
  await openReadyPage(page, '/solstice/');

  const root = page.locator('aside[data-sundial="desktop"]');
  const scrubber = root.locator('[data-sundial-scrubber]');
  const tooltip = root.locator('[data-sundial-tooltip]');

  await expect(root).toHaveAttribute('data-has-chapters', 'true');
  expect(await root.locator('[data-sundial-ticks] .sundial-tick').count()).toBeGreaterThanOrEqual(
    9,
  );

  // Hover reveals chapter + percentage tooltip inside viewport; Escape dismisses (WCAG 1.4.13)
  const box = await scrubber.boundingBox();
  expect(box).not.toBeNull();
  const sBox = box as NonNullable<typeof box>;

  await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + sBox.height * 0.42);
  await expect(tooltip).toHaveAttribute('data-visible', 'true');
  const tooltipInfo = await page.evaluate(() => {
    const pill = document.querySelector<HTMLElement>(
      'aside[data-sundial="desktop"] .sundial-tooltip-pill',
    );
    const ch = document
      .querySelector<HTMLElement>('[data-sundial-tooltip-chapter]')
      ?.textContent?.trim();
    const pct = document
      .querySelector<HTMLElement>('[data-sundial-tooltip-pct]')
      ?.textContent?.trim();
    const rect = pill?.getBoundingClientRect();
    return {
      ch,
      pct,
      inViewport: Boolean(rect && rect.left >= 0 && rect.right <= window.innerWidth),
    };
  });
  expect(tooltipInfo.ch?.length).toBeGreaterThan(0);
  expect(tooltipInfo.pct).toMatch(/^\d{2,3}%$/);
  expect(tooltipInfo.inViewport).toBe(true);

  await page.keyboard.press('Escape');
  await expect(tooltip).toHaveAttribute('data-visible', 'false');

  // Click-to-scrub around 70%
  await page.mouse.click(sBox.x + sBox.width / 2, sBox.y + sBox.height * 0.7);
  await waitForScrollSettled(page);
  const afterClickNow = Number(await scrubber.getAttribute('aria-valuenow'));
  expect(afterClickNow).toBeGreaterThanOrEqual(62);
  expect(afterClickNow).toBeLessThanOrEqual(78);

  // Pointer drag scrubbing from ~20% down to ~82%
  await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + sBox.height * 0.2);
  await page.mouse.down();
  await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + sBox.height * 0.5, { steps: 6 });
  await expect(root).toHaveAttribute('data-scrubbing', 'true');
  await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + sBox.height * 0.82, { steps: 8 });
  await page.mouse.up();
  await expect(root).toHaveAttribute('data-scrubbing', 'false');
  await page.waitForTimeout(160);
  const afterDragNow = Number(await scrubber.getAttribute('aria-valuenow'));
  expect(Math.abs(afterDragNow - 82)).toBeLessThanOrEqual(4);

  // Keyboard navigation on slider: Home -> ArrowDown -> PageDown -> ArrowUp -> End
  await scrubber.focus();
  await page.keyboard.press('Home');
  await waitForScrollSettled(page);
  expect(Number(await scrubber.getAttribute('aria-valuenow'))).toBe(0);

  await page.keyboard.press('ArrowDown');
  await waitForScrollSettled(page);
  const afterArrowDown = Number(await scrubber.getAttribute('aria-valuenow'));
  expect(afterArrowDown).toBeGreaterThanOrEqual(3);
  expect(afterArrowDown).toBeLessThanOrEqual(8);

  await page.keyboard.press('PageDown');
  await waitForScrollSettled(page);
  const afterPageDown = Number(await scrubber.getAttribute('aria-valuenow'));
  expect(afterPageDown).toBeGreaterThan(afterArrowDown);

  await page.keyboard.press('End');
  await waitForScrollSettled(page);
  expect(Number(await scrubber.getAttribute('aria-valuenow'))).toBe(100);

  // Dedicated Back-to-Top button returns cleanly to 0%
  await root.locator('[data-sundial-top]').click();
  await waitForScrollSettled(page);
  expect(Number(await scrubber.getAttribute('aria-valuenow'))).toBe(0);
});

test('SunDialProgress mobile dial smart-advances from top and returns to top when scrolled', async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'Mobile floating dial tap interaction');
  await openReadyPage(page, '/solstice/');

  const root = page.locator('div[data-sundial="mobile"]');
  const btn = root.locator('[data-sundial-top]');

  // Tap at 0% advances cleanly into page
  await btn.tap();
  const yAfterAdvance = await waitForScrollSettled(page);
  expect(yAfterAdvance).toBeGreaterThan(200);

  // Scroll to 60%, tap returns to 0%
  await scrollInstantToRatio(page, 0.6);
  await expect(btn).toHaveAttribute('data-ready', 'true');
  await btn.tap();
  const yAfterTop = await waitForScrollSettled(page);
  expect(yAfterTop).toBeLessThanOrEqual(5);
  expect(await root.locator('[data-sundial-pct-value]').textContent()).toBe('00');
});

test('SunDialProgress falls back gracefully on non-chapter subpages (/projects, /contact)', async ({
  page,
  isMobile,
}) => {
  for (const route of ['/solstice/projects', '/solstice/contact']) {
    await openReadyPage(page, route);

    const rootSelector = isMobile ? 'div[data-sundial="mobile"]' : 'aside[data-sundial="desktop"]';
    const root = page.locator(rootSelector);
    await expect(root).toHaveAttribute('data-sundial-ready', 'true');

    if (!isMobile) {
      await expect(root).toHaveAttribute('data-has-chapters', 'false');
      expect(await root.locator('[data-sundial-ticks] .sundial-tick').count()).toBe(0);
    }

    await scrollInstantToRatio(page, 0.5);
    const midVal = await page.evaluate(
      ({ sel, mobile }) => {
        const el = document.querySelector<HTMLElement>(sel);
        return mobile
          ? (el?.querySelector<HTMLProgressElement>('[data-sundial-progress]')?.value ?? -1)
          : Number(
              el
                ?.querySelector<HTMLElement>('[data-sundial-scrubber]')
                ?.getAttribute('aria-valuenow') ?? '-1',
            );
      },
      { sel: rootSelector, mobile: isMobile },
    );
    expect(Math.abs(midVal - 50)).toBeLessThanOrEqual(2);

    await scrollInstantToRatio(page, 1);
    const endVal = await page.evaluate(
      ({ sel, mobile }) => {
        const el = document.querySelector<HTMLElement>(sel);
        return mobile
          ? (el?.querySelector<HTMLProgressElement>('[data-sundial-progress]')?.value ?? -1)
          : Number(
              el
                ?.querySelector<HTMLElement>('[data-sundial-scrubber]')
                ?.getAttribute('aria-valuenow') ?? '-1',
            );
      },
      { sel: rootSelector, mobile: isMobile },
    );
    expect(endVal).toBe(100);
  }
});

test('SunDialProgress RTL (/solstice/fa/) mirrors cleanly with Persian numerals and inward tooltip', async ({
  page,
  isMobile,
}) => {
  await openReadyPage(page, '/solstice/fa/');
  await scrollInstantToRatio(page, 0.5);

  const rootSelector = isMobile ? 'div[data-sundial="mobile"]' : 'aside[data-sundial="desktop"]';
  const root = page.locator(rootSelector);
  const pctText = (await root.locator('[data-sundial-pct]').textContent())?.trim() ?? '';
  expect(pctText).toMatch(/[۰-۹]{2,3}٪/);

  const geom = await page.evaluate((sel) => {
    const el = document.querySelector<HTMLElement>(sel);
    const rect = el?.getBoundingClientRect();
    return {
      left: rect?.left ?? 999,
      right: rect?.right ?? 999,
      overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  }, rootSelector);

  expect(geom.left).toBeLessThan(80);
  expect(geom.overflow).toBe(false);

  if (!isMobile) {
    const pctDir = await root
      .locator('[data-sundial-pct]')
      .evaluate((el) => window.getComputedStyle(el).direction);
    expect(pctDir).toBe('ltr');

    const scrubber = root.locator('[data-sundial-scrubber]');
    const sBox = (await scrubber.boundingBox()) as NonNullable<
      Awaited<ReturnType<typeof scrubber.boundingBox>>
    >;
    await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + sBox.height * 0.5);
    await expect(root.locator('[data-sundial-tooltip]')).toHaveAttribute('data-visible', 'true');

    const tip = await page.evaluate(() => {
      const rootRect = document
        .querySelector<HTMLElement>('aside[data-sundial="desktop"]')
        ?.getBoundingClientRect();
      const pillRect = document
        .querySelector<HTMLElement>('aside[data-sundial="desktop"] .sundial-tooltip-pill')
        ?.getBoundingClientRect();
      return {
        opensInwardRight: Boolean(rootRect && pillRect && pillRect.left >= rootRect.right),
        fitsViewport: Boolean(pillRect && pillRect.right <= window.innerWidth),
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
      };
    });
    expect(tip.opensInwardRight).toBe(true);
    expect(tip.fitsViewport).toBe(true);
    expect(tip.overflow).toBe(false);
  } else {
    const pctDir = await root
      .locator('[data-sundial-pct]')
      .evaluate((el) => window.getComputedStyle(el).direction);
    expect(pctDir).toBe('ltr');
  }
});

test('SunDialProgress honors prefers-reduced-motion with exact accuracy and instant jumps', async ({
  page,
  isMobile,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openReadyPage(page, '/solstice/');

  await expect(page.locator('#chapter-story')).toHaveAttribute('data-horizontal-mode', 'static');

  const rootSelector = isMobile ? 'div[data-sundial="mobile"]' : 'aside[data-sundial="desktop"]';
  const root = page.locator(rootSelector);

  await scrollInstantToRatio(page, 0.5);
  const midVal = await page.evaluate(
    ({ sel, mobile }) => {
      const el = document.querySelector<HTMLElement>(sel);
      return mobile
        ? (el?.querySelector<HTMLProgressElement>('[data-sundial-progress]')?.value ?? -1)
        : Number(
            el
              ?.querySelector<HTMLElement>('[data-sundial-scrubber]')
              ?.getAttribute('aria-valuenow') ?? '-1',
          );
    },
    { sel: rootSelector, mobile: isMobile },
  );
  expect(Math.abs(midVal - 50)).toBeLessThanOrEqual(1);

  if (!isMobile) {
    const scrubber = root.locator('[data-sundial-scrubber]');
    await scrubber.focus();
    await page.keyboard.press('End');
    await page.waitForTimeout(150);
    expect(Number(await scrubber.getAttribute('aria-valuenow'))).toBe(100);

    await root.locator('[data-sundial-top]').click();
    await page.waitForTimeout(150);
    expect(Number(await scrubber.getAttribute('aria-valuenow'))).toBe(0);
  } else {
    await root.locator('[data-sundial-top]').tap();
    await page.waitForTimeout(150);
    expect(await page.evaluate(() => window.scrollY)).toBeLessThanOrEqual(5);
  }
});

test('SunDialProgress adapts tone across Dawn chapters and passes WCAG 2.2 AA in Dusk mode', async ({
  page,
  isMobile,
}) => {
  await openReadyPage(page, '/solstice/');
  const rootSelector = isMobile ? 'div[data-sundial="mobile"]' : 'aside[data-sundial="desktop"]';
  const root = page.locator(rootSelector);

  // Dark hero at 0%
  await expect(root).toHaveAttribute('data-header-tone', 'dark');

  // Light section (#chapter-location)
  await scrollInstantToRatio(page, 0.15);
  await expect(root).toHaveAttribute('data-header-tone', 'light');

  // Dark section (#chapter-disciplines)
  await page.evaluate(() => {
    const el = document.getElementById('chapter-disciplines');
    if (el)
      window.scrollTo({
        top: el.getBoundingClientRect().top + window.scrollY,
        behavior: 'instant',
      });
  });
  await page.waitForTimeout(220);
  await expect(root).toHaveAttribute('data-header-tone', 'dark');

  // Back to light section (#chapter-location) and toggle Dusk -> must immediately switch dark
  await scrollInstantToRatio(page, 0.15);
  await expect(root).toHaveAttribute('data-header-tone', 'light');

  await page.locator('[data-theme-toggle]').first().click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dusk');
  await expect(root).toHaveAttribute('data-header-tone', 'dark');

  if (!isMobile) {
    const scrubber = root.locator('[data-sundial-scrubber]');
    const sBox = (await scrubber.boundingBox()) as NonNullable<
      Awaited<ReturnType<typeof scrubber.boundingBox>>
    >;
    await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + sBox.height * 0.42);
    await expect(root.locator('[data-sundial-tooltip]')).toHaveAttribute('data-visible', 'true');
  }

  // Automated WCAG 2.2 AA scan on SunDialProgress (including open tooltip on desktop) in Dusk mode
  const axeSundialDusk = await new AxeBuilder({ page })
    .include(rootSelector)
    .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
    .analyze();
  expect(axeSundialDusk.violations).toEqual([]);
});

test('SunDialProgress Variant A2 stays frameless at rest, shows glass on hover, and keeps ticks clear of orb (EN + FA)', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'Desktop Variant A2 edge-flush rail geometry');

  const parseAlpha = (color: string): number => {
    const s = color.trim();
    const slashMatch = s.match(/\/\s*([\d.]+)\s*\)$/);
    if (slashMatch) return Number.parseFloat(slashMatch[1]);
    const rgbaMatch = s.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/);
    if (rgbaMatch) return Number.parseFloat(rgbaMatch[1]);
    if (s.startsWith('rgb(') || s.startsWith('color(')) return 1;
    return Number.NaN;
  };

  // EN (LTR): frameless rest, hover glass halo, ticks strictly left of orb
  await openReadyPage(page, '/solstice/');
  await page.mouse.move(10, 10);
  await scrollInstantToRatio(page, 0.5);

  const root = page.locator('aside[data-sundial="desktop"]');
  const capsule = root.locator('.sundial-capsule');
  await expect(root).toHaveAttribute('data-visible', 'true');

  const restBg = await capsule.evaluate((el) => window.getComputedStyle(el).backgroundColor);
  expect(parseAlpha(restBg)).toBe(0);

  const enGap = await page.evaluate(() => {
    const tick = document.querySelector<HTMLElement>(
      'aside[data-sundial="desktop"] .sundial-tick[data-state="active"]',
    );
    const orb = document.querySelector<HTMLElement>(
      'aside[data-sundial="desktop"] [data-sundial-orb]',
    );
    if (!tick || !orb) return null;
    const tickRect = tick.getBoundingClientRect();
    const orbRect = orb.getBoundingClientRect();
    return { tickRight: tickRect.right, orbLeft: orbRect.left };
  });
  expect(enGap).not.toBeNull();
  expect(enGap?.tickRight ?? 9999).toBeLessThanOrEqual((enGap?.orbLeft ?? 0) + 1);

  await root.hover();
  await expect
    .poll(async () => {
      const bg = await capsule.evaluate((el) => window.getComputedStyle(el).backgroundColor);
      return parseAlpha(bg);
    })
    .toBeGreaterThan(0);

  // FA (RTL): ticks mirror strictly right of orb
  await openReadyPage(page, '/solstice/fa/');
  await page.mouse.move(10, 10);
  await scrollInstantToRatio(page, 0.5);
  await expect(root).toHaveAttribute('data-visible', 'true');

  const faGap = await page.evaluate(() => {
    const tick = document.querySelector<HTMLElement>(
      'aside[data-sundial="desktop"] .sundial-tick[data-state="active"]',
    );
    const orb = document.querySelector<HTMLElement>(
      'aside[data-sundial="desktop"] [data-sundial-orb]',
    );
    if (!tick || !orb) return null;
    const tickRect = tick.getBoundingClientRect();
    const orbRect = orb.getBoundingClientRect();
    return { tickLeft: tickRect.left, orbRight: orbRect.right };
  });
  expect(faGap).not.toBeNull();
  expect(faGap?.tickLeft ?? 0).toBeGreaterThanOrEqual((faGap?.orbRight ?? 9999) - 1);
});

// ---------------------------------------------------------------------------
// Motion, preloader & curved-arch regression suite (ERA motion parity)
// ---------------------------------------------------------------------------

const ARCH_CURTAINS = ['#chapter-location', '#chapter-materiality'] as const;

async function measureArchSeam(
  page: Page,
  selector: string,
): Promise<{
  ry: number;
  overlapPx: number;
  prevBottom: number;
  curtainTop: number;
}> {
  return page.evaluate((sel) => {
    const curtain = document.querySelector(sel) as HTMLElement | null;
    if (!curtain) {
      return { ry: 0, overlapPx: 0, prevBottom: 0, curtainTop: 0 };
    }
    const cs = getComputedStyle(curtain);
    // borderTopLeftRadius computes as "<horizontal> <vertical>"; the vertical radius is the
    // px value (horizontal is 50%). Fall back to parsing the last length if no px is present.
    const radius = cs.borderTopLeftRadius.trim();
    const pxMatch = radius.match(/([\d.]+)px/g);
    const vertical = pxMatch ? pxMatch[pxMatch.length - 1] : (radius.split(/\s+/).pop() ?? '0');
    const ry = Number.parseFloat(vertical);
    const overlapPx = Math.abs(Number.parseFloat(cs.marginTop));
    const prev = curtain.previousElementSibling as HTMLElement | null;
    const prevBottom = prev ? prev.getBoundingClientRect().bottom : Number.NEGATIVE_INFINITY;
    const curtainTop = curtain.getBoundingClientRect().top;
    return { ry, overlapPx, prevBottom, curtainTop };
  }, selector);
}

// Runs in both the desktop (1440x900) and mobile (390x844) Playwright projects.
for (const route of [
  { path: '/solstice/', label: 'EN' },
  { path: '/solstice/fa/', label: 'FA' },
]) {
  test(`arch-curtain overlap math seals the seam: ${route.label}`, async ({ page }) => {
    await openReadyPage(page, route.path);

    for (const selector of ARCH_CURTAINS) {
      await page.evaluate((sel) => {
        document.querySelector(sel)?.scrollIntoView({ block: 'center', behavior: 'instant' });
      }, selector);
      await page.waitForTimeout(250);

      const seam = await measureArchSeam(page, selector);
      expect(seam.ry, `${route.path} ${selector}: vertical radius resolves`).toBeGreaterThan(0);
      // Overlap must cover at least the full vertical corner radius (no pale wedges).
      expect(seam.overlapPx).toBeGreaterThanOrEqual(seam.ry);
      // The preceding section's bottom must reach past the arch crown.
      expect(seam.prevBottom).toBeGreaterThanOrEqual(seam.curtainTop + seam.ry - 1);
    }
  });
}

test('preloader blooms, completes within 4500ms, and unlocks scroll on first visit', async ({
  page,
}) => {
  // Fresh context (no sessionStorage) => full intro bloom.
  const response = await page.goto('/solstice/', { waitUntil: 'domcontentloaded' });
  expect(response?.status()).toBe(200);

  await page.waitForFunction(() => !document.getElementById('solstice-preloader'), undefined, {
    timeout: 4500,
  });

  const state = await page.evaluate(() => ({
    preloading: document.documentElement.dataset.preloading ?? null,
    bodyOverflow: getComputedStyle(document.body).overflow,
    seen: (() => {
      try {
        return sessionStorage.getItem('solstice_preloader_v3');
      } catch {
        return null;
      }
    })(),
  }));
  expect(state.preloading).toBeNull();
  expect(state.bodyOverflow).not.toBe('hidden');
  expect(state.seen).toBe('1');

  // Scroll must be unlocked after the veil lifts.
  await page.evaluate(() => window.scrollTo({ top: 240, behavior: 'instant' }));
  await page.waitForTimeout(350);
  const scrollY = await page.evaluate(() => window.scrollY);
  expect(scrollY).toBeGreaterThan(0);
});

test('preloader portal widens monotonically without bottom corner crescents', async ({ page }) => {
  await page.addInitScript(() => {
    const samples: Array<{
      xL: number;
      xR: number;
      bottomY: number;
      springY: number;
      r: number;
    }> = [];
    (window as unknown as Record<string, unknown>).__portalSamples = samples;

    const parseArch = (d: string | null) => {
      if (!d) return null;
      const m = d.match(
        /^M(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)V(-?\d+(?:\.\d+)?)a(\d+(?:\.\d+)?)\s+\d+(?:\.\d+)?\s+0\s+0\s+1\s+(\d+(?:\.\d+)?)/,
      );
      if (!m) return null;
      const xL = Number(m[1]);
      const bottomY = Number(m[2]);
      const springY = Number(m[3]);
      const r = Number(m[4]);
      const w = Number(m[5]);
      return { xL, xR: xL + w, bottomY, springY, r };
    };

    const tick = () => {
      const cutout = document.querySelector('[data-portal-cutout]');
      if (cutout) {
        const parsed = parseArch(cutout.getAttribute('d'));
        if (parsed) samples.push(parsed);
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  });

  await page.goto('/solstice/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !document.getElementById('solstice-preloader'), undefined, {
    timeout: 4500,
  });

  const samples = await page.evaluate(
    () =>
      (
        window as unknown as Record<
          string,
          Array<{
            xL: number;
            xR: number;
            bottomY: number;
            springY: number;
            r: number;
          }>
        >
      ).__portalSamples ?? [],
  );

  expect(samples.length).toBeGreaterThan(5);
  for (let i = 1; i < samples.length; i++) {
    expect(samples[i].xL).toBeLessThanOrEqual(samples[i - 1].xL + 0.01);
    expect(samples[i].xR).toBeGreaterThanOrEqual(samples[i - 1].xR - 0.01);
    expect(samples[i].bottomY).toBeGreaterThan(680);
  }
  const last = samples[samples.length - 1];
  expect(last.xL).toBeLessThanOrEqual(0);
  expect(last.xR).toBeGreaterThanOrEqual(1200);
});

test('preloader skip clears heroMedia inline transform and transformOrigin', async ({ page }) => {
  await page.goto('/solstice/', { waitUntil: 'domcontentloaded' });
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.getElementById('solstice-preloader'), undefined, {
    timeout: 3000,
  });

  const heroMediaStyle = await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('[data-hero-media]');
    if (!el) return null;
    return {
      transformOrigin: el.style.transformOrigin,
      scale: el.style.scale,
      transform: el.style.transform,
    };
  });
  expect(heroMediaStyle).not.toBeNull();
  expect(heroMediaStyle?.transformOrigin).toBe('');
});

test('disciplines sticks behind rising materiality arch with full-bleed media scale', async ({
  page,
}, testInfo) => {
  await openReadyPage(page, '/solstice/');

  const metrics = await page.evaluate(() => {
    const curtain = document.querySelector<HTMLElement>('#chapter-materiality');
    if (!curtain) return null;
    const curtainTopDoc = curtain.getBoundingClientRect().top + window.scrollY;
    // Scroll so materiality arch crown sits mid-viewport over #chapter-disciplines
    window.scrollTo({
      top: Math.round(curtainTopDoc - window.innerHeight * 0.45),
      behavior: 'instant',
    });
    return true;
  });
  expect(metrics).toBe(true);
  await page.waitForTimeout(300);

  const check = await page.evaluate(() => {
    const prev = document.querySelector<HTMLElement>('#chapter-disciplines');
    const prevMedia = document.querySelector<HTMLElement>('[data-arch-prev-media]');
    const curtain = document.querySelector<HTMLElement>('#chapter-materiality');
    if (!prev || !prevMedia || !curtain) return null;

    const tf = getComputedStyle(prevMedia).transform;
    let scaleX = 1;
    if (tf && tf !== 'none') {
      const m = new DOMMatrixReadOnly(tf);
      scaleX = Math.hypot(m.a, m.b);
    }

    return {
      prevTop: Math.round(prev.getBoundingClientRect().top),
      prevBottom: Math.round(prev.getBoundingClientRect().bottom),
      curtainTop: Math.round(curtain.getBoundingClientRect().top),
      position: getComputedStyle(prev).position,
      scaleX,
    };
  });

  expect(check).not.toBeNull();
  if (testInfo.project.name === 'desktop-chromium') {
    expect(check?.position).toBe('sticky');
    expect(Math.abs(check?.prevTop ?? 999)).toBeLessThanOrEqual(2);
  }
  expect(check?.prevBottom ?? 0).toBeGreaterThan(check?.curtainTop ?? 0);
  expect(check?.scaleX ?? 0).toBeGreaterThanOrEqual(0.999);
});

test('preloader is never visible under prefers-reduced-motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/solstice/', { waitUntil: 'load' });

  for (const delay of [250, 900]) {
    await page.waitForTimeout(delay);
    const display = await page.evaluate(() => {
      const pre = document.getElementById('solstice-preloader');
      if (!pre) return 'removed';
      return getComputedStyle(pre).display;
    });
    expect(display === 'none' || display === 'removed').toBe(true);
  }
});

test('FA home never splits characters — cursive shaping stays intact', async ({ page }) => {
  await openReadyPage(page, '/solstice/fa/');
  await scrollThroughPage(page);

  const splitCharCount = await page.evaluate(() => document.querySelectorAll('.split-char').length);
  expect(splitCharCount).toBe(0);
});

for (const routePath of ['/solstice/', '/solstice/fa/']) {
  test(`no stuck-invisible [data-text]/[data-reveal] text (incl. split children) after full scroll: ${routePath}`, async ({
    page,
  }) => {
    await openReadyPage(page, routePath);
    await scrollThroughPage(page);
    // Allow longest staggered SplitText reveals + horizontal spread triggers to finish
    await page.waitForTimeout(1200);

    const stuck = await page.evaluate(() => {
      const offenders: Array<{
        text: string;
        node: string;
        opacity: number;
        translateY: number;
      }> = [];

      const checkNode = (node: Element, rootText: string) => {
        const cs = getComputedStyle(node);
        const opacity = Number(cs.opacity);
        let translateY = 0;
        if (node.classList.contains('split-line') && cs.transform && cs.transform !== 'none') {
          try {
            translateY = new DOMMatrixReadOnly(cs.transform).m42;
          } catch {
            translateY = 0;
          }
        }
        if (opacity < 0.99 || Math.abs(translateY) > 1.5) {
          offenders.push({
            text: rootText,
            node: node.className
              ? `.${String(node.className).trim().split(/\s+/).join('.')}`
              : node.tagName.toLowerCase(),
            opacity,
            translateY,
          });
        }
      };

      document.querySelectorAll('[data-text], [data-reveal]').forEach((el) => {
        const rootText = (el.textContent ?? '').trim().slice(0, 30);
        checkNode(el, rootText);
        el.querySelectorAll('.split-char, .split-word, .split-line').forEach((child) => {
          checkNode(child, rootText);
        });
      });

      return offenders;
    });
    expect(stuck).toEqual([]);
  });
}

test('SplitText lines are pre-hidden before scroll and quote line-height is not clobbered', async ({
  page,
}) => {
  await openReadyPage(page, '/solstice/');

  const before = await page.evaluate(() => {
    const quote = document.querySelector<HTMLElement>(
      '#chapter-location blockquote p[data-text="p"]',
    );
    if (!quote) return null;
    const cs = getComputedStyle(quote);
    const lines = Array.from(quote.querySelectorAll('.split-line')).map((line) => {
      const tf = getComputedStyle(line).transform;
      if (!tf || tf === 'none') return 0;
      return new DOMMatrixReadOnly(tf).m42;
    });
    return {
      ready: quote.dataset.textReady ?? null,
      fontSize: Number.parseFloat(cs.fontSize),
      lineHeight: Number.parseFloat(cs.lineHeight),
      lines,
    };
  });

  expect(before).not.toBeNull();
  expect(before?.ready).toBe('true');
  // Tailwind leading-[1.3] must not be clobbered to .font-display's 1.04
  expect((before?.lineHeight ?? 0) / (before?.fontSize ?? 1)).toBeGreaterThan(1.2);
  expect(before?.lines.length).toBeGreaterThan(0);
  // Every line must already be tucked beneath its mask before scrolling into view
  for (const ty of before?.lines ?? []) {
    expect(ty).toBeGreaterThan(10);
  }
});

test('Horizontal story spreads 2-4 wire data-text reveals pre-hidden before scrolling', async ({
  page,
}) => {
  await openReadyPage(page, '/solstice/');
  await page.waitForFunction(
    () =>
      document.querySelector('[data-horizontal-chapter]')?.getAttribute('data-horizontal-mode') ===
      'pinned',
    undefined,
    { timeout: 5000 },
  );

  const items = await page.evaluate(() => {
    return Array.from(
      document.querySelectorAll<HTMLElement>('[data-text-trigger="horizontal"]'),
    ).map((el) => ({
      text: (el.textContent ?? '').trim().slice(0, 24),
      ready: el.dataset.textReady ?? null,
      char0Op: el.querySelector('.split-char')
        ? Number(getComputedStyle(el.querySelector('.split-char') as Element).opacity)
        : null,
      line0Y: el.querySelector('.split-line')
        ? new DOMMatrixReadOnly(
            getComputedStyle(el.querySelector('.split-line') as Element).transform,
          ).m42
        : null,
    }));
  });

  // Spread 2 (eyebrow, heading, body), Spread 3 (accent, heading), Spread 4 (3 lines)
  expect(items.length).toBeGreaterThanOrEqual(8);
  for (const item of items) {
    expect(item.ready, item.text).toBe('true');
    if (item.char0Op !== null) expect(item.char0Op, item.text).toBe(0);
    if (item.line0Y !== null) expect(item.line0Y, item.text).toBeGreaterThan(10);
  }
});

test('chapters below #chapter-story do not trigger prematurely before entering the viewport', async ({
  page,
}) => {
  await openReadyPage(page, '/solstice/');
  await page.waitForFunction(
    () =>
      document.querySelector('[data-horizontal-chapter]')?.getAttribute('data-horizontal-mode') ===
      'pinned',
    undefined,
    { timeout: 5000 },
  );
  await page.waitForTimeout(450);

  // Scroll to 35% of the page (still inside/just exiting #chapter-story, well above lower chapters)
  await scrollInstantToRatio(page, 0.35);
  await page.waitForTimeout(250);

  const early = await page.evaluate(() => {
    const selectors = [
      '#chapter-typologies h2',
      '#chapter-materiality [data-text="a"]',
      '#chapter-architecture h2',
      '#chapter-facts h2',
      '#chapter-rooftop h2',
    ];
    return selectors
      .map((sel) => {
        const el = document.querySelector<HTMLElement>(sel);
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        const ch = el.querySelector('.split-char') ?? el.querySelector('.split-word');
        const op = ch ? Number(getComputedStyle(ch).opacity) : Number(getComputedStyle(el).opacity);
        return { sel, top: Math.round(rect.top), vh: window.innerHeight, op };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null && item.top > item.vh);
  });

  expect(early.length).toBeGreaterThanOrEqual(4);
  for (const item of early) {
    expect(item.op, `${item.sel} fired early at top=${item.top}px (vh=${item.vh})`).toBe(0);
  }
});

for (const routePath of ['/solstice/', '/solstice/fa/'] as const) {
  test(`dual theme toggles (header eclipse + hero botanical) sync & pass WCAG: ${routePath}`, async ({
    page,
  }) => {
    await openReadyPage(page, routePath);

    const heroToggle = page.locator('[data-hero-botanical-toggle]');
    const headerToggle = page.locator('[data-site-header] [data-theme-toggle]').first();

    await expect(heroToggle).toBeVisible();
    await expect(heroToggle).toHaveAttribute('aria-pressed', 'false');

    const box = await heroToggle.boundingBox();
    expect(box).not.toBeNull();
    expect(box?.height).toBeGreaterThanOrEqual(44);

    // Click bottom-left botanical toggle -> Dusk
    await heroToggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dusk');
    await expect(heroToggle).toHaveAttribute('aria-pressed', 'true');
    await expect(headerToggle).toHaveAttribute('aria-pressed', 'true');

    // Click top-right Lunar Eclipse header icon -> Dawn
    await headerToggle.click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dawn');
    await expect(heroToggle).toHaveAttribute('aria-pressed', 'false');
    await expect(headerToggle).toHaveAttribute('aria-pressed', 'false');

    const results = await new AxeBuilder({ page })
      .include('[data-hero-botanical-toggle]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  });
}

test.describe('Header LocaleSubDial (Study II — Diagonal Sub-Dial Monogram)', () => {
  test('matches 40x40px geometric parity with theme toggle on EN and FA', async ({ page }) => {
    for (const route of ['/solstice/', '/solstice/fa/']) {
      await openReadyPage(page, route);

      const themeBtn = page.locator('header .theme-toggle').first();
      const localeDial = page.locator('header [data-locale-dial]').first();

      await expect(localeDial).toBeVisible();

      const themeBox = await themeBtn.boundingBox();
      const dialBox = await localeDial.boundingBox();

      expect(themeBox).not.toBeNull();
      expect(dialBox).not.toBeNull();

      // Strict 40x40px circle parity (±1px tolerance for subpixel DPR rounding)
      expect(Math.abs((dialBox?.width ?? 0) - 40)).toBeLessThanOrEqual(1);
      expect(Math.abs((dialBox?.height ?? 0) - 40)).toBeLessThanOrEqual(1);
      expect(Math.abs((dialBox?.width ?? 0) - (themeBox?.width ?? 0))).toBeLessThanOrEqual(1);
      expect(Math.abs((dialBox?.height ?? 0) - (themeBox?.height ?? 0))).toBeLessThanOrEqual(1);

      // Chameleon glass surface parity (must not be transparent)
      const themeGlass = await themeBtn.evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          backgroundColor: cs.backgroundColor,
          borderColor: cs.borderTopColor,
          backdropFilter: cs.backdropFilter,
        };
      });
      const dialGlass = await localeDial.evaluate((el) => {
        const cs = getComputedStyle(el);
        return {
          backgroundColor: cs.backgroundColor,
          borderColor: cs.borderTopColor,
          backdropFilter: cs.backdropFilter,
        };
      });
      expect(dialGlass.backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
      expect(dialGlass).toEqual(themeGlass);

      // Verify target script emphasis and active script recession
      const isFaRoute = route.startsWith('/solstice/fa');
      const expectedTarget = isFaRoute ? 'en' : 'fa';
      const expectedCurrent = isFaRoute ? 'fa' : 'en';

      await expect(localeDial.locator(`[data-script="${expectedTarget}"]`)).toHaveAttribute(
        'data-emphasized',
        'true',
      );
      await expect(localeDial.locator(`[data-script="${expectedCurrent}"]`)).toHaveAttribute(
        'data-emphasized',
        'false',
      );

      const targetOpacity = await localeDial
        .locator(`[data-script="${expectedTarget}"]`)
        .evaluate((el) => Number.parseFloat(getComputedStyle(el).opacity));
      const currentOpacity = await localeDial
        .locator(`[data-script="${expectedCurrent}"]`)
        .evaluate((el) => Number.parseFloat(getComputedStyle(el).opacity));
      expect(targetOpacity).toBe(1);
      expect(currentOpacity).toBeLessThan(0.5);

      // Dial stays LTR on both LTR and RTL routes
      await expect(localeDial).toHaveAttribute('dir', 'ltr');
      const svgDirection = await localeDial
        .locator('svg')
        .evaluate((el) => getComputedStyle(el).direction);
      expect(svgDirection).toBe('ltr');
    }
  });

  test('navigates cleanly between EN and FA routes', async ({ page }) => {
    await openReadyPage(page, '/solstice/');
    const dial = page.locator('header [data-locale-dial]').first();
    await expect(dial).toHaveAttribute('hreflang', 'fa');

    await dial.click();
    await expect(page).toHaveURL(/\/solstice\/fa\/?$/);

    const faDial = page.locator('header [data-locale-dial]').first();
    await expect(faDial).toHaveAttribute('hreflang', 'en');
  });

  test('replaces legacy switcher in mobile menu drawer with matching circular parity', async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'Mobile drawer menu trigger is shown below md breakpoint');
    await openReadyPage(page, '/solstice/');

    await page.locator('#menu-open-btn').click();
    const drawer = page.locator('#nav-drawer');
    await expect(drawer).toBeVisible();

    const drawerThemeBtn = drawer.locator('.theme-toggle').first();
    const drawerDial = drawer.locator('[data-locale-dial]').first();
    await expect(drawerDial).toBeVisible();
    await expect(drawerDial).toHaveAttribute('hreflang', 'fa');

    const themeBox = await drawerThemeBtn.boundingBox();
    const dialBox = await drawerDial.boundingBox();
    expect(themeBox).not.toBeNull();
    expect(dialBox).not.toBeNull();
    expect(Math.abs((dialBox?.width ?? 0) - (themeBox?.width ?? 0))).toBeLessThanOrEqual(1);
    expect(Math.abs((dialBox?.height ?? 0) - (themeBox?.height ?? 0))).toBeLessThanOrEqual(1);
  });
});

for (const routePath of ['/solstice/', '/solstice/fa/'] as const) {
  test(`Obsidian Iwan hero CTA scrub, RTL shaping, focus & WCAG: ${routePath}`, async ({
    page,
  }) => {
    const isFa = routePath.includes('/fa/');
    await openReadyPage(page, routePath);

    // 1. scroll = 0: pill removed, CTA inactive and non-focusable
    await expect(page.locator('[data-hero-title-group] a')).toHaveCount(0);
    const poolWrap = page.locator('[data-hero-pool-cta]');
    const iwanLink = page.locator('[data-iwan-cta]');
    await expect(poolWrap).toHaveAttribute('data-pool-active', 'false');
    await expect(iwanLink).toHaveAttribute('tabindex', '-1');
    const restPointerEvents = await iwanLink.evaluate((el) => getComputedStyle(el).pointerEvents);
    expect(restPointerEvents).toBe('none');

    // 2. scroll = 46% of hero travel (200svh hero => 100svh travel)
    await page.evaluate(() => {
      const hero = document.querySelector<HTMLElement>('[data-hero-chapter]');
      const travel = hero ? hero.offsetHeight - window.innerHeight : window.innerHeight;
      window.scrollTo({ top: Math.round(travel * 0.46), behavior: 'instant' });
    });
    await page.waitForTimeout(350);

    await expect(poolWrap).toHaveAttribute('data-pool-active', 'true');
    await expect(iwanLink).toHaveAttribute('tabindex', '0');

    const titleOpacity = await page
      .locator('[data-hero-title-group]')
      .evaluate((el) => Number(getComputedStyle(el).opacity));
    expect(titleOpacity).toBe(0);

    const expectedHref = isFa ? '/solstice/fa/projects/' : '/solstice/projects/';
    await expect(iwanLink).toHaveAttribute('href', expectedHref);

    // 3. FA RTL shaping: zero letter-spacing on Persian label (computes to "0px" or "normal")
    if (isFa) {
      const letterSpacing = await page
        .locator('[data-iwan-cta] .iwan-sans')
        .evaluate((el) => getComputedStyle(el).letterSpacing);
      expect(['0px', 'normal']).toContain(letterSpacing);
    }

    // 4. WCAG 2.2 AA in both dawn and dusk themes
    const dawnAxe = await new AxeBuilder({ page })
      .include('[data-iwan-cta]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(dawnAxe.violations).toEqual([]);

    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'dusk';
    });
    await page.waitForTimeout(100);
    const duskAxe = await new AxeBuilder({ page })
      .include('[data-iwan-cta]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
      .analyze();
    expect(duskAxe.violations).toEqual([]);
  });
}

test('Obsidian Iwan hero CTA respects prefers-reduced-motion', async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  const page = await context.newPage();
  try {
    await openReadyPage(page, '/solstice/');
    const poolWrap = page.locator('[data-hero-pool-cta]');
    const iwanLink = page.locator('[data-iwan-cta]');
    const leftLine = page.locator('[data-iwan-line="left"]');

    await expect(poolWrap).toHaveAttribute('data-pool-active', 'true');
    await expect(iwanLink).toHaveAttribute('tabindex', '0');
    await expect(iwanLink).toBeVisible();
    const lineDisplay = await leftLine.evaluate((el) => getComputedStyle(el).display);
    expect(lineDisplay).toBe('none');
  } finally {
    await context.close();
  }
});

test.describe('Contact page interactive MapLibre map', () => {
  test('does not load MapLibre or PMTiles bundles on home route', async ({ page }) => {
    const mapRequests: string[] = [];
    page.on('request', (req) => {
      const url = req.url().toLowerCase();
      if (url.includes('maplibre') || url.includes('pmtiles')) {
        mapRequests.push(req.url());
      }
    });

    await openReadyPage(page, '/solstice/');
    expect(mapRequests).toEqual([]);
  });

  for (const localeCase of [
    {
      path: '/solstice/contact/',
      dir: 'ltr',
      compass: 'N',
      hasNeshan: false,
      copiedLabel: 'Copied',
    },
    {
      path: '/solstice/fa/contact/',
      dir: 'rtl',
      compass: 'ش',
      hasNeshan: true,
      copiedLabel: 'کپی شد',
    },
  ] as const) {
    test(`renders Study I canvas, Atelier card, smart directions & WCAG 2.2 AA: ${localeCase.path}`, async ({
      page,
      isMobile,
    }) => {
      const pageErrors: string[] = [];
      page.on('pageerror', (err) => pageErrors.push(err.message));

      // Keep external tile traffic deterministic in headless/offline CI
      await page.route('https://tiles.openfreemap.org/**', (route) => route.abort());

      await openReadyPage(page, localeCase.path);

      const section = page.locator('[data-map-section]');
      const mapCard = section.locator('[data-studio-map]');
      const stage = mapCard.locator('.studio-map-stage');
      const atelierCard = mapCard.locator('[data-atelier-card]');
      await section.scrollIntoViewIfNeeded();

      await expect(page.locator('html')).toHaveAttribute('dir', localeCase.dir);
      await expect(mapCard).toBeVisible();
      await expect(atelierCard).toBeVisible();

      // Study I: landmarks card, landmark pins, and bottom "Open in..." bar are removed
      await expect(section.locator('[data-landmark-btn]')).toHaveCount(0);
      await expect(section.locator('.solstice-landmark-pin')).toHaveCount(0);
      await expect(section).not.toContainText('Nearby Landmarks');
      await expect(section).not.toContainText('نشانه‌های پیرامون');
      await expect(section).not.toContainText('Open in');
      await expect(section).not.toContainText('باز کردن در');

      // Full-width ~470px architectural canvas on desktop
      if (!isMobile) {
        const stageBox = await stage.boundingBox();
        expect(stageBox).not.toBeNull();
        expect(stageBox?.height ?? 0).toBeGreaterThanOrEqual(450);
        expect(stageBox?.height ?? 0).toBeLessThanOrEqual(490);
      }

      // Compass glyph matches locale (N / ش) and controls are present
      await expect(mapCard.locator('[data-map-compass]')).toContainText(localeCase.compass);
      await expect(mapCard.locator('[data-map-zoom-in]')).toBeVisible();
      await expect(mapCard.locator('[data-map-zoom-out]')).toBeVisible();
      await expect(mapCard.locator('[data-map-recenter]')).toBeVisible();

      // Attribution pill stays off the map canvas and #terms; short caption sits under the frame
      await expect(mapCard.locator('a[href*="openstreetmap.org/copyright"]')).toHaveCount(0);
      await expect(section.locator('#terms a[href*="openstreetmap.org/copyright"]')).toHaveCount(0);
      await expect(
        section.locator('[data-map-caption] a[href*="openstreetmap.org/copyright"]'),
      ).toHaveCount(1);

      // Single OS-smart Get Directions link: geo: on Android (mobile-chromium), Google Maps on desktop
      const directionsLink = atelierCard.locator('[data-directions-link]');
      await expect(directionsLink).toBeVisible();
      if (isMobile) {
        await expect(directionsLink).toHaveAttribute('href', /^geo:35\.792000,51\.425000/);
        await expect(directionsLink).not.toHaveAttribute('target', '_blank');
      } else {
        await expect(directionsLink).toHaveAttribute('href', /google\.com\/maps/);
        await expect(directionsLink).toHaveAttribute('target', '_blank');
      }

      // Quiet secondary نشان link appears on fa only
      await expect(atelierCard.locator('a[href*="neshan.org"]')).toHaveCount(
        localeCase.hasNeshan ? 1 : 0,
      );

      // Copy Coords button updates state and label on click
      const copyBtn = atelierCard.locator('[data-copy-coords]');
      await expect(copyBtn).toBeVisible();
      await copyBtn.click();
      await expect(copyBtn).toHaveAttribute('data-copied', 'true');
      await expect(copyBtn).toContainText(localeCase.copiedLabel);

      // Clean degradation to fallback overlay when TileJSON cannot load
      await expect
        .poll(() => mapCard.getAttribute('data-map-state'), { timeout: 6000 })
        .toBe('fallback');
      await expect(mapCard.locator('[data-map-fallback]')).toBeVisible();

      // Zero horizontal overflow
      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(hasOverflow).toBe(false);

      // Automated WCAG 2.2 AA scan in Dawn and Dusk
      const dawnAxe = await new AxeBuilder({ page })
        .include('[data-map-section]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
        .analyze();
      expect(dawnAxe.violations).toEqual([]);

      await page.evaluate(() => {
        document.documentElement.dataset.theme = 'dusk';
      });
      await page.waitForTimeout(150);

      const duskAxe = await new AxeBuilder({ page })
        .include('[data-map-section]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag22aa'])
        .analyze();
      expect(duskAxe.violations).toEqual([]);

      expect(pageErrors).toEqual([]);
    });
  }

  test('smart Get Directions uses Apple Maps on iOS user agents', async ({ browser }) => {
    const context = await browser.newContext({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
      viewport: { width: 390, height: 844 },
    });
    const page = await context.newPage();
    try {
      await page.route('https://tiles.openfreemap.org/**', (route) => route.abort());
      await openReadyPage(page, '/solstice/contact/');
      const directionsLink = page.locator('[data-directions-link]');
      await expect(directionsLink).toHaveAttribute('href', /maps\.apple\.com/);
    } finally {
      await context.close();
    }
  });

  test('allows pinch zoom (ctrl+wheel & touchZoomRotate) while keeping normal wheel page scroll', async ({
    page,
  }) => {
    await page.route('https://tiles.openfreemap.org/planet', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tilejson: '3.0.0',
          name: 'mock',
          minzoom: 0,
          maxzoom: 14,
          tiles: [],
        }),
      }),
    );

    await openReadyPage(page, '/solstice/contact/');
    const section = page.locator('[data-map-section]');
    const mapCard = section.locator('[data-studio-map]');
    await section.scrollIntoViewIfNeeded();

    await expect
      .poll(() => mapCard.getAttribute('data-map-state'), { timeout: 6000 })
      .toBe('ready');

    const canvasContainer = mapCard.locator('.maplibregl-canvas-container');
    await expect(canvasContainer).toHaveClass(/maplibregl-touch-zoom-rotate/);
    const touchAction = await canvasContainer.evaluate((el) => getComputedStyle(el).touchAction);
    expect(touchAction).toBe('none');

    // Verify wheel handling right at [data-map-canvas] (before Lenis's window listener):
    // - plain wheel must NOT be defaultPrevented by MapLibre (bubbles to Lenis / native page scroll),
    // - ctrl+wheel pinch MUST be defaultPrevented by MapLibre (zooms the map instead of the page).
    const wheelResult = await page.evaluate(() => {
      const host = document.querySelector<HTMLElement>('[data-map-canvas]');
      const target = document.querySelector<HTMLElement>('[data-studio-map] .maplibregl-canvas');
      if (!host || !target) return null;
      const rect = target.getBoundingClientRect();
      const clientX = rect.left + rect.width / 2;
      const clientY = rect.top + rect.height / 2;

      const observed: boolean[] = [];
      const observer = (e: WheelEvent) => {
        observed.push(e.defaultPrevented);
      };
      host.addEventListener('wheel', observer, { once: false });

      const plainWheel = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: 120,
        clientX,
        clientY,
        ctrlKey: false,
      });
      target.dispatchEvent(plainWheel);

      const pinchStart = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: -10,
        clientX,
        clientY,
        ctrlKey: true,
      });
      target.dispatchEvent(pinchStart);

      const pinchMove = new WheelEvent('wheel', {
        bubbles: true,
        cancelable: true,
        deltaY: -2,
        clientX,
        clientY,
        ctrlKey: true,
      });
      target.dispatchEvent(pinchMove);

      host.removeEventListener('wheel', observer);

      return {
        plainPreventedByMap: observed[0],
        pinchStartPrevented: pinchStart.defaultPrevented,
        pinchMovePrevented: pinchMove.defaultPrevented,
      };
    });

    expect(wheelResult).toEqual({
      plainPreventedByMap: false,
      pinchStartPrevented: true,
      pinchMovePrevented: true,
    });
  });
});
