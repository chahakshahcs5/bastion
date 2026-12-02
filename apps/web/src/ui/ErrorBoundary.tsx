import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected runtime error.',
    };
  }

  public componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('BASTION UI ErrorBoundary caught error:', error, info.componentStack);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  public render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950 p-6 text-zinc-100"
        data-testid="error-boundary-fallback"
      >
        <div className="w-full max-w-md border border-red-500/70 bg-zinc-900 p-6 space-y-4 font-mono">
          <div className="text-xs uppercase tracking-widest text-red-400 font-bold">
            System Fault Detected
          </div>
          <h1 className="font-display text-2xl font-bold uppercase tracking-wider text-zinc-100">
            BASTION Encountered an Error
          </h1>
          <p className="text-xs text-zinc-300 break-words bg-zinc-950 border border-zinc-800 p-3">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={this.handleReload}
            className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 text-xs font-bold uppercase tracking-wider cursor-pointer"
          >
            Reload BASTION
          </button>
        </div>
      </div>
    );
  }
}
