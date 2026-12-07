import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = 'http://localhost:5080'; // `dotnet run` port from launchSettings.json

export default defineConfig({
  plugins: [react()],
  worker: { format: 'es' }, // MapLibre creates its worker with { type: 'module' }
  server: { proxy: { '/api': api, '/hubs': { target: api, ws: true } } },
  // ASP.NET Core serves the built app, so the site and API share one origin (cookie auth, no CORS).
  build: { outDir: '../src/BloodConnect.Api/wwwroot', emptyOutDir: true },
});
