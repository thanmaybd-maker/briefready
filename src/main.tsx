import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/zilla-slab/latin-700.css';
import '@fontsource/spectral/latin-400.css';
import '@fontsource/spectral/latin-400-italic.css';
import '@fontsource/spectral/latin-500.css';
import '@fontsource/libre-franklin/latin-500.css';
import './styles/app.css';
import { App } from './ui/App';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { mountIntro } from './intro/mount';
import { REPLAY_INTRO_EVENT } from './intro/show';
import { reloadOnceForChunkError } from './ui/chunkReload';

document.documentElement.classList.add('js');

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  reloadOnceForChunkError();
});

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
  mountIntro(rootEl);
  // The masthead wordmark plays the intro again over the current work; a reload never does.
  window.addEventListener(REPLAY_INTRO_EVENT, (e) => {
    const from = (e as CustomEvent<HTMLElement | null>).detail ?? null;
    mountIntro(rootEl, { force: true, returnFocus: from });
  });
}
