import {useEffect, useRef, useState, type RefObject} from "react";
import FakePayPalWindow from "./FakePayPalWindow";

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

function loadPayPalSdk(clientId: string): Promise<void> {
  if (window.paypal) return Promise.resolve();
  if (paypalSdkLoad) return paypalSdkLoad;

  const sdkLoad = new Promise<void>((resolve, reject) => {
    const existing = document.getElementById("paypal-checkout-sdk") as HTMLScriptElement | null;
    existing?.remove();
    const script = document.createElement("script");
    script.id = "paypal-checkout-sdk";
    script.src = `https://www.paypal.com/sdk/js?client-id=${encodeURIComponent(clientId)}&currency=USD&intent=capture&components=buttons`;
    script.async = true;
    script.onload = () => window.paypal ? resolve() : reject(new Error("PayPal checkout did not load."));
    script.onerror = () => reject(new Error("PayPal checkout could not load."));
    document.body.appendChild(script);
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
  /*
   * The local fake stands in for PayPal's hosted window. import.meta.env.DEV
   * is false in every production build, so this branch is not merely unused
   * there — it is compiled out, and the fake window never ships.
   */
  const useFakePayPal = import.meta.env.DEV &&
    import.meta.env.VITE_FAKE_PAYPAL === "enabled";

  useEffect(() => {
    callbacksRef.current = {createOrder, onApprove, onError};
  }, [createOrder, onApprove, onError]);

  useEffect(() => {
    if (useFakePayPal) return;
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
    void loadPayPalSdk(clientId).then(() => {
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
  }, [clientId, scrollContainerRef, useFakePayPal]);

  if (useFakePayPal) {
    return <FakePayPalWindow createOrder={createOrder} onApprove={onApprove} onError={onError} />;
  }
  if (!clientId) return <p className="text-sm text-red-700">PayPal checkout is not configured yet.</p>;
  return <div aria-busy={processing}>
    {loading && <p className="mb-2 text-center text-xs text-slate-500">Loading secure PayPal checkout…</p>}
    {processing && <p className="mb-2 text-center text-xs text-slate-500" role="status">Processing your donation securely…</p>}
    <div ref={containerRef} className={processing ? "pointer-events-none opacity-60" : ""} />
  </div>;
}
