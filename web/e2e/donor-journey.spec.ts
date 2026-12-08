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

test('the language switch shows the site in Bangla and remembers it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'বাংলায় দেখুন' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn');
  // Accessible name, not textContent: the animated headline also holds aria-hidden per-word copies.
  await expect(page.getByRole('heading', { level: 1, name: 'আজ রাতেই আপনার কাছের কেউ রক্ত দিতে পারেন।' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'দাতা খুঁজুন' })).toBeVisible();
  await page.getByRole('button', { name: 'Switch to English' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Someone near you can give blood tonight.' })).toBeVisible();
});

test('a forgotten password can be reset from the login page', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Email').fill('nobody@test.local');
  await page.getByRole('link', { name: 'Forgot your password?' }).click();
  await expect(page).toHaveURL(/\/forgot\?email=nobody%40test.local$/);
  await expect(page.getByLabel('Email')).toHaveValue('nobody@test.local');
  await page.getByRole('button', { name: 'Send reset link' }).click();
  // Same answer whether or not the account exists.
  await expect(page.getByText('If an account uses nobody@test.local, a reset link is on its way.')).toBeVisible();
});

test('a place picked from the home search suggestions is searched at its exact spot', async ({ page }) => {
  await page.route('https://photon.komoot.io/**', route => route.fulfill({
    json: { features: [{ geometry: { coordinates: [90.4152, 23.7925] }, properties: { name: 'Gulshan 2', city: 'Dhaka' } }] },
  }));
  await page.goto('/');
  await page.getByRole('radio', { name: 'O+', exact: true }).first().check();
  const place = page.getByLabel('Hospital or area');
  await place.fill('Gulsh');
  await expect(page.locator('#hero-place-places option')).toHaveAttribute('value', 'Gulshan 2, Dhaka');
  await place.fill('Gulshan 2, Dhaka'); // what choosing the suggestion does

  const search = page.waitForRequest(r => r.url().includes('/api/donors?'));
  await place.press('Enter');
  const url = new URL((await search).url());
  expect([url.searchParams.get('lat'), url.searchParams.get('lng')]).toEqual(['23.7925', '90.4152']);
});
