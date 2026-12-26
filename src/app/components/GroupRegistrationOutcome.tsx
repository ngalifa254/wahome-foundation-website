import { useState } from "react";
import { CheckCircle2, Copy, Printer } from "lucide-react";
import PayPalCheckoutButton from "./PayPalCheckoutButton";
import { MPESA_PAYBILL } from "../../lib/mpesa";
import { FOUNDATION_CONTACT_EMAIL } from "../../lib/contact";
import { formatGroupAmount, groupDiscountPercent } from "../../lib/racePricing";
import type { GroupConfirmation } from "../RegistrationForm";

/*
 * What a group contact sees once their group is saved.
 *
 * This screen is the receipt. No email has necessarily been sent, so it never
 * says to check an inbox: everything the contact needs to pay and to be
 * matched later is on the page, and can be copied or printed.
 *
 * The Paybill account number is the same for every payer, which is why the
 * contact is asked to send their M-Pesa code and group reference in: without
 * them, staff have only an amount and a phone number to go on.
 */
export default function GroupRegistrationOutcome({
  confirmation,
  onDone,
  onCreateOrder,
  onApproveOrder,
  paymentError,
  onPaymentError,
}: {
  confirmation: GroupConfirmation;
  onDone: () => void;
  onCreateOrder?: () => Promise<string>;
  onApproveOrder?: (data: { orderID: string }) => Promise<void>;
  paymentError?: string;
  onPaymentError?: (error: unknown) => void;
}) {
  const [copied, setCopied] = useState(false);
  const paid = confirmation.paymentStatus === "verified";
  const isMpesa = confirmation.paymentMethod === "mpesa";
  const money = (amount: number) => formatGroupAmount(confirmation.currency, amount);

  const plainTextDetails = [
    "Miles for Minds Run 2027 — group registration",
    confirmation.groupName ? `Group: ${confirmation.groupName}` : "",
    `Reference: ${confirmation.groupReference}`,
    `Contact: ${confirmation.contactName}`,
    `Participants: ${confirmation.participants.length}`,
    "",
    "Participants:",
    ...confirmation.participants.map(
      (participant, index) => `${index + 1}. ${participant.name} — ${participant.category}, ${participant.tier}`,
    ),
    "",
    `Subtotal: ${money(confirmation.subtotal)}`,
    `Group discount (${groupDiscountPercent()}%): -${money(confirmation.discount)}`,
    `Total: ${money(confirmation.total)}`,
    `Payment: ${paid ? "Confirmed" : "Pending"}`,
    confirmation.paymentReceipt ? `Receipt: ${confirmation.paymentReceipt}` : "",
    ...(!paid && isMpesa ? [
      "",
      "How to pay by M-Pesa:",
      "1. Open M-Pesa and choose Lipa na M-Pesa.",
      "2. Select Pay Bill.",
      `3. Business Number: ${MPESA_PAYBILL.businessNumber}`,
      `4. Account Number: ${MPESA_PAYBILL.accountNumber}`,
      `5. Enter ${money(confirmation.total)} and complete payment with your PIN.`,
      "",
      `After paying, send your M-Pesa confirmation code and this group reference (${confirmation.groupReference}) to ${FOUNDATION_CONTACT_EMAIL} so the Foundation can match your payment.`,
    ] : []),
  ].filter((line) => line !== "").join("\n");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(plainTextDetails);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 4000);
    } catch {
      setCopied(false);
    }
  };

  /*
   * An unpaid M-Pesa group is here to pay, so the money comes first: the
   * amount, then the Paybill steps, then who is in the group and how the
   * price was reached. A paid group has nothing to do, so its receipt reads
   * in the ordinary order.
   */
  const awaitingMpesa = !paid && isMpesa;
  const awaitingPayPal = !paid && !isMpesa;
  const canPayHere = awaitingPayPal && Boolean(onCreateOrder && onApproveOrder);

  const paymentBlock = <section className="run-payment-instructions" aria-labelledby="group-payment-heading">
    <h3 id="group-payment-heading">{paid ? "Payment" : awaitingMpesa ? `Pay ${money(confirmation.total)} by M-Pesa` : `Pay ${money(confirmation.total)} by PayPal or card`}</h3>
    {!paid && <p className="run-payment-amount">{money(confirmation.total)}</p>}

    {paid ? <>
      <p className="run-group-body">Every place in this group is paid and confirmed. No further payment is needed.</p>
      {confirmation.paymentReceipt && <p className="run-payment-pending">Receipt: <strong>{confirmation.paymentReceipt}</strong>. Keep this with your group reference.</p>}
    </> : canPayHere ? <>
      <p className="run-group-body">Charged once, in US dollars, for the whole group. Every place is confirmed as soon as the payment clears.</p>
      {paymentError && <p role="alert" className="run-payment-error">{paymentError}</p>}
      <PayPalCheckoutButton createOrder={onCreateOrder!} onApprove={onApproveOrder!} onError={onPaymentError ?? (() => {})} />
      <p className="run-payment-pending">The group stays pending until this payment is confirmed. Keep reference <strong>{confirmation.groupReference}</strong> for your records.</p>
    </> : awaitingMpesa ? <>
      <ol className="run-payment-steps">
        <li>Open M-Pesa and choose <strong>Lipa na M-Pesa</strong>.</li>
        <li>Select <strong>Pay Bill</strong>.</li>
        <li>Business Number: <strong>{MPESA_PAYBILL.businessNumber}</strong></li>
        <li>Account Number: <strong>{MPESA_PAYBILL.accountNumber}</strong></li>
        <li>Enter <strong>{money(confirmation.total)}</strong> and complete payment with your PIN.</li>
      </ol>
      <p className="run-group-body">
        The account number is the same for everyone, so once you have paid please send your
        {" "}<strong>M-Pesa confirmation code</strong> and your group reference{" "}
        <strong>{confirmation.groupReference}</strong> to{" "}
        <a href={`mailto:${FOUNDATION_CONTACT_EMAIL}?subject=${encodeURIComponent(`M-Pesa payment for ${confirmation.groupReference}`)}`}>{FOUNDATION_CONTACT_EMAIL}</a>{" "}
        so the Foundation can match your payment to your group.
      </p>
      <p className="run-payment-pending">The group stays pending until the Foundation confirms payment. Keep this reference for your records.</p>
    </> : <>
      <p className="run-group-body">To pay {money(confirmation.total)} by PayPal or card, open the registration form again with this reference to hand, or contact the Foundation and quote it.</p>
      <p className="run-payment-pending">The group stays pending until payment is confirmed. Keep this reference for your records.</p>
    </>}
  </section>;

  const detailsBlock = <section className="run-payment-instructions" aria-labelledby="group-participants-heading">
    <h3 id="group-participants-heading">Participants ({confirmation.participants.length})</h3>
    <ol className="run-group-participants">
      {confirmation.participants.map((participant, index) => (
        <li key={`${participant.name}-${index}`}>
          <strong>{participant.name}</strong> — {participant.category}, {participant.tier}
        </li>
      ))}
    </ol>

    <h3 className="run-group-subheading">Price breakdown</h3>
    <dl className="run-group-totals">
      <div><dt>Subtotal</dt><dd>{money(confirmation.subtotal)}</dd></div>
      <div><dt>Group discount ({groupDiscountPercent()}%)</dt><dd>−{money(confirmation.discount)}</dd></div>
      <div className="run-group-total-row"><dt>Total</dt><dd>{money(confirmation.total)}</dd></div>
      <div><dt>Status</dt><dd>{paid ? "Confirmed" : "Pending"}</dd></div>
    </dl>
  </section>;

  return <div className="run-group-outcome">
    <div className="run-confirmation-heading">
      <CheckCircle2 size={25} aria-hidden="true" />
      <div>
        <span className="eyebrow">Group registration received</span>
        <h2 tabIndex={-1}>{paid ? "Your group is paid and confirmed" : "Registration received – payment pending"}</h2>
        <p>
          {confirmation.groupName ? <>{confirmation.groupName} — </> : null}
          Reference: <strong>{confirmation.groupReference}</strong>
        </p>
      </div>
    </div>

    {paid ? <>{detailsBlock}{paymentBlock}</> : <>{paymentBlock}{detailsBlock}</>}

    <div className="run-group-actions">
      <button type="button" className="run-group-action" onClick={() => void handleCopy()}>
        <Copy size={15} aria-hidden="true" />
        {copied ? "Details copied" : "Copy details"}
      </button>
      <button type="button" className="run-group-action" onClick={() => window.print()}>
        <Printer size={15} aria-hidden="true" />
        Print
      </button>
      <button type="button" className="run-confirmation-dismiss" onClick={onDone}>Back to event page</button>
    </div>
    <p aria-live="polite" className="sr-only">{copied ? "Group details copied to the clipboard." : ""}</p>
  </div>;
}
