import React, { useEffect, useRef, useState } from 'react';

const AD_CLIENT_ID = (import.meta.env.VITE_AD_CLIENT_ID || '').trim();
const DEFAULT_SLOT_ID = (import.meta.env.VITE_AD_SLOT_ID || '').trim();

const BAUVAL_ZONES = {
  leaderboard: { key: 'b0f4a1bb4f0043710ca5c432dae80269', width: 728, height: 90 },
  tablet: { key: 'a2012fd7aa163b581e2b0ee0ed4be485', width: 468, height: 60 },
  mobile: { key: '57a3deb5761301b0e6aca34bdd730517', width: 320, height: 50 },
  rectangle: { key: 'd5933ab58132013cd13a180e56713b69', width: 300, height: 250 },
  skyscraperTall: { key: '02c0e887b8e4d8fa333191cf8f25b213', width: 160, height: 600 },
  skyscraperShort: { key: '2ada7e0392e437ad6fafdc5d27397ed2', width: 160, height: 300 },
};

const NATIVE_CONTAINER_ID = 'container-2ea2dadf55202a1ae0245ba073b1916d';
const NATIVE_SCRIPT_SRC = 'https://bauval.org/21/2ea2dadf55202a1ae0245ba073b1916d';

let adsScriptRequested = false;

function useViewportWidth() {
  const [width, setWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );

  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  return width;
}

function IsolatedBannerIframe({ zone }) {
  const srcDoc = `<!doctype html>
<html>
  <head>
    <base target="_blank" />
    <style>
      html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; display: flex; align-items: center; justify-content: center; background: transparent; }
    </style>
  </head>
  <body>
    <script>
      atOptions = {
        key: '${zone.key}',
        format: 'iframe',
        height: ${zone.height},
        width: ${zone.width},
        params: {}
      };
    </script>
    <script data-cfasync="false" src="https://bauval.org/22/${zone.key}"></script>
  </body>
</html>`;

  return (
    <div className="flex justify-center overflow-hidden">
      <iframe
        title={`Advertisement ${zone.width}x${zone.height}`}
        srcDoc={srcDoc}
        width={zone.width}
        height={zone.height}
        scrolling="no"
        loading="lazy"
        sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation"
        className="border-0 max-w-full"
        style={{ width: `${zone.width}px`, height: `${zone.height}px` }}
      />
    </div>
  );
}

function NativeBannerSlot() {
  useEffect(() => {
    const existing = document.querySelector(`script[src="${NATIVE_SCRIPT_SRC}"]`);
    if (existing) return;
    const script = document.createElement('script');
    script.async = true;
    script.setAttribute('fetchpriority', 'high');
    script.setAttribute('data-cfasync', 'false');
    script.src = NATIVE_SCRIPT_SRC;
    document.body.appendChild(script);
  }, []);

  return <div id={NATIVE_CONTAINER_ID} className="min-h-[90px] w-full overflow-hidden" />;
}

export function AdSlot({ placement = 'general', slotId = DEFAULT_SLOT_ID, className = '' }) {
  const pushedRef = useRef(false);
  const adSenseConfigured = Boolean(AD_CLIENT_ID && slotId);
  const viewportWidth = useViewportWidth();

  useEffect(() => {
    if (!adSenseConfigured) return;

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
        // AdSense script still loading or blocked; never block core tool UX
      }
    }
  }, [adSenseConfigured]);

  const selectZone = () => {
    if (placement === 'sidebar-tall') return BAUVAL_ZONES.skyscraperTall;
    if (placement === 'sidebar-compact') return BAUVAL_ZONES.skyscraperShort;
    if (placement === 'below-result') return BAUVAL_ZONES.rectangle;
    if (viewportWidth >= 780) return BAUVAL_ZONES.leaderboard;
    if (viewportWidth >= 500) return BAUVAL_ZONES.tablet;
    return BAUVAL_ZONES.mobile;
  };

  return (
    <aside
      aria-label="Advertisement"
      data-ad-placement={placement}
      className={`rounded-2xl border border-zinc-200 dark:border-zinc-800/80 bg-zinc-100/70 dark:bg-zinc-900/40 px-3 py-3 text-center ${className}`}
    >
      <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
        Advertisement
      </div>

      {adSenseConfigured ? (
        <ins
          className="adsbygoogle block min-h-[90px] w-full overflow-hidden"
          style={{ display: 'block' }}
          data-ad-client={AD_CLIENT_ID}
          data-ad-slot={slotId}
          data-ad-format="auto"
          data-full-width-responsive="true"
        />
      ) : placement === 'between-sections' ? (
        <NativeBannerSlot />
      ) : (
        <IsolatedBannerIframe zone={selectZone()} />
      )}
    </aside>
  );
}
