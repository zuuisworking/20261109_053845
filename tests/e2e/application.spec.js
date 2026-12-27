const { test, expect } = require('@playwright/test');

test('administrator can authenticate and navigate the preserved workflows', async ({ page }) => {
  await page.goto('/');

  const password = process.env.E2E_ADMIN_PASSWORD;
  expect(password, 'E2E_ADMIN_PASSWORD harus dibuat oleh global setup').toBeTruthy();

  await page.getByLabel(/ID Admin/i).fill('e2eadmin');
  await page.getByLabel(/Kata Sandi/i).fill(password);
  await page.getByRole('button', { name: /Masuk/i }).click();

  await expect(page.locator('main')).toBeVisible();
  await expect(page.locator('#page-title')).toContainText('Dashboard');
  await expect(page.locator('#content-dashboard')).toBeVisible();
  await expect(page.getByText(/Total Gardu Trafo/i)).toBeVisible();

  await page.getByRole('link', { name: 'Manajemen Trafo', exact: true }).click();
  await expect(page.locator('#content-trafo')).toBeVisible();
  await expect(page.locator('#trafo-section-title')).toContainText(
    /Manajemen Titik Trafo/i,
  );

  // Data pelanggan dan daftar tamu adalah dua halaman operator terpisah.
  await page.getByRole('link', { name: 'Data Pelanggan', exact: true }).click();
  const customerContent = page.locator('#content-pelanggan');
  await expect(customerContent).toBeVisible();
  await expect(customerContent.getByText(/Data Pelanggan ULP Labuhan/i).first()).toBeVisible();
  await expect(customerContent.getByRole('button', { name: /Tambah/i }).first()).toBeVisible();
  await expect(customerContent.getByRole('button', { name: /Impor File/i })).toBeVisible();
  await expect(customerContent.getByRole('button', { name: /Unduh File/i })).toBeVisible();
  await expect(page.locator('#content-tamu')).toHaveCount(0);

  await page.getByRole('link', { name: 'Daftar Tamu', exact: true }).click();
  const guestContent = page.locator('#content-tamu');
  await expect(guestContent).toBeVisible();
  await expect(guestContent.getByText(/Daftar Tamu ULP Labuhan/i).first()).toBeVisible();
  await expect(guestContent.getByRole('button', { name: /Sinkronkan GForm/i })).toBeVisible();
  await expect(page.locator('#content-pelanggan')).toHaveCount(0);

  const main = page.locator('main');
  await expect(main).toHaveClass(/p-4/);
  await expect(main).toHaveClass(/sm:p-6/);
});
