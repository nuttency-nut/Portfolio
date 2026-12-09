import assert from 'node:assert/strict';
import { chromium, browserExecutable, capture } from '../helpers/browser.mjs';

const origin = new URL(process.env.PORTFOLIO_URL || 'http://127.0.0.1:4173/').origin;
const routes = ['/', '/Project/', '/Project/project-01/', '/Project/project-02/', '/Project/project-03/', '/Project/project-04/', '/about/', '/hobby/'];
const browser = await chromium.launch({ executablePath: browserExecutable, headless: true });
async function checkHomeMedia(page, width) {
  await page.waitForFunction(() => [...document.querySelectorAll('img[src]')].every(image => image.parentElement.dataset.mediaState === 'ready'));
  assert.equal(await page.locator('.scroll-story-photo-toggle > .media-frame').count(), 20, 'All album frames keep their original order');
  assert.equal(await page.locator('.scroll-story-company-logo').first().evaluate(el => Math.round(el.getBoundingClientRect().width)), width < 768 ? 32 : 40);
  const image = page.locator('.contact-photo img');
  const frame = image.locator('..');
  const original = await image.getAttribute('src');
  await image.scrollIntoViewIfNeeded();
  const before = await frame.boundingBox();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/contact.jpg?loading-check', async route => { await gate; await route.continue(); });
  try {
    await image.evaluate((node, src) => { node.src = src + '?loading-check'; }, original);
    await frame.locator('> .media-skeleton').waitFor({ state: 'visible' });
    assert.equal(await frame.getAttribute('aria-busy'), 'true');
    const after = await frame.boundingBox();
    assert.equal(after.width, before.width); assert.equal(after.height, before.height, 'Loading preserves the photo dimensions');
    await page.waitForFunction(() => document.querySelector('.contact-photo .media-frame').classList.contains('is-media-visible'));
    const animation = await frame.locator('> .media-skeleton').evaluate(el => getComputedStyle(el, '::after').animationName);
    assert.equal(animation, width === 390 ? 'none' : 'media-shimmer', 'Shimmer respects reduced motion');
    await capture(page.locator('.contact-photo'), { path: `home-media-loading-${width}.png` });
  } finally { release(); }
  await page.waitForFunction(() => document.querySelector('.contact-photo .media-frame').dataset.mediaState === 'ready');
  await page.route('**/contact.jpg?failure-check', route => route.abort());
  await image.evaluate((node, src) => { node.src = src + '?failure-check'; }, original);
  await frame.locator('> .media-error').waitFor({ state: 'visible' });
  assert.equal(await frame.getAttribute('aria-busy'), 'false');
  assert.ok(await frame.locator('> .media-skeleton').isHidden(), 'An image failure stops the skeleton');
  await image.evaluate((node, src) => { node.src = src; }, original);
  await page.waitForFunction(() => document.querySelector('.contact-photo .media-frame').dataset.mediaState === 'ready');
  const video = page.locator('.scroll-story-photo video').first();
  assert.equal(await video.getAttribute('preload'), 'none');
  assert.equal(await video.locator('..').getAttribute('data-media-state'), 'ready', 'A decoded poster reveals the video without requiring playback');
  const album = page.locator('.scroll-story-photo').first();
  await album.scrollIntoViewIfNeeded();
  if (width >= 768) await album.locator('button').hover();
  else await album.locator('button').click();
  assert.ok((await album.getAttribute('class')).includes('is-open'), 'Album hover/touch still opens after adding media frames');
  const timelinePhoto = page.locator('.work-timeline-photo').first();
  await timelinePhoto.evaluate(node => node.scrollIntoView({ block: 'center', behavior: 'instant' }));
  await timelinePhoto.click();
  await page.locator('.work-timeline-photo-preview:not([hidden]) .media-frame[data-media-state=ready]').waitFor();
  await page.keyboard.press('Escape');
}
try {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = [], missing = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      if (response.url().startsWith(origin) && response.status() >= 400) missing.push(response.url());
    });
    for (const route of routes) {
      await page.goto(origin + route, { waitUntil: 'load' });
      await page.evaluate(() => document.fonts.ready);
      const failed = await page.evaluate(async () => {
        const images = [...document.images].filter(image => image.getAttribute('src')?.trim() && new URL(image.src, location.href).origin === location.origin);
        for (const image of images) image.loading = 'eager';
        return (await Promise.all(images.map(image => image.decode().then(() => null, () => image.src)))).filter(Boolean);
      });
      assert.deepEqual(failed, [], `${route}: every local image decodes`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, `${route}: no horizontal overflow`);
      if (route === '/') {
        await page.waitForSelector('.hero-title.is-ready');
        await page.waitForSelector('#lanyard canvas', { state: 'attached' });
        assert.equal(await page.locator('.work-timeline-item').count(), 5);
        await page.emulateMedia({ reducedMotion: width === 390 ? 'reduce' : 'no-preference' });
        await checkHomeMedia(page, width);
      } else if (route === '/about/') {
        await page.waitForSelector('.about-radar.is-ready');
        assert.equal(await page.locator('.about-tools-window.is-ready').count(), 2);
        const popupPromise = page.waitForEvent('popup');
        await page.locator('.about-hobby-link').click();
        const hobby = await popupPromise;
        await hobby.waitForLoadState('domcontentloaded');
        assert.equal(new URL(hobby.url()).pathname, '/hobby/');
        assert.equal(await hobby.locator('.topbar-wrap, .site-footer').count(), 0);
        await hobby.close();
      } else if (route === '/hobby/') {
        assert.equal(await page.locator('.topbar-wrap, .site-footer').count(), 0);
        assert.equal(await page.locator('#deck .track').count(), 5);
        for (let index = 0; index < 5; index++) {
          const button = page.locator('#deck .track').nth(index);
          await button.focus();
          await page.keyboard.press('Enter');
          await page.waitForFunction(() => {
            const audio = document.querySelector('#hobby-audio');
            return !audio.paused && audio.duration > 100 && !audio.error;
          });
          assert.ok(await page.locator('#hobby-audio').evaluate(audio => audio.src.includes('/assets/audio/hobby/')));
          await button.focus();
          await page.keyboard.press('Enter');
          assert.equal(await page.locator('#hobby-audio').evaluate(audio => audio.paused), true);
        }
      }
      assert.deepEqual(missing, [], `${route}: no local 404s`);
      assert.deepEqual(errors, [], `${route}: no JavaScript errors`);
      await capture(page, { path: `${route.replaceAll('/', '-') || 'home'}-${width}.png` });
      console.log(`PASS ${width}px ${route}: assets, fonts, layout and page initialization`);
    }
    await page.close();
  }
  console.log('PASS: all eight routes on desktop/mobile, all local images, five real Hobby MP3 files, no missing assets or JavaScript errors.');
} finally { await browser.close(); }
