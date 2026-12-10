import {useState} from "react";
import {httpsCallable} from "firebase/functions";
import {functions} from "../../lib/firebase";
import PayPalCheckoutButton from "./PayPalCheckoutButton";

interface StartRacePayPalOrderResponse {
  orderId: string;
  amountUsd: number;
  paymentStatus: "pending";
}

interface CaptureRacePayPalOrderResponse {
  paymentStatus: "verified";
  paymentReceipt: string;
}

const CHECKOUT_FAILED_MESSAGE = "We could not complete the PayPal payment. You can try again, or pay by M-Pesa Paybill.";

/**
 * PayPal / card checkout for a saved race registration. The server sets the price from the
 * registration's package, so the browser only sends the registration reference and the PayPal order ID.
 */
export default function RacePayPalCheckout({
  registrationId,
  amountUsd,
  onPaid,
}: {
  registrationId: string;
  amountUsd: number;
  onPaid: (receipt: string) => void;
}) {
  const [error, setError] = useState("");

  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold text-[#1F3A52]">Pay USD {amountUsd.toFixed(2)} with PayPal or card</p>
      {error && <p role="alert" className="text-sm text-[#A33C35]">{error}</p>}
      <PayPalCheckoutButton
        processingLabel="Processing your payment securely…"
        createOrder={async () => {
          setError("");
          if (!functions) throw new Error("Payments are unavailable right now.");
          try {
            const start = httpsCallable<{registrationId: string}, StartRacePayPalOrderResponse>(functions, "startRacePayPalOrder");
            const {data} = await start({registrationId});
            return data.orderId;
          } catch (cause) {
            console.error("Could not start the race PayPal order", cause);
            setError(CHECKOUT_FAILED_MESSAGE);
            throw cause;
          }
        }}
        onApprove={async ({orderID}) => {
          if (!functions) throw new Error("Payments are unavailable right now.");
          try {
            const capture = httpsCallable<{registrationId: string; orderId: string}, CaptureRacePayPalOrderResponse>(functions, "captureRacePayPalOrder");
            const {data} = await capture({registrationId, orderId: orderID});
            if (data.paymentStatus === "verified") onPaid(data.paymentReceipt);
          } catch (cause) {
            console.error("Could not confirm the race PayPal payment", cause);
            setError(CHECKOUT_FAILED_MESSAGE);
            throw cause;
          }
        }}
        onError={(cause) => {
          console.error("PayPal race checkout error", cause);
          setError(CHECKOUT_FAILED_MESSAGE);
        }}
      />
    </div>
  );
}
