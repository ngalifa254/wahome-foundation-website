/*
 * The checks that run before a race payment is captured.
 *
 * These decide whether a PayPal order may still be captured against the thing
 * that created it. They are deliberately pure and separate from index.ts so
 * a test can prove that a stale order is refused *before* any capture call is
 * made: money must never be taken against a total that has since changed.
 *
 * A capture that arrives anyway is not ignored. The caller marks the subject
 * for reconciliation and leaves it to staff, which is why these functions
 * report a reason rather than a bare false.
 */

/** Why an order may not be captured. */
export type OrderRefusalReason =
  | "cancelled"
  | "released-order"
  | "unknown-order"
  | "amount-changed";

/** The stored fields these guards read, from a registration or a group. */
export interface RacePaymentSubjectFields {
  registrationStatus?: unknown;
  paymentStatus?: unknown;
  paypalOrderId?: unknown;
  abandonedPaypalOrderId?: unknown;
  paypalOrderAmountUsd?: unknown;
}

/** The outcome of the pre-capture checks. */
export interface OrderUsability {
  usable: boolean;
  reason?: OrderRefusalReason;
  message?: string;
}

const REFUSAL_MESSAGES: Record<OrderRefusalReason, string> = {
  "cancelled":
    "This registration has been cancelled, so its PayPal order can no " +
    "longer be paid. Contact the Foundation before paying again.",
  "released-order":
    "This PayPal order was released when the registration changed, so it " +
    "can no longer be paid. Start the payment again to get a current order.",
  "unknown-order":
    "The PayPal order does not match this race registration.",
  "amount-changed":
    "The amount for this registration changed after this PayPal order was " +
    "created. Start the payment again to pay the current total.",
};

/**
 * Decides whether a PayPal order may still be captured.
 *
 * Call this before asking PayPal to capture anything. Every refusal here
 * means no money has moved yet, which is the only safe moment to refuse.
 * @param {RacePaymentSubjectFields} subject The stored registration or group.
 * @param {string} orderId The order the browser is trying to capture.
 * @param {number} [expectedAmountUsd] The total the order must still be for.
 * @return {OrderUsability} Whether it may be captured, and why not.
 */
export function checkOrderUsable(
  subject: RacePaymentSubjectFields,
  orderId: string,
  expectedAmountUsd?: number,
): OrderUsability {
  const refuse = (reason: OrderRefusalReason): OrderUsability => ({
    usable: false,
    reason,
    message: REFUSAL_MESSAGES[reason],
  });

  if (subject.registrationStatus === "cancelled") return refuse("cancelled");

  const abandoned = typeof subject.abandonedPaypalOrderId === "string" ?
    subject.abandonedPaypalOrderId :
    "";
  if (abandoned && abandoned === orderId) return refuse("released-order");

  const current = typeof subject.paypalOrderId === "string" ?
    subject.paypalOrderId :
    "";
  if (!current || current !== orderId) return refuse("unknown-order");

  /*
   * A legacy registration has an order but no stored amount; those are
   * checked against the legacy figure elsewhere, so an absent stored amount
   * is not treated as a change here.
   */
  if (expectedAmountUsd !== undefined &&
    typeof subject.paypalOrderAmountUsd === "number" &&
    subject.paypalOrderAmountUsd !== expectedAmountUsd) {
    return refuse("amount-changed");
  }

  return {usable: true};
}

/**
 * Builds the fields that mark a subject as needing staff reconciliation.
 *
 * Used when money turns up for an order that should no longer have been
 * payable: an old total, or a cancelled group. The payment is never ignored
 * and never auto-confirmed, because either would lose it.
 * @param {string} captureId The PayPal capture that arrived.
 * @param {string} reason Why it could not be applied.
 * @param {number} [amount] The amount PayPal reported.
 * @param {string} [currency] The currency PayPal reported.
 * @return {object} The fields to store on the subject.
 */
export function reconciliationFields(
  captureId: string,
  reason: string,
  amount?: number,
  currency?: string,
) {
  return {
    paymentReconciliationRequired: true,
    paymentReconciliationReason: reason,
    paymentReconciliationCaptureId: captureId,
    paymentReconciliationAmount: typeof amount === "number" ? amount : null,
    paymentReconciliationCurrency: currency ?? null,
  };
}
