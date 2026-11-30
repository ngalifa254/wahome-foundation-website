import {useEffect, useRef, useState, type RefObject} from "react";

interface PayPalButtonData {
  orderID: string;
}

interface PayPalButtonOptions {
  createOrder: () => Promise<string>;
  onClick?: () => void;
  onApprove: (data: PayPalButtonData) => Promise<void>;
  onError: (error: unknown) => void;
  style: {layout: "vertical"; shape: "rect"; label: "paypal"; tagline: false};
}

declare global {
  interface Window {
    paypal?: {
      Buttons: (options: PayPalButtonOptions) => {render: (container: HTMLElement) => Promise<void>};
    };
  }
}

let paypalSdkLoad: Promise<void> | null = null;

async function resolvePayPalLocale(): Promise<string | undefined> {
  const browserLocale = navigator.languages?.[0] || navigator.language;
  const [language = "en", browserCountry] = browserLocale.replace(/_/g, "-").split("-");

  try {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 1500);
    try {
      const response = await fetch("/cdn-cgi/trace", {
        signal: controller.signal,
        cache: "no-store",
        credentials: "omit",
      });
      if (response.ok) {
        const trace = await response.text();
        const detectedCountry = trace.match(/^loc=([A-Z]{2})$/m)?.[1];
        if (detectedCountry) return `${language}-${detectedCountry}`;
      }
    } finally {
      window.clearTimeout(timeout);
    }
  } catch {
    // If country lookup is unavailable, use the browser's regional locale.
  }

  return browserCountry ? `${language}-${browserCountry.toUpperCase()}` : undefined;
}

function loadPayPalSdk(clientId: string, locale?: string): Promise<void> {
  if (window.paypal) return Promise.resolve();
  if (paypalSdkLoad) return paypalSdkLoad;

  const sdkLoad = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById("paypal-checkout-sdk") as HTMLScriptElement | null;
    const script = existing || document.createElement("script");
    script.id = "paypal-checkout-sdk";
    const params = new URLSearchParams({
      "client-id": clientId,
      currency: "USD",
      intent: "capture",
      components: "buttons",
    });
    if (locale) params.set("locale", locale);
    script.src = `https://www.paypal.com/sdk/js?${params.toString()}`;
    script.async = true;
    script.onload = () => window.paypal ? resolve() : reject(new Error("PayPal checkout did not load."));
    script.onerror = () => reject(new Error("PayPal checkout could not load."));
    if (!existing) document.body.appendChild(script);
  });
  const cachedSdkLoad = sdkLoad.catch((error: unknown) => {
    paypalSdkLoad = null;
    throw error;
  });
  paypalSdkLoad = cachedSdkLoad;
  return cachedSdkLoad;
}

export default function PayPalCheckoutButton({
  createOrder,
  onApprove,
  onError,
  scrollContainerRef,
}: {
  createOrder: () => Promise<string>;
  onApprove: (data: PayPalButtonData) => Promise<void>;
  onError: (error: unknown) => void;
  scrollContainerRef?: RefObject<HTMLFormElement | null>;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbacksRef = useRef({createOrder, onApprove, onError});
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const createOrderInFlightRef = useRef<Promise<string> | null>(null);
  const approvalInFlightRef = useRef<Promise<void> | null>(null);
  const completedOrderRef = useRef<string | null>(null);
  const pendingAutoScrollRef = useRef(false);
  const autoScrollTimeoutRef = useRef<number | null>(null);
  const clientId = import.meta.env.VITE_PAYPAL_CLIENT_ID;

  useEffect(() => {
    callbacksRef.current = {createOrder, onApprove, onError};
  }, [createOrder, onApprove, onError]);

  useEffect(() => {
    if (!clientId || !containerRef.current) {
      setLoading(false);
      return;
    }

    let active = true;
    const container = containerRef.current;
    const scrollToCheckout = () => {
      const scrollContainer = scrollContainerRef?.current;
      if (scrollContainer) {
        scrollContainer.scrollTo({top: scrollContainer.scrollHeight, behavior: "smooth"});
      }
    };
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(() => {
      if (!pendingAutoScrollRef.current) return;
      pendingAutoScrollRef.current = false;
      if (autoScrollTimeoutRef.current !== null) {
        window.clearTimeout(autoScrollTimeoutRef.current);
        autoScrollTimeoutRef.current = null;
      }
      requestAnimationFrame(scrollToCheckout);
    });
    resizeObserver?.observe(container);
    void resolvePayPalLocale().then((locale) => loadPayPalSdk(clientId, locale)).then(() => {
      if (!active || !container || !window.paypal) return;
      setLoading(false);
      return window.paypal.Buttons({
        onClick: () => {
          pendingAutoScrollRef.current = true;
          requestAnimationFrame(scrollToCheckout);
          if (autoScrollTimeoutRef.current !== null) window.clearTimeout(autoScrollTimeoutRef.current);
          autoScrollTimeoutRef.current = window.setTimeout(() => {
            if (pendingAutoScrollRef.current) scrollToCheckout();
            pendingAutoScrollRef.current = false;
            autoScrollTimeoutRef.current = null;
          }, 1500);
        },
        createOrder: () => {
          if (createOrderInFlightRef.current) return createOrderInFlightRef.current;
          setProcessing(true);
          const pending = Promise.resolve().then(() => callbacksRef.current.createOrder());
          createOrderInFlightRef.current = pending;
          const clearPending = () => {
            if (createOrderInFlightRef.current === pending) createOrderInFlightRef.current = null;
            setProcessing(false);
          };
          void pending.then(clearPending, clearPending);
          return pending;
        },
        onApprove: (data) => {
          if (completedOrderRef.current === data.orderID) return Promise.resolve();
          if (approvalInFlightRef.current) return approvalInFlightRef.current;
          setProcessing(true);
          const pending = Promise.resolve().then(() => callbacksRef.current.onApprove(data)).then(() => {
            completedOrderRef.current = data.orderID;
          });
          approvalInFlightRef.current = pending;
          const clearPending = () => {
            if (approvalInFlightRef.current === pending) approvalInFlightRef.current = null;
            setProcessing(false);
          };
          void pending.then(clearPending, clearPending);
          return pending;
        },
        onError: (error) => callbacksRef.current.onError(error),
        style: {layout: "vertical", shape: "rect", label: "paypal", tagline: false},
      }).render(container);
    }).catch((error: unknown) => {
      if (active) {
        setLoading(false);
        onError(error);
      }
    });

    return () => {
      active = false;
      resizeObserver?.disconnect();
      if (autoScrollTimeoutRef.current !== null) window.clearTimeout(autoScrollTimeoutRef.current);
      autoScrollTimeoutRef.current = null;
      container.innerHTML = "";
    };
  }, [clientId, scrollContainerRef]);

  if (!clientId) return <p className="text-sm text-red-700">PayPal checkout is not configured yet.</p>;
  return <div aria-busy={processing}>
    {loading && <p className="mb-2 text-center text-xs text-slate-500">Loading secure PayPal checkout…</p>}
    {processing && <p className="mb-2 text-center text-xs text-slate-500" role="status">Processing your donation securely…</p>}
    <div ref={containerRef} className={processing ? "pointer-events-none opacity-60" : ""} />
  </div>;
}
