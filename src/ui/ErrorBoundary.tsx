import { Component, type ErrorInfo, type ReactNode } from 'react';
import { copyText } from '../utils/clipboard';
import { clearDraftRecovery, clearSession, loadDraftRecovery, loadSession } from '../utils/storage';
import { isChunkLoadError } from './chunkReload';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  errorMessage: string | null;
  copiedRequest: boolean;
  savedRequest: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = {
    errorMessage: null,
    copiedRequest: false,
    savedRequest: '',
  };

  public static getDerivedStateFromError(err: Error): Partial<ErrorBoundaryState> {
    const loaded = loadSession();
    const recovery = loadDraftRecovery();
    return {
      errorMessage: err.message || 'An unexpected rendering error occurred.',
      savedRequest: loaded.data?.request ?? recovery?.composerText ?? recovery?.session?.request ?? '',
      copiedRequest: false,
    };
  }

  public override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error boundary captures UI crashes cleanly without console noise.
  }

  private handleReset = (): void => {
    this.setState({ errorMessage: null, copiedRequest: false });
  };

  private handleCopySavedRequest = async (): Promise<void> => {
    const raw = this.state.savedRequest;
    if (!raw) return;
    const res = await copyText(raw);
    if (res === 'copied') this.setState({ copiedRequest: true });
  };

  private handleClearAndReload = (): void => {
    clearSession();
    clearDraftRecovery();
    if (typeof window !== 'undefined') window.location.reload();
  };

  public override render(): ReactNode {
    if (this.state.errorMessage) {
      const chunkErr = isChunkLoadError(this.state.errorMessage);
      return (
        <main className="container desk">
          <div className="notice-well notice-well--error" role="alert">
            <div>
              <h2>{chunkErr ? 'BriefReady was updated' : 'Something interrupted the workspace'}</h2>
              <p>
                {chunkErr
                  ? 'A newer version was deployed while this tab was open. Reload to load the latest files (your saved draft stays safe).'
                  : this.state.errorMessage}
              </p>
            </div>
            <div className="notice-well__actions">
              {chunkErr ? (
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={() => {
                    if (typeof window !== 'undefined') window.location.reload();
                  }}
                >
                  Reload latest version
                </button>
              ) : (
                <button type="button" className="btn btn--primary" onClick={this.handleReset}>
                  Return to workspace
                </button>
              )}
              {this.state.savedRequest ? (
                <button
                  type="button"
                  className="btn btn--secondary"
                  onClick={() => void this.handleCopySavedRequest()}
                >
                  {this.state.copiedRequest ? 'Copied raw request' : 'Copy raw request'}
                </button>
              ) : null}
              <button type="button" className="btn btn--quiet" onClick={this.handleClearAndReload}>
                Clear saved session &amp; reload
              </button>
            </div>
            {this.state.savedRequest ? (
              <textarea
                aria-label="Saved request recovery text"
                readOnly
                className="field-textarea"
                rows={4}
                value={this.state.savedRequest}
              />
            ) : null}
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
