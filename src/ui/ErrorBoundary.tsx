import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  errorMessage: string | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public override state: ErrorBoundaryState = { errorMessage: null };

  public static getDerivedStateFromError(err: Error): ErrorBoundaryState {
    return { errorMessage: err.message || 'An unexpected rendering error occurred.' };
  }

  public override componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error boundary captures UI crashes cleanly without console noise.
  }

  private handleReset = (): void => {
    this.setState({ errorMessage: null });
  };

  public override render(): ReactNode {
    if (this.state.errorMessage) {
      return (
        <main className="container desk">
          <div className="notice-well notice-well--error" role="alert">
            <div>
              <h2>Something interrupted the workspace</h2>
              <p>{this.state.errorMessage}</p>
            </div>
            <div className="notice-well__actions">
              <button type="button" className="btn btn--primary" onClick={this.handleReset}>
                Return to workspace
              </button>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
