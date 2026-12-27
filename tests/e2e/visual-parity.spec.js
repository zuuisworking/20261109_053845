const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { test, expect } = require('@playwright/test');
const { PNG } = require('pngjs');
const { default: pixelmatch } = require('pixelmatch');

// Sanitized, data-free fixture derived from the supplied static login screen.
// It contains no customer, guest, or measurement records and is safe for CI.
const staticReference = path.resolve(__dirname, 'fixtures/static-login.html');

async function waitForLoginAssets(page) {
  await page.evaluate(async () => {
    const waitForImage = async (image) => {
      if (!image.complete) {
        await new Promise((resolve, reject) => {
          image.addEventListener('load', resolve, { once: true });
          image.addEventListener('error', reject, { once: true });
        });
      }
      if (typeof image.decode === 'function') {
        await image.decode();
      }
    };

    await Promise.all(
      [...globalThis.document.images].map((image) => waitForImage(image)),
    );

    const section = globalThis.document.querySelector('#login-section');
    const backgroundImage = section
      ? globalThis.getComputedStyle(section).backgroundImage.match(
          /url\(["']?([^"')]+)["']?\)/,
        )?.[1]
      : null;
    if (backgroundImage) {
      const image = new globalThis.Image();
      image.src = backgroundImage;
      await waitForImage(image);
    }

    await globalThis.document.fonts?.ready;
  });
}

async function loadStyledReference(page) {
  const referenceUrl = pathToFileURL(staticReference).href;
  let lastError = null;

  // The reference intentionally mirrors the supplied static HTML and therefore
  // loads Tailwind from its CDN. A transient CDN failure leaves that page
  // unstyled and creates a false, very large visual diff. Reload once and
  // require the known utility styles to be present before taking the capture.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      await page.goto(referenceUrl, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(
        () => {
          const panel = globalThis.document.querySelector('.glass-panel');
          if (!panel) return false;

          const panelStyle = globalThis.window.getComputedStyle(panel);
          const bodyStyle = globalThis.window.getComputedStyle(
            globalThis.document.body,
          );
          return (
            panelStyle.maxWidth === '448px' &&
            panelStyle.borderRadius === '16px' &&
            bodyStyle.overflow === 'hidden'
          );
        },
        null,
        { timeout: 6000 },
      );
      await waitForLoginAssets(page);
      await page.waitForTimeout(500);
      return;
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error('The visual reference did not become styled.');
}

const RESPONSIVE_PAGES = [
  { label: 'Dashboard SIGAP', content: '#content-dashboard' },
  {
    label: 'Manajemen Trafo',
    content: '#content-trafo',
    table: true,
    pagination: true,
  },
  {
    label: 'Data Pelanggan',
    content: '#content-pelanggan',
    table: true,
    pagination: true,
  },
  {
    label: 'Daftar Tamu',
    content: '#content-tamu',
    table: true,
    pagination: true,
  },
];

async function loginForLayoutCheck(page) {
  await page.goto('/');
  const password = process.env.E2E_ADMIN_PASSWORD;
  expect(password, 'E2E_ADMIN_PASSWORD harus dibuat oleh global setup').toBeTruthy();

  await page.getByLabel(/ID Admin/i).fill('e2eadmin');
  await page.getByLabel(/Kata Sandi/i).fill(password);
  await page.getByRole('button', { name: /Masuk/i }).click();
  await expect(page.locator('main')).toBeVisible();
}

