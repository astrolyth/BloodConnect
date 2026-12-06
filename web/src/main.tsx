import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MotionConfig } from 'motion/react';
import 'maplibre-gl/dist/maplibre-gl.css';
import './theme.css';
import { AuthProvider } from './auth';
import { onLangChange } from './i18n';
import { registerWorker } from './push';
import App from './App';

// The worker only shows push alerts (no caching). Re-registered on language change so alerts use the new language.
void registerWorker();
onLangChange(() => void registerWorker());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* "user": Motion skips transform/layout animation when the OS asks for reduced motion */}
    <MotionConfig reducedMotion="user">
      <AuthProvider>
        <App />
      </AuthProvider>
    </MotionConfig>
  </StrictMode>,
);
