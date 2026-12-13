import { Component, StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { shouldShowIntro } from './show';
import './boot.css';

/** If anything in the intro throws, drop it and show the app; the intro is never worth a broken page. */
class IntroBoundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Plays the opening intro over the app when `shouldShowIntro()` says so, or always with `force` (the
 * masthead wordmark replays it). The app underneath keeps its state. The intro and three.js load as their
 * own chunk, so returning visitors and automated runs never download them until asked.
 */
let playing = false;

export function mountIntro(appRoot: HTMLElement, opts: { force?: boolean; returnFocus?: HTMLElement | null } = {}): void {
  if (playing) return;
  if (!opts.force && !shouldShowIntro()) return;
  playing = true;
  const html = document.documentElement;
  html.classList.add('intro-active');
  appRoot.inert = true;

  const host = document.createElement('div');
  host.id = 'intro-root';
  document.body.append(host);
  const root = createRoot(host);

  let closed = false;
  const reveal = () => {
    html.classList.remove('intro-active');
    appRoot.inert = false;
  };
  const done = () => {
    if (closed) return;
    closed = true;
    reveal();
    if (document.activeElement instanceof HTMLElement && host.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    window.setTimeout(() => {
      root.unmount();
      host.remove();
      playing = false;
      const target = opts.returnFocus && opts.returnFocus.isConnected
        ? opts.returnFocus
        : appRoot.querySelector<HTMLElement>('textarea, main, [tabindex="-1"]') ?? appRoot;
      target.focus({ preventScroll: true });
    }, 0);
  };

  import('./Intro')
    .then(({ Intro }) => {
      if (closed) return;
      root.render(
        <StrictMode>
          <IntroBoundary onFail={done}>
            <Intro onReveal={reveal} onDone={done} />
          </IntroBoundary>
        </StrictMode>,
      );
    })
    .catch(done);
}
