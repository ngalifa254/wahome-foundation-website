export const RACE_REGISTRATION_PRICING = {
  Regular: {kes: 500, usd: 5},
  VIP: {kes: 1000, usd: 10},
  VVIP: {kes: 1500, usd: 15},
} as const;

export type PaidRaceTier = keyof typeof RACE_REGISTRATION_PRICING;

export interface RacePayPalCapture {
  id?: string;
  status?: string;
  reference_id?: string;
  custom_id?: string;
  amount?: {currency_code?: string; value?: string};
  supplementary_data?: {related_ids?: {order_id?: string}};
  /**
   * The payer's PayPal email. It travels on the order, not the capture, so the
   * caller copies it across before handing the capture to verifyRacePayment.
   * Never part of the match decision: it is stored so staff can trace a refund
   * or a dispute back to the payer.
   */
  payer_email?: string;
}

export interface RacePayPalOrderInput {
  amount: string;
  currency: "USD";
  reference: string;
  description: string;
}

const NOT_ELIGIBLE_MESSAGE =
  "This registration package is not eligible for PayPal checkout.";

/**
 * The USD amount main used for every race PayPal order, whatever the tier.
 */
export const LEGACY_RACE_ORDER_USD = "8.00";

/**
 * Looks up the paid price for a registration tier.
 * @param {unknown} tier The registration tier stored on the record.
 * @return {object|null} The price with kes and usd, or null when the tier
 *   is not a paid package.
 */
export function getRaceTierPricing(tier: unknown) {
  const hasPrice = typeof tier === "string" &&
    Object.prototype.hasOwnProperty.call(RACE_REGISTRATION_PRICING, tier);
  if (!hasPrice) return null;
  return RACE_REGISTRATION_PRICING[tier as PaidRaceTier];
}

/**
 * Formats a USD amount with two decimal places, as PayPal expects.
 * @param {number} amount The amount in US dollars.
 * @return {string} The formatted amount.
 */
export function formatRaceUsdPrice(amount: number): string {
  return amount.toFixed(2);
}

/**
 * Builds the PayPal request exclusively from the stored registration tier.
 * @param {object} registration The stored registration; reads registrationTier.
 * @param {string} registrationId The registration document id.
 * @param {Function} createOrder Creates the PayPal order.
 * @return {Promise<{order: T, amountUsd: number}>} The order and its amount.
 */
export async function createRaceOrderForRegistration<T>(
  registration: {registrationTier?: unknown},
  registrationId: string,
  createOrder: (input: RacePayPalOrderInput) => Promise<T>,
): Promise<{order: T; amountUsd: number}> {
  const pricing = getRaceTierPricing(registration.registrationTier);
  if (!pricing) throw new Error(NOT_ELIGIBLE_MESSAGE);
  const order = await createOrder({
    amount: formatRaceUsdPrice(pricing.usd),
    currency: "USD",
    reference: registrationId,
    description: "Miles for Minds Run 2027 registration",
  });
  return {order, amountUsd: pricing.usd};
}

/**
 * Tells whether a stored race registration has a PayPal order that main
 * created before paypalOrderAmountUsd existed.
 * @param {object} registration The stored registration fields.
 * @return {boolean} True for a legacy order, false otherwise.
 */
export function isLegacyRaceOrder(registration: {
  paypalOrderId?: unknown;
  paypalOrderAmountUsd?: unknown;
}): boolean {
  return typeof registration.paypalOrderId === "string" &&
    registration.paypalOrderId.length > 0 &&
    typeof registration.paypalOrderAmountUsd !== "number";
}

/**
 * Whether a PayPal order has taken any money.
 *
 * True when PayPal reports the order COMPLETED, or when any purchase unit
 * carries a capture. An order that has taken money must never be discarded:
 * releasing it would lose the only link between that payment and the
 * registration, so a caller has to send the admin to reconciliation instead.
 *
 * Structurally typed, so this module keeps its promise of having no imports.
 * @param {object} order The order as PayPal returned it.
 * @return {boolean} True when the order has a capture or is completed.
 */
export function paypalOrderHasPayment(order: {
  status?: string;
  purchase_units?: Array<{payments?: {captures?: unknown[]}} | undefined>;
} | null | undefined): boolean {
  if (!order) return false;
  const status = typeof order.status === "string" ?
    order.status.toUpperCase() :
    "";
  if (status === "COMPLETED") return true;
  return (order.purchase_units ?? []).some(
    (unit) => (unit?.payments?.captures?.length ?? 0) > 0,
  );
}

