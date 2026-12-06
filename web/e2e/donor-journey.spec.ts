import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  // Keep tests offline: no map tiles, no geocoding (geolocation is faked in the config).
  await page.route('https://tiles.openfreemap.org/**', route => route.abort());
  await page.route('https://nominatim.openstreetmap.org/search**', route => route.fulfill({ json: [{ lat: '23.78', lon: '90.40' }] }));
  await page.route('https://nominatim.openstreetmap.org/reverse**', route =>
    route.fulfill({ json: { display_name: 'Gulshan Avenue, Gulshan 2, Dhaka, Bangladesh', address: { road: 'Gulshan Avenue', suburb: 'Gulshan 2', city: 'Dhaka' } } }));
});

test('donor registers, goes unavailable, and appears in search without contact details', async ({ page }) => {
  const email = `e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}@test.local`;
  const phone = '+8801711000999';

  await page.goto('/register');
  await page.getByLabel('Full name').fill('Playwright Donor');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Phone').fill(phone);
  await page.getByRole('radio', { name: 'O-', exact: true }).check();
  await page.getByRole('button', { name: 'Use my current location' }).click();
  await expect(page.getByText('Using your current location.')).toBeVisible();
  await expect(page.getByLabel('Where you live')).toHaveValue('Gulshan Avenue, Gulshan 2, Dhaka');
  await page.getByLabel('Password').fill('password123');
  await page.getByRole('button', { name: 'Create donor account' }).click();

  await expect(page).toHaveURL(/\/profile$/);
  await expect(page.getByRole('heading', { name: 'Playwright Donor' })).toBeVisible();
  const available = page.getByRole('switch', { name: /Available to donate/ });
  await expect(available).toHaveAttribute('aria-checked', 'true');
  await available.click();
  await expect(available).toHaveAttribute('aria-checked', 'false');

  // A-negative patients can receive O-negative blood, so the O- donor must show up.
  await page.goto('/find');
  await page.getByRole('radio', { name: 'A-', exact: true }).check();
  await page.getByRole('radio', { name: 'Not now' }).check();
  await page.getByRole('button', { name: 'Search near my current location' }).click();

  const card = page.locator('.donor', { hasText: 'Playwright D.' }).first(); // reused local DBs hold earlier runs' donors
  await expect(card).toBeVisible();
  await expect(card).toContainText('Not now');
  await expect(page.locator('.donors')).not.toContainText(phone);
  await expect(page.locator('.donors')).not.toContainText(email);
});

test('signed-out visitors are sent to login from the profile page', async ({ page }) => {
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/login\?next=%2Fprofile$/);
});
