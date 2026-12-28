import React, { useState } from 'react';
import { Download, Share, PlusSquare, X, Smartphone } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface Props {
  compact?: boolean;
  darkTheme?: boolean;
}

export const PWAInstallButton: React.FC<Props> = ({
  compact = false,
  darkTheme = true
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  // Hide when already running inside standalone installed PWA
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Desktop native install trigger
  if (isInstallable) {
    return (
      <button
        onClick={install}
        className={
          compact
            ? 'px-2.5 py-1.5 rounded-xl bg-cobalt-tint hover:bg-cobalt text-white font-bold text-xs  transition-all cursor-pointer flex items-center gap-1.5 shrink-0'
            : 'px-3 py-1.5 rounded-xl bg-cobalt-tint hover:bg-cobalt text-white font-bold text-xs  transition-all cursor-pointer flex items-center gap-1.5 shrink-0'
        }
        title="Install Exact Roofing Engine as an App"
      >
        <Download className="w-3.5 h-3.5" />
        <span>{compact ? 'Install' : 'Install App'}</span>
      </button>
    );
  }

  // iOS Safari or fallback guide when beforeinstallprompt isn't fired yet
  if (isIOS) {
    return (
      <>
        <button
          onClick={() => setShowGuideModal(true)}
          className={
            compact
              ? `px-2.5 py-1.5 rounded-xl font-bold text-xs border transition-all cursor-pointer flex items-center gap-1 shrink-0 ${
                  darkTheme
                    ? 'bg-ink hover:bg-ink text-cobalt border-cobalt/30'
                    : 'bg-cobalt-tint hover:bg-cobalt-tint text-cobalt border-cobalt/30'
                }`
              : `px-3 py-1.5 rounded-xl font-bold text-xs border transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                  darkTheme
                    ? 'bg-ink hover:bg-ink text-cobalt border-cobalt/30'
                    : 'bg-cobalt-tint hover:bg-cobalt-tint text-cobalt border-cobalt/30'
                }`
          }
          title="Install on iPhone / iPad"
        >
          <Smartphone className="w-3.5 h-3.5" />
          <span>{compact ? 'App' : 'Install on iOS'}</span>
        </button>

        {showGuideModal && (
          <div className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11">
            <div className="w-full sm:max-w-sm rounded-t-lg sm:rounded-lg bg-[#0e1526] border border-line p-5 text-white  space-y-4">
              <div className="flex items-center justify-between border-b border-line pb-3">
                <div className="flex items-center gap-2">
                  <Smartphone className="w-5 h-5 text-cobalt" />
                  <h3 className="text-sm font-extrabold text-white">
                    Install ExactRoof on iPhone / iPad
                  </h3>
                </div>
                <button
                  onClick={() => setShowGuideModal(false)}
                  className="w-7 h-7 rounded-full bg-ink hover:bg-ink flex items-center justify-center text-muted hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-3 text-xs text-muted">
                <div className="flex items-start gap-3 bg-ink/90 border border-line p-3 rounded-lg">
                  <div className="p-2 rounded-xl bg-cobalt-tint text-cobalt shrink-0">
                    <Share className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-white">1. Tap Share in Safari</div>
                    <p className="text-xs text-muted mt-0.5">
                      Look for the Share icon at the bottom or top bar of Safari.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 bg-ink/90 border border-line p-3 rounded-lg">
                  <div className="p-2 rounded-xl bg-success-tint text-success shrink-0">
                    <PlusSquare className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="font-bold text-white">2. Add to Home Screen</div>
                    <p className="text-xs text-muted mt-0.5">
                      Scroll down and tap <strong>Add to Home Screen</strong> to run Exact Roofing Engine full-screen offline.
                    </p>
                  </div>
                </div>
              </div>

              <button
                onClick={() => setShowGuideModal(false)}
                className="w-full py-2.5 rounded-xl bg-cobalt-tint hover:bg-cobalt text-white text-xs font-extrabold cursor-pointer"
              >
                Got It
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
