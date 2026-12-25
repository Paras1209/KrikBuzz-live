import { useState } from 'react';
import { Download, X } from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        aria-label="Install Krikbuzz Live app"
        className="skeuo-btn-secondary inline-flex h-10 items-center gap-1.5 px-3 text-xs font-semibold text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
      >
        <Download className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
        <span className="hidden md:inline">Install</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Install Krikbuzz Live on iOS"
          className="skeuo-btn-secondary inline-flex h-10 items-center gap-1.5 px-3 text-xs font-semibold text-slate-100 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          <Download className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          <span className="hidden md:inline">Install</span>
        </button>

        {showIOSGuide ? (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="ios-install-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          >
            <div className="glass-card w-full max-w-sm p-5">
              <div className="flex items-start justify-between gap-3">
                <h2 id="ios-install-title" className="text-base font-semibold text-white">
                  Install on iPhone or iPad
                </h2>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="skeuo-btn-secondary inline-flex h-8 w-8 items-center justify-center shrink-0"
                >
                  <X className="h-4 w-4 text-slate-300" aria-hidden="true" />
                </button>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-slate-300">
                Tap the <strong className="text-white">Share</strong> button in Safari&apos;s toolbar, then select{' '}
                <strong className="text-white">Add to Home Screen</strong> for offline scorecard access and live wicket alerts.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="skeuo-btn-primary mt-4 min-h-[42px] w-full text-xs font-semibold"
              >
                Got it
              </button>
            </div>
          </div>
        ) : null}
      </>
    );
  }

  return null;
}
