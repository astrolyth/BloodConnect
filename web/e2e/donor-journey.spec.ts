import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // Keep tests offline: no map tiles, no geocoding (geolocation is faked in the config).
  await page.route('https://tile.openstreetmap.org/**', route => route.abort());
  await page.route('https://nominatim.openstreetmap.org/**', route => route.fulfill({ json: [{ lat: '23.78', lon: '90.40' }] }));
});

test('donor registers, goes unavailable, and appears in search without contact details', async ({ page }) => {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.local`;
  const phone = '+8801711000999';

  await page.goto('/register');
  await page.getByLabel('Full Name').fill('Playwright Donor');
  await page.getByLabel('Email Address').fill(email);
  await page.getByLabel('Phone Number').fill(phone);
  await page.getByLabel('Blood Group', { exact: true }).selectOption('O-');
  await page.getByLabel('Address', { exact: true }).fill('Gulshan, Dhaka');
  await page.getByRole('button', { name: 'Use my current location instead' }).click();
  await expect(page.getByText('Using your current location.')).toBeVisible();
  await page.getByLabel(/^Password/).fill('password123');
  await page.getByRole('button', { name: 'Register as Donor' }).click();

  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole('heading', { name: 'Your Profile' })).toBeVisible();
  await expect(page.locator('#availability-badge')).toHaveText('Available');

  await page.getByRole('button', { name: 'Update Availability' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Unavailable' }).click();
  await expect(page.locator('#availability-badge')).toHaveText('Unavailable');

  // A-negative patients can receive O-negative blood, so the O- donor must show up.
  await page.goto('/find');
  await page.getByLabel('BLOOD GROUP NEEDED').selectOption('A-');
  await page.getByLabel('AVAILABILITY').selectOption('unavailable');
  await page.getByRole('button', { name: 'Use my location' }).click();

  const card = page.locator('.donor-card', { hasText: 'Playwright D.' });
  await expect(card).toBeVisible();
  await expect(card).toContainText('Not Available');
  await expect(page.locator('.donor-list')).not.toContainText(phone);
  await expect(page.locator('.donor-list')).not.toContainText(email);
});

test('signed-out visitors are sent to login from the profile page', async ({ page }) => {
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/login$/);
});
