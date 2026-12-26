import {useState} from "react";
import {httpsCallable} from "firebase/functions";
import {functions} from "@/lib/firebase";

/*
 * The fake PayPal checkout window, for local testing only.
 *
 * It stands where PayPal's own hosted window would, and does the two
 * things that window does: it tells our server an order was approved,
 * and it hands back the order id. Everything after that — capture,
 * amount verification, confirmation — is our real code.
 *
 * Each button is a way a real payment can end. The outcome is recorded
 * against the order on the server first, so the fake PayPal behind our
 * capture call behaves accordingly; only then does the approval run.
 *
 * Deliberately ugly. It must never be mistaken for the real thing.
 */

type FakeOutcome = "pay" | "cancel" | "decline" | "wrong_amount" |
  "lost_connection";

interface Choice {
  outcome: FakeOutcome;
  label: string;
  hint: string;
  /** Whether pressing it should go on to approve, as PayPal would. */
  approves: boolean;
  tone: "pay" | "quiet" | "bad";
}

const CHOICES: Choice[] = [
  {
    outcome: "pay",
    label: "Pay",
    hint: "Approve and pay the full amount.",
    approves: true,
    tone: "pay",
  },
  {
    outcome: "cancel",
    label: "Cancel",
    hint: "Close without paying. Your place stays saved.",
    approves: false,
    tone: "quiet",
  },
  {
    outcome: "decline",
    label: "Payment declined",
    hint: "The card or account is refused. No money moves.",
    approves: true,
    tone: "bad",
  },
  {
    outcome: "wrong_amount",
    label: "Wrong amount",
    hint: "PayPal takes a different figure than the one asked for.",
    approves: true,
    tone: "bad",
  },
  {
    outcome: "lost_connection",
    label: "Pay but lose connection",
    hint: "The money is taken, but the reply never arrives.",
    approves: true,
    tone: "bad",
  },
];

export default function FakePayPalWindow({
  createOrder,
  onApprove,
  onError,
}: {
  createOrder: () => Promise<string>;
  onApprove: (data: {orderID: string}) => Promise<void>;
  onError: (error: unknown) => void;
}) {
  const [orderId, setOrderId] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");

  const openCheckout = async () => {
    setBusy("opening");
    setNote("");
    try {
      const id = await createOrder();
      setOrderId(id);
      const describe = httpsCallable<
        {orderId: string},
        {amount: string; currency: string}
      >(functions, "fakePayPalDecide");
      const {data} = await describe({orderId: id});
      setAmount(`${data.currency} ${data.amount}`);
    } catch (cause) {
      onError(cause);
    } finally {
      setBusy("");
    }
  };

  const choose = async (choice: Choice) => {
    setBusy(choice.outcome);
    setNote("");
    try {
      // Tell the fake PayPal what to do when our capture call reaches it.
      const decide = httpsCallable<
        {orderId: string; outcome: FakeOutcome},
        unknown
      >(functions, "fakePayPalDecide");
      await decide({orderId, outcome: choice.outcome});

      if (!choice.approves) {
        // PayPal's own window simply closes on cancel, and our code never
        // hears about it. The order stays open and can be paid later.
        setOrderId("");
        setNote("Payment cancelled. Nothing was charged and your " +
          "registration is still saved — you can pay again.");
        return;
      }
      await onApprove({orderID: orderId});
    } catch (cause) {
      onError(cause);
    } finally {
      setBusy("");
    }
  };

  if (!orderId) {
    return <div className="fake-paypal">
      <p className="fake-paypal-banner">FAKE PAYPAL — TEST ONLY</p>
      <p className="fake-paypal-note">
        No money can move. This stands in for PayPal on this machine only.
      </p>
      {note && <p className="fake-paypal-result" role="status">{note}</p>}
      <button
        type="button"
        onClick={() => void openCheckout()}
        disabled={busy !== ""}
        className="fake-paypal-open"
      >
        {busy ? "Opening…" : "Open fake PayPal checkout"}
      </button>
    </div>;
  }

  return <div className="fake-paypal" role="group"
    aria-label="Fake PayPal checkout, test only">
    <p className="fake-paypal-banner">FAKE PAYPAL — TEST ONLY</p>
    <dl className="fake-paypal-order">
      <div><dt>Amount</dt><dd>{amount || "—"}</dd></div>
      <div><dt>Order</dt><dd>{orderId}</dd></div>
    </dl>
    <p className="fake-paypal-note">Choose how this payment ends:</p>
    <div className="fake-paypal-choices">
      {CHOICES.map((choice) => (
        <button
          key={choice.outcome}
          type="button"
          onClick={() => void choose(choice)}
          disabled={busy !== ""}
          data-tone={choice.tone}
          className="fake-paypal-choice"
        >
          <span className="fake-paypal-choice-label">
            {busy === choice.outcome ? "Working…" : choice.label}
          </span>
          <span className="fake-paypal-choice-hint">{choice.hint}</span>
        </button>
      ))}
    </div>
  </div>;
}
