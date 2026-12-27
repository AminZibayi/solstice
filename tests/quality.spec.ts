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
      { timeout: 3000 },
    )
    .catch(() => {});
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

test('SunDialProgress stays visible inside #chapter-story and #chapter-facts', async ({
  page,
  isMobile,
}) => {
  await page.goto('/solstice/', { waitUntil: 'load' });
  await dismissPreloader(page);

  const sundial = isMobile
    ? page.locator('button[data-sundial], div[data-sundial]').first()
    : page.locator('aside[data-sundial]').first();

  await page.locator('#chapter-story').scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  const storyOpacity = await sundial.evaluate((el) => window.getComputedStyle(el).opacity);
  expect(storyOpacity).toBe('1');

  await page.locator('#chapter-facts').scrollIntoViewIfNeeded();
  await page.waitForTimeout(350);
  const factsOpacity = await sundial.evaluate((el) => window.getComputedStyle(el).opacity);
  expect(factsOpacity).toBe('1');
});
