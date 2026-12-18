import React, { useEffect, useRef } from 'react';

const AD_CLIENT_ID = (import.meta.env.VITE_AD_CLIENT_ID || '').trim();
const DEFAULT_SLOT_ID = (import.meta.env.VITE_AD_SLOT_ID || '').trim();

let adsScriptRequested = false;

export function AdSlot({ placement = 'general', slotId = DEFAULT_SLOT_ID, className = '' }) {
  const pushedRef = useRef(false);
  const configured = Boolean(AD_CLIENT_ID && slotId);

  useEffect(() => {
    if (!configured) return;

    if (!adsScriptRequested) {
      adsScriptRequested = true;
      const script = document.createElement('script');
      script.async = true;
      script.crossOrigin = 'anonymous';
      script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(
        AD_CLIENT_ID
      )}`;
      document.head.appendChild(script);
    }

    if (!pushedRef.current) {
      pushedRef.current = true;
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch {
        // AdSense script still loading or blocked by adblocker; never block core tool UX
      }
    }
  }, [configured]);

  return (
    <aside
      aria-label="Advertisement"
      data-ad-placement={placement}
      className={`rounded-2xl border border-zinc-200 dark:border-zinc-800/80 bg-zinc-100/70 dark:bg-zinc-900/40 px-4 py-3 text-center ${className}`}
    >
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
        Advertisement
      </div>

      {configured ? (
        <ins
          className="adsbygoogle block min-h-[90px] w-full overflow-hidden"
          style={{ display: 'block' }}
          data-ad-client={AD_CLIENT_ID}
          data-ad-slot={slotId}
          data-ad-format="auto"
          data-full-width-responsive="true"
        />
      ) : (
        <div className="flex min-h-[76px] items-center justify-center rounded-xl border border-dashed border-zinc-300 dark:border-zinc-800 text-xs text-zinc-500">
          Responsive Ad Placement ({placement}) — Set <code className="mx-1 font-mono">VITE_AD_CLIENT_ID</code> &amp;{' '}
          <code className="mx-1 font-mono">VITE_AD_SLOT_ID</code> to enable Google AdSense
        </div>
      )}
    </aside>
  );
}
