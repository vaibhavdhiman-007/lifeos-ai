import React, { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  inline?: boolean;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('LifeOS ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      if (this.props.inline) {
        return (
          <div className="os-card p-8 text-center max-w-lg mx-auto my-8 space-y-4">
            <h2 className="font-display text-lg font-semibold">This view encountered an error</h2>
            <p className="text-sm text-secondary break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="os-btn-primary px-5 py-2.5 rounded-xl text-sm font-medium cursor-pointer"
            >
              Try Again
            </button>
          </div>
        );
      }
      return (
        <div className="min-h-screen os-canvas flex items-center justify-center p-6 relative">
          <div className="os-ambient-bg" aria-hidden="true">
            <div className="os-orb os-orb-violet" />
            <div className="os-orb os-orb-cyan" />
          </div>
          <div className="relative z-10 os-card-elevated max-w-md w-full p-8 text-center space-y-4">
            <h1 className="font-display text-xl font-semibold">Something went wrong</h1>
            <p className="text-sm text-secondary break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="os-btn-primary px-5 py-2.5 rounded-xl text-sm font-medium cursor-pointer"
            >
              Reload Workspace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
