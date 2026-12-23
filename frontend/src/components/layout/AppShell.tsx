import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Heart, Info, X } from 'lucide-react';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { useApp } from '../../context/AppContext';

export const AppShell: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { toasts, dismissToast } = useApp();

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-canvas text-ink">
      <Sidebar />
      <div className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <div
          aria-hidden="true"
          className="pbks-ambient-wash pointer-events-none fixed inset-x-0 top-0 z-0 h-[260px]"
        />
        <TopBar />
        <main className="relative z-10 flex-1 overflow-y-auto overflow-x-hidden">
          <div className="flex min-h-full flex-col">
            <div className="mx-auto w-full max-w-[1480px] flex-1 px-4 py-6 lg:px-7">{children}</div>
            <footer className="no-print mt-auto border-t border-border-subtle bg-surface px-4 py-3.5 text-xs text-ink-muted lg:px-7">
              <div className="mx-auto flex w-full max-w-[1480px] flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <span>Made with</span>
                  <Heart className="h-3.5 w-3.5 fill-brand-crimson text-brand-crimson" aria-label="love" />
                  <span>by</span>
                  <a
                    href="https://deepindersingh.me"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-ink underline-offset-2 transition-control hover:text-brand-crimson hover:underline"
                  >
                    Deepinder Singh
                  </a>
                </span>
                <span className="font-mono text-[11px] tracking-wide text-ink-secondary">
                  Powered by <strong className="font-semibold text-brand-gold">Zanqir Technologies</strong>
                </span>
              </div>
            </footer>
          </div>
        </main>
      </div>

      {/* Toast notifications */}
      {toasts.length > 0 && (
        <div
          className="no-print pointer-events-none fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2 px-4 sm:px-0"
          aria-live="polite"
        >
          {toasts.map((toast) => {
            const Icon =
              toast.tone === 'success'
                ? CheckCircle2
                : toast.tone === 'error'
                  ? AlertCircle
                  : toast.tone === 'warning'
                    ? AlertTriangle
                    : Info;
            const iconClass =
              toast.tone === 'success'
                ? 'text-status-win'
                : toast.tone === 'error'
                  ? 'text-status-danger'
                  : toast.tone === 'warning'
                    ? 'text-status-warn'
                    : 'text-status-info';

            const borderStrip =
              toast.tone === 'success'
                ? 'border-l-[3px] border-l-status-win'
                : toast.tone === 'error'
                  ? 'border-l-[3px] border-l-status-danger'
                  : toast.tone === 'warning'
                    ? 'border-l-[3px] border-l-status-warn'
                    : 'border-l-[3px] border-l-status-info';

            return (
              <div
                key={toast.id}
                className={`animate-toast-in pointer-events-auto flex items-start gap-2.5 rounded-[10px] border border-border-strong bg-surface px-3.5 py-3 shadow-elevated ${borderStrip}`}
              >
                <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconClass}`} />
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-semibold text-ink">{toast.title}</div>
                  {toast.description && (
                    <div className="mt-0.5 text-xs text-ink-secondary">{toast.description}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  aria-label="Dismiss notification"
                  className="text-ink-muted transition-control hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
