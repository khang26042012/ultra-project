const assert = require('node:assert/strict');
const { mkdirSync } = require('node:fs');
const { chromium } = require('playwright');

const origin = process.env.HELP_QA_ORIGIN || 'http://127.0.0.1:3192';
const url = new URL(origin);
assert(['localhost', '127.0.0.1'].includes(url.hostname), 'Help QA must target local server only');
const screenshots = process.env.HELP_QA_SCREENSHOTS || '/tmp/agrivision-help-test';
mkdirSync(screenshots, { recursive: true });

async function run() {
  const browser = await chromium.launch({
    headless: true,
    ...(process.env.CHROMIUM_EXECUTABLE ? { executablePath: process.env.CHROMIUM_EXECUTABLE } : {}),
  });
  try {
    for (const viewport of [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 1280, height: 800 }]) {
      for (const theme of ['light', 'dark']) {
        const context = await browser.newContext({ viewport, colorScheme: theme });
        try {
          await context.route('**/*', async (route) => {
            const requestUrl = new URL(route.request().url());
            if (requestUrl.origin !== url.origin) return route.abort();
            if (requestUrl.pathname.startsWith('/api/')) {
              return route.fulfill({ json: { data: [], success: true } });
            }
            return route.continue();
          });
          await context.addInitScript((theme) => localStorage.setItem('agrivision-theme', theme), theme);
          const page = await context.newPage();
          const errors = [];
          page.on('pageerror', error => errors.push(error.message));
          await page.goto(origin, { waitUntil: 'networkidle' });
          const trigger = page.getByTestId('sidebar-help-button');
          const modal = page.getByRole('dialog', { name: 'Hướng dẫn & trợ giúp' });
          async function openHelp() {
            const menu = page.getByRole('button', { name: 'Mở menu', exact: true });
            if (await menu.isVisible()) await menu.click();
            await trigger.click();
            await modal.waitFor({ state: 'visible' });
            await modal.getByRole('button', { name: 'Đóng hướng dẫn' }).focus();
          }
          await openHelp();
          const sectionNames = ['Chụp ảnh rõ vết bệnh', 'Mô tả triệu chứng cho AI', 'Kiểm tra sơ bộ tại vườn', 'Liên hệ hỗ trợ thực địa'];
          for (const name of sectionNames) assert.equal(await modal.getByRole('heading', { name }).count(), 1);
          assert.ok(!(await modal.innerText()).includes('100%'));
          assert.equal(await modal.locator('a[href="tel:02703822559"]').count(), 1);

          const scroll = modal.getByRole('region', { name: 'Nội dung hướng dẫn' });
          const close = modal.getByRole('button', { name: 'Đóng hướng dẫn' });
          const done = modal.getByRole('button', { name: 'Đã hiểu' });
          const before = await done.boundingBox();
          const measurements = await modal.evaluate((el) => {
            const rect = el.getBoundingClientRect();
            const body = el.querySelector('[role=region]');
            return {
              modalFits: rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight,
              noHorizontalOverflow: body.scrollWidth <= body.clientWidth + 1,
              bodyCanScroll: body.scrollHeight > body.clientHeight,
              currentTheme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
            };
          });
          assert.ok(measurements.modalFits && measurements.noHorizontalOverflow && measurements.bodyCanScroll, JSON.stringify(measurements));
          assert.equal(measurements.currentTheme, theme);
          await page.screenshot({ path: `${screenshots}/help-${viewport.width}-${theme}-top.png` });
          await scroll.focus();
          await page.keyboard.press('End');
          await page.waitForFunction(() => {
            const body = document.querySelector('[role=region][aria-label="Nội dung hướng dẫn"]');
            return body.scrollTop > 0;
          });
          const after = await done.boundingBox();
          assert.ok(Math.abs(before.y - after.y) < 1, 'Footer must stay anchored while body scrolls');
          await page.screenshot({ path: `${screenshots}/help-${viewport.width}-${theme}-bottom.png` });

          await done.focus();
          await page.keyboard.press('Tab');
          assert.ok(await close.evaluate(el => document.activeElement === el));
          await page.keyboard.press('Shift+Tab');
          assert.ok(await done.evaluate(el => document.activeElement === el));
          await page.keyboard.press('Escape');
          await modal.waitFor({ state: 'hidden' });
          assert.notEqual(await page.locator('body').evaluate(el => el.style.overflow), 'hidden');

          await openHelp();
          await done.click();
          await modal.waitFor({ state: 'hidden' });
          await openHelp();
          await page.mouse.click(1, 1);
          await modal.waitFor({ state: 'hidden' });
          await openHelp();
          await close.click();
          await modal.waitFor({ state: 'hidden' });
          assert.deepEqual(errors, []);
          console.log(`${viewport.width}x${viewport.height} ${theme}: PASS`);
        } finally {
          await context.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
}
run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
