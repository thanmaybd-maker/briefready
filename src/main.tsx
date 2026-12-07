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

document.documentElement.classList.add('js');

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
}
