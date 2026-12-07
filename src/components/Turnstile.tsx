import { useEffect, useRef, useState } from 'react';
type SDK = {
  render(target: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
  reset(id: string): void;
};
declare global {
  interface Window {
    turnstile?: SDK;
    soleTurnstileReady?: () => void;
  }
}
let loading: Promise<SDK> | undefined;
function load() {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  if (!loading)
    loading = new Promise<SDK>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        script.remove();
        loading = undefined;
        reject(new Error('Bot check took too long. Please retry.'));
      }, 15000);
      window.soleTurnstileReady = () => {
        window.clearTimeout(timeout);
        window.turnstile ? resolve(window.turnstile) : reject(new Error('Bot check did not load.'));
      };
      const script = document.createElement('script');
      script.src =
        'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=soleTurnstileReady';
      script.async = true;
      script.defer = true;
      script.onerror = () => {
        window.clearTimeout(timeout);
        script.remove();
        loading = undefined;
        reject(new Error('Bot check could not load.'));
      };
      document.head.appendChild(script);
    });
  return loading;
}
export default function Turnstile({
  onToken,
  resetKey,
}: {
  onToken: (token: string) => void;
  resetKey: number;
}) {
  const ref = useRef<HTMLDivElement>(null),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let disposed = false,
      id: string | undefined;
    const key = import.meta.env.VITE_TURNSTILE_SITE_KEY;
    onToken('');
    if (!key) {
      setError('Bot verification is not configured yet. Planning will be available after setup.');
      return;
    }
    setError('');
    void load()
      .then((sdk) => {
        if (disposed || !ref.current) return;
        id = sdk.render(ref.current, {
          sitekey: key,
          action: 'generate',
          size: 'compact',
          'response-field': false,
          callback: (token: string) => {
            setError('');
            onToken(token);
          },
          'expired-callback': () => {
            onToken('');
            setError('The bot check expired. Please retry.');
          },
          'error-callback': () => {
            onToken('');
            setError('The bot check failed. Please retry.');
          },
        });
      })
      .catch((e) => {
        if (!disposed) setError(e instanceof Error ? e.message : 'Bot check unavailable.');
      });
    return () => {
      disposed = true;
      if (id) window.turnstile?.remove(id);
    };
  }, [onToken, resetKey, retry]);
  return (
    <div className="bot-check" aria-label="Bot verification">
      <div ref={ref} />
      {error && <p role="alert">{error}</p>}
      {error && (
        <button type="button" className="text-button" onClick={() => setRetry((v) => v + 1)}>
          Retry bot check
        </button>
      )}
    </div>
  );
}
