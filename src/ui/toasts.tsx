import { useEffect, useState } from 'react';
export type Toast = { text: string; label?: string; action?: () => void; id: number };
export function ToastView({ toast, clear }: { toast: Toast | null; clear: () => void }) {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!toast) {
      setPaused(false);
      return;
    }
    if (paused) return;
    const timer = setTimeout(clear, 5000);
    return () => clearTimeout(timer);
  }, [toast, paused, clear]);
  return (
    <div className="toast-region" aria-live="polite" aria-atomic="true">
      {toast && (
        <div
          className="toast"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setPaused(false);
          }}
        >
          <span>{toast.text}</span>
          {toast.label && (
            <button
              onClick={() => {
                clear();
                toast.action?.();
              }}
            >
              {toast.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
