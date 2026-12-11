import {useEffect, useState} from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{outcome: 'accepted' | 'dismissed'; platform: string}>;
}

type PromptListener = (prompt: BeforeInstallPromptEvent | null) => void;
type InstalledListener = (installed: boolean) => void;

let cachedPrompt: BeforeInstallPromptEvent | null = null;
let cachedInstalled = false;
const promptListeners = new Set<PromptListener>();
const installedListeners = new Set<InstalledListener>();

function checkStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (window.navigator as unknown as {standalone?: boolean}).standalone === true
  );
}

if (typeof window !== 'undefined') {
  cachedInstalled = checkStandaloneMode();

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    cachedPrompt = e as BeforeInstallPromptEvent;
    promptListeners.forEach((fn) => fn(cachedPrompt));
  });

  window.addEventListener('appinstalled', () => {
    cachedInstalled = true;
    cachedPrompt = null;
    installedListeners.forEach((fn) => fn(true));
    promptListeners.forEach((fn) => fn(null));
  });
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(
    () => cachedPrompt,
  );
  const [isInstalled, setIsInstalled] = useState<boolean>(() =>
    typeof window !== 'undefined' ? checkStandaloneMode() || cachedInstalled : false,
  );
  const [isIOS, setIsIOS] = useState(false);
  const [isInIframe, setIsInIframe] = useState(false);

  useEffect(() => {
    setIsInstalled(checkStandaloneMode() || cachedInstalled);
    setDeferredPrompt(cachedPrompt);

    const ua = window.navigator.userAgent.toLowerCase();
    const isAppleTouch =
      /iphone|ipad|ipod/.test(ua) ||
      (/macintosh/.test(ua) && window.navigator.maxTouchPoints > 1);
    setIsIOS(isAppleTouch);

    try {
      setIsInIframe(window.self !== window.top);
    } catch {
      setIsInIframe(true);
    }

    const mediaQuery = window.matchMedia('(display-mode: standalone)');
    const handleMediaChange = (ev: MediaQueryListEvent) => {
      if (ev.matches) {
        cachedInstalled = true;
        setIsInstalled(true);
      }
    };

    promptListeners.add(setDeferredPrompt);
    installedListeners.add(setIsInstalled);
    mediaQuery.addEventListener?.('change', handleMediaChange);

    return () => {
      promptListeners.delete(setDeferredPrompt);
      installedListeners.delete(setIsInstalled);
      mediaQuery.removeEventListener?.('change', handleMediaChange);
    };
  }, []);

  const install = async () => {
    if (!deferredPrompt) return false;
    try {
      await deferredPrompt.prompt();
      const {outcome} = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        cachedInstalled = true;
        cachedPrompt = null;
        setIsInstalled(true);
        setDeferredPrompt(null);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  };

  return {
    isInstallable: !!deferredPrompt,
    isInstalled,
    isIOS,
    isInIframe,
    install,
  };
}