/**
 * Returns the USD amount a capture of this registration's order must equal.
 * Legacy orders were all created at 8.00; newer orders use the tier price.
 * @param {object} registration The stored registration fields.
 * @return {string} The expected amount with two decimal places.
 */
export function expectedRaceCaptureUsd(registration: {
  registrationTier?: unknown;
  paypalOrderId?: unknown;
  paypalOrderAmountUsd?: unknown;
}): string {
  if (isLegacyRaceOrder(registration)) return LEGACY_RACE_ORDER_USD;
  const pricing = getRaceTierPricing(registration.registrationTier);
  return formatRaceUsdPrice(pricing ? pricing.usd : 0);
}

/**
 * Checks that a PayPal capture matches the registration's tier and identity.
 * @param {unknown} tier The registration tier stored on the record.
 * @param {RacePayPalCapture} capture The capture returned by PayPal.
 * @param {string} registrationId The registration document id.
 * @param {string} [orderId] The PayPal order id, if known.
 * @param {string} [expectedUsd] The amount the capture must equal; defaults
 *   to the tier price.
 * @return {boolean} True when the capture is completed, in USD, for the
 *   right amount and refers to this registration.
 */
export function isMatchingRaceCapture(
  tier: unknown,
  capture: RacePayPalCapture,
  registrationId: string,
  orderId?: string,
  expectedUsd?: string,
): boolean {
  const pricing = getRaceTierPricing(tier);
  const relatedOrderId = capture.supplementary_data?.related_ids?.order_id;
  const referenceMatches = capture.reference_id === registrationId ||
    capture.custom_id === registrationId ||
    Boolean(orderId && relatedOrderId === orderId);
  const expected = expectedUsd ??
    formatRaceUsdPrice(pricing ? pricing.usd : 0);
  const amountMatches = Number(capture.amount?.value).toFixed(2) === expected;
  return Boolean(pricing && capture.status === "COMPLETED" &&
    capture.amount?.currency_code === "USD" &&
    amountMatches &&
    referenceMatches);
}

/**
 * Captures a payment through an injectable PayPal client and returns the
 * payment fields only when the capture matches.
 * @param {unknown} tier The registration tier stored on the record.
 * @param {string} registrationId The registration document id.
 * @param {string} orderId The PayPal order id.
 * @param {Function} captureWithPayPal Captures the order with PayPal.
 * @param {string} [expectedUsd] The amount the capture must equal; defaults
 *   to the tier price.
 * @return {Promise<object>} The capture, the verified payment fields, and the
 *   payer's email when PayPal supplied one.
 */
export async function verifyRacePayment(
  tier: unknown,
  registrationId: string,
  orderId: string,
  captureWithPayPal: (
    input: RacePayPalOrderInput,
  ) => Promise<RacePayPalCapture | null>,
  expectedUsd?: string,
): Promise<{
  capture: RacePayPalCapture;
  paymentFields: {feeKes: number; feeUsd: number};
  payerEmail: string | null;
}> {
  const pricing = getRaceTierPricing(tier);
  if (!pricing) throw new Error(NOT_ELIGIBLE_MESSAGE);
  const expected = expectedUsd ?? formatRaceUsdPrice(pricing.usd);
  const capture = await captureWithPayPal({
    amount: expected,
    currency: "USD",
    reference: registrationId,
    description: "Miles for Minds Run 2027 registration",
  });
  if (!capture ||
    !isMatchingRaceCapture(tier, capture, registrationId, orderId, expected)) {
    throw new Error(
      "PayPal payment amount or currency did not match " +
      "this registration package.",
    );
  }
  return {
    capture,
    paymentFields: verifiedRacePaymentFields(tier, capture.amount!.value!),
    payerEmail: typeof capture.payer_email === "string" && capture.payer_email ?
      capture.payer_email :
      null,
  };
}

/**
 * Builds the fee fields stored on a verified paid registration.
 * @param {unknown} tier The registration tier stored on the record.
 * @param {string} capturedAmount The USD amount PayPal captured.
 * @return {{feeKes: number, feeUsd: number}} The stored fee fields.
 */
export function verifiedRacePaymentFields(
  tier: unknown,
  capturedAmount: string,
) {
  const pricing = getRaceTierPricing(tier);
  if (!pricing) throw new Error(NOT_ELIGIBLE_MESSAGE);
  return {
    feeKes: pricing.kes,
    feeUsd: Number(capturedAmount),
  };
}