async function expectResponsivePageLayout(page, definition) {
  const main = page.locator('main');
  const content = page.locator(definition.content);
  await expect(content).toBeVisible();

  const viewportWidth = page.viewportSize()?.width || 0;
  const expectedPadding = viewportWidth >= 640 ? 24 : 16;

  const metrics = await main.evaluate((mainElement, contentSelector) => {
    const contentElement = mainElement.querySelector(contentSelector);
    const mainRect = mainElement.getBoundingClientRect();
    const contentRect = contentElement.getBoundingClientRect();
    const mainStyle = globalThis.getComputedStyle(mainElement);
    const contentStyle = globalThis.getComputedStyle(contentElement);
    const sidebar = globalThis.document.querySelector('#sidebar');
    const header = globalThis.document.querySelector('header');
    const table = contentElement.querySelector('table');
    const tableWrapper = table?.parentElement || null;
    const wrapperStyle = tableWrapper
      ? globalThis.getComputedStyle(tableWrapper)
      : null;
    const pagination = [...contentElement.querySelectorAll('span')].find(
      (element) => /^Hal \d+ \/ \d+$/.test(element.textContent?.trim() || ''),
    );
    const paginationRect = pagination?.getBoundingClientRect() || null;
    const sidebarRect = sidebar?.getBoundingClientRect() || null;
    const headerRect = header?.getBoundingClientRect() || null;

    return {
      main: {
        left: mainRect.left,
        right: mainRect.right,
        top: mainRect.top,
        clientWidth: mainElement.clientWidth,
        scrollWidth: mainElement.scrollWidth,
        paddingLeft: mainStyle.paddingLeft,
        paddingRight: mainStyle.paddingRight,
      },
      content: {
        left: contentRect.left,
        right: contentRect.right,
        top: contentRect.top,
        paddingLeft: contentStyle.paddingLeft,
        marginLeft: contentStyle.marginLeft,
      },
      table: tableWrapper
        ? {
            overflowX: wrapperStyle.overflowX,
            clientWidth: tableWrapper.clientWidth,
            scrollWidth: tableWrapper.scrollWidth,
          }
        : null,
      pagination: paginationRect
        ? {
            left: paginationRect.left,
            right: paginationRect.right,
            width: paginationRect.width,
          }
        : null,
      sidebarRight: sidebarRect?.right ?? null,
      headerBottom: headerRect?.bottom ?? null,
    };
  }, definition.content);

  expect(metrics.main.paddingLeft).toBe(`${expectedPadding}px`);
  expect(metrics.main.paddingRight).toBe(`${expectedPadding}px`);
  expect(metrics.content.paddingLeft).toBe('0px');
  expect(metrics.content.marginLeft).toBe('0px');

  // The page shell must not overlap the sidebar or header, and the content
  // root must begin inside the main wrapper's single responsive padding.
  expect(metrics.main.left).toBeGreaterThanOrEqual(metrics.sidebarRight - 1);
  expect(metrics.main.top).toBeGreaterThanOrEqual(metrics.headerBottom - 1);
  expect(metrics.content.left).toBeGreaterThanOrEqual(
    metrics.main.left + expectedPadding - 1,
  );
  expect(metrics.content.right).toBeLessThanOrEqual(
    metrics.main.right - expectedPadding + 1,
  );
  expect(metrics.content.top).toBeGreaterThanOrEqual(
    metrics.main.top + expectedPadding - 1,
  );

  // Wide tables own their horizontal scroll. They must not widen the whole
  // page or push the pagination controls outside the content area.
  expect(metrics.main.scrollWidth).toBeLessThanOrEqual(metrics.main.clientWidth + 1);
  if (definition.table) {
    expect(metrics.table).not.toBeNull();
    expect(metrics.table.overflowX).toBe('auto');
    expect(metrics.table.scrollWidth).toBeGreaterThanOrEqual(
      metrics.table.clientWidth,
    );
  }
  if (definition.pagination) {
    expect(metrics.pagination).not.toBeNull();
    expect(metrics.pagination.width).toBeGreaterThan(0);
    expect(metrics.pagination.left).toBeGreaterThanOrEqual(
      metrics.content.left - 1,
    );
    expect(metrics.pagination.right).toBeLessThanOrEqual(
      metrics.content.right + 1,
    );
  }
}

test('@visual login preserves the supplied visual identity', async ({ page }, testInfo) => {
  await page.goto('/');
  await waitForLoginAssets(page);

  const currentScreenshot = await page.screenshot({
    animations: 'disabled',
    fullPage: false,
  });

  const referencePage = await page.context().newPage();
  await referencePage.setViewportSize(page.viewportSize());
  await loadStyledReference(referencePage);

  const referenceScreenshot = await referencePage.screenshot({
    animations: 'disabled',
    fullPage: false,
  });
  await referencePage.close();

  await testInfo.attach('current-login', {
    body: currentScreenshot,
    contentType: 'image/png',
  });
  await testInfo.attach('reference-login', {
    body: referenceScreenshot,
    contentType: 'image/png',
  });

  const current = PNG.sync.read(currentScreenshot);
  const reference = PNG.sync.read(referenceScreenshot);
  expect(current.width).toBe(reference.width);
  expect(current.height).toBe(reference.height);

  const difference = new PNG({ width: current.width, height: current.height });
  const changedPixels = pixelmatch(
    reference.data,
    current.data,
    difference.data,
    current.width,
    current.height,
    { threshold: 0.12, includeAA: false },
  );
  const changedRatio = changedPixels / (current.width * current.height);

  expect(changedRatio).toBeLessThan(0.12);
});

test('@visual authenticated pages preserve responsive layout', async ({ page }, testInfo) => {
  await loginForLayoutCheck(page);

  for (const definition of RESPONSIVE_PAGES) {
    await page.getByRole('link', { name: definition.label, exact: true }).click();
    await expectResponsivePageLayout(page, definition);

    // Attach current desktop/mobile captures as report evidence. The computed
    // layout assertions above are the stable regression check; these images
    // make a visual change immediately reviewable without asserting brittle
    // pixel baselines for data-driven pages.
    await testInfo.attach(`${definition.label}-${testInfo.project.name}`, {
      body: await page.screenshot({ animations: 'disabled', fullPage: false }),
      contentType: 'image/png',
    });
  }
});
