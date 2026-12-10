import { useEffect, useRef, useState } from "react";

// Same global shape as the declaration in EventPage.tsx, so both files can use window.turnstile.
declare global {
  interface Window {
    turnstile?: {
      render: (container: HTMLElement, options: {
        sitekey: string;
        action: string;
        callback: (token: string) => void;
        "expired-callback"?: () => void;
        "error-callback"?: (errorCode: string) => void;
      }) => string;
      reset: (widgetId?: string) => void;
      remove?: (widgetId: string) => void;
    };
  }
}

/**
 * Cloudflare Turnstile spam check. Renders nothing when no site key is configured
 * (local development); the server skips the check in the emulator too.
 */
export default function TurnstileField({
  action,
  resetKey,
  onTokenChange,
}: {
  action: string;
  resetKey: number;
  onTokenChange: (token: string) => void;
}) {
  const [error, setError] = useState("");
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;

  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
  }, [onTokenChange]);

  useEffect(() => {
    if (!siteKey || !container.current) return;
    let timer = 0;
    const renderWidget = () => {
      if (!window.turnstile || !container.current || widgetId.current) return;
      widgetId.current = window.turnstile.render(container.current, {
        sitekey: siteKey,
        action,
        callback: (token) => {
          onTokenChangeRef.current(token);
          setError("");
        },
        "expired-callback": () => onTokenChangeRef.current(""),
        "error-callback": (errorCode) => {
          onTokenChangeRef.current("");
          console.warn("Turnstile widget error", errorCode);
          setError(errorCode === "110200" ?
            "This website address is not authorized for the spam protection check. Please contact us." :
            "The spam protection check could not connect. Refresh the page or try another network.");
        },
      });
      window.clearInterval(timer);
    };
    timer = window.setInterval(renderWidget, 250);
    renderWidget();
    return () => {
      window.clearInterval(timer);
      if (widgetId.current) window.turnstile?.remove?.(widgetId.current);
      widgetId.current = null;
    };
  }, [siteKey, action]);

  // Tokens are single use: after a failed submit the parent bumps resetKey to get a fresh one.
  useEffect(() => {
    if (resetKey > 0 && widgetId.current) {
      window.turnstile?.reset(widgetId.current);
      onTokenChangeRef.current("");
    }
  }, [resetKey]);

  if (!siteKey) return null;
  return (
    <div className="space-y-2">
      <div ref={container} />
      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
    </div>
  );
}
