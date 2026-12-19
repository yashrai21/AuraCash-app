import { Component, type ReactNode } from 'react';

/** Last-resort screen for a render error, so the app never just goes blank. */
export class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-8 text-center">
        <h1 className="text-xl font-semibold text-ink-900">This page didn’t load</h1>
        <p className="max-w-sm text-sm text-ink-500">AuraCash may have just been updated. Reload to get the latest version.</p>
        <button onClick={() => window.location.reload()} className="rounded-xl bg-brand-600 px-5 py-2.5 text-sm font-semibold text-on-brand hover:bg-brand-700">
          Reload
        </button>
      </div>
    );
  }
}
