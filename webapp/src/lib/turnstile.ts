const TURNSTILE_COOKIE_NAME = 'nw_turnstile_cleared';

let globalWidgetId: string | null = null;
let currentToken: string | null = null;
let pendingResolver: ((token: string) => void) | null = null;

export function hasTurnstileClearance(): boolean {
  try {
    if (sessionStorage.getItem(TURNSTILE_COOKIE_NAME) === '1') return true;
    const cookies = document.cookie ? document.cookie.split(';') : [];
    return cookies.some(c => c.trim().startsWith(`${TURNSTILE_COOKIE_NAME}=`));
  } catch {
    return false;
  }
}

export function markTurnstileClearance(): void {
  try {
    sessionStorage.setItem(TURNSTILE_COOKIE_NAME, '1');
  } catch {}
}

function getGlobalTurnstileContainer(): HTMLElement {
  let container = document.getElementById('cf-turnstile-global');
  if (!container) {
    container = document.createElement('div');
    container.id = 'cf-turnstile-global';
    container.style.cssText = 'display:none;position:fixed;bottom:16px;right:16px;z-index:99999;border-radius:8px;box-shadow:0 4px 16px rgba(0,0,0,0.15);';
    document.body.append(container);
  }
  return container;
}

function ensureTurnstileScriptLoaded(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if ((window as any).turnstile) return Promise.resolve();
  const existing = document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]');
  if (existing) return Promise.resolve();
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.appendChild(script);
  });
}

export function acquireTurnstileToken(siteKey?: string): Promise<string> {
  if (hasTurnstileClearance()) {
    return Promise.resolve('');
  }

  const effectiveSiteKey = siteKey || (window as any).__NW_BOOT__?.turnstileSiteKey;
  if (!effectiveSiteKey) {
    return Promise.resolve('');
  }

  void ensureTurnstileScriptLoaded();
  const container = getGlobalTurnstileContainer();

  return new Promise((resolve) => {
    pendingResolver = resolve;

    let retries = 0;
    const checkReady = () => {
      const turnstile = (window as any).turnstile;
      if (!turnstile) {
        retries++;
        if (retries > 100) {
          container.style.display = 'none';
          if (pendingResolver) {
            const cb = pendingResolver;
            pendingResolver = null;
            cb('');
          }
          return;
        }
        setTimeout(checkReady, 50);
        return;
      }

      container.style.display = 'block';

      if (globalWidgetId !== null) {
        try {
          turnstile.reset(globalWidgetId);
        } catch {
          globalWidgetId = null;
        }
      }

      if (globalWidgetId === null) {
        try {
          globalWidgetId = turnstile.render(container, {
            sitekey: effectiveSiteKey,
            size: 'flexible',
            theme: 'auto',
            callback(token: string) {
              currentToken = token;
              container.style.display = 'none';
              markTurnstileClearance();
              if (pendingResolver) {
                const cb = pendingResolver;
                pendingResolver = null;
                cb(token);
              }
            },
            'expired-callback'() {
              currentToken = null;
            },
            'error-callback'() {
              container.style.display = 'none';
              if (pendingResolver) {
                const cb = pendingResolver;
                pendingResolver = null;
                cb('');
              }
            },
          });
        } catch {
          container.style.display = 'none';
          if (pendingResolver) {
            const cb = pendingResolver;
            pendingResolver = null;
            cb('');
          }
        }
      }
    };

    checkReady();
  });
}
