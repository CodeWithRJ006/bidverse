import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

export class ErrorBoundary extends Component<Props, State> {
  override state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('BidVerse UI recovered from error:', error, info);
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#090a0f] text-slate-100 flex items-center justify-center p-4">
          <div className="max-w-md rounded-2xl border border-white/10 bg-slate-900 p-6 text-center space-y-3">
            <h2 className="text-xl font-bold text-white">Something went off-script</h2>
            <p className="text-xs text-slate-400">
              Your session token is saved locally. Reload to reconnect right where you left off.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-amber-500 px-5 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-400 cursor-pointer"
            >
              Reload BidVerse
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
