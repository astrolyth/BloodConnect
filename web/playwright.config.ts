import { defineConfig, devices } from '@playwright/test';

const port = 5080;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['junit', { outputFile: 'test-results/e2e-junit.xml' }], ['list']] : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    trace: 'retain-on-failure',
    geolocation: { latitude: 23.7806, longitude: 90.4061 }, // Gulshan, Dhaka
    permissions: ['geolocation'],
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Serves the built React app from wwwroot (run `npm run build` first; `npm run e2e` does).
  // The database comes from user-secrets locally, or ConnectionStrings__Default in CI.
  webServer: {
    command: 'dotnet run --project ../src/BloodConnect.Api --launch-profile http',
    url: `http://localhost:${port}/api/stats`,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
