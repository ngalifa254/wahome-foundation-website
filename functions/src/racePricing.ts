export const RACE_REGISTRATION_PRICING = {
  Regular: {kes: 500, usd: 4},
  VIP: {kes: 1000, usd: 8},
  VVIP: {kes: 1500, usd: 12},
} as const;

export type PaidRaceTier = keyof typeof RACE_REGISTRATION_PRICING;

export interface RacePayPalCapture {
  id?: string;
  status?: string;
  reference_id?: string;
  custom_id?: string;
  amount?: {currency_code?: string; value?: string};
  supplementary_data?: {related_ids?: {order_id?: string}};
}

export interface RacePayPalOrderInput {
  amount: string;
  currency: "USD";
  reference: string;
  description: string;
}

export function getRaceTierPricing(tier: unknown) {
  if (typeof tier !== "string" || !Object.prototype.hasOwnProperty.call(RACE_REGISTRATION_PRICING, tier)) return null;
  return RACE_REGISTRATION_PRICING[tier as PaidRaceTier];
}

export function formatRaceUsdPrice(amount: number): string {
  return amount.toFixed(2);
}

/** Build the PayPal request exclusively from the stored registration tier. */
export async function createRaceOrderForRegistration<T>(
  registration: {registrationTier?: unknown},
  registrationId: string,
  createOrder: (input: RacePayPalOrderInput) => Promise<T>,
): Promise<{order: T; amountUsd: number}> {
  const pricing = getRaceTierPricing(registration.registrationTier);
  if (!pricing) throw new Error("This registration package is not eligible for PayPal checkout.");
  const order = await createOrder({
    amount: formatRaceUsdPrice(pricing.usd),
    currency: "USD",
    reference: registrationId,
    description: "Miles for Minds Run 2027 registration",
  });
  return {order, amountUsd: pricing.usd};
}

export function isMatchingRaceCapture(
  tier: unknown,
  capture: RacePayPalCapture,
  registrationId: string,
  orderId?: string,
): boolean {
  const pricing = getRaceTierPricing(tier);
  const referenceMatches = capture.reference_id === registrationId || capture.custom_id === registrationId || Boolean(
    orderId && capture.supplementary_data?.related_ids?.order_id === orderId,
  );
  return Boolean(pricing && capture.status === "COMPLETED" &&
    capture.amount?.currency_code === "USD" &&
    Number(capture.amount?.value).toFixed(2) === formatRaceUsdPrice(pricing.usd) &&
    referenceMatches);
}

/** Capture through an injectable PayPal client and return fields only on a match. */
export async function verifyRacePayment(
  tier: unknown,
  registrationId: string,
  orderId: string,
  captureWithPayPal: (input: RacePayPalOrderInput) => Promise<RacePayPalCapture | null>,
): Promise<{capture: RacePayPalCapture; paymentFields: {feeKes: number; feeUsd: number}}> {
  const pricing = getRaceTierPricing(tier);
  if (!pricing) throw new Error("This registration package is not eligible for PayPal checkout.");
  const capture = await captureWithPayPal({
    amount: formatRaceUsdPrice(pricing.usd),
    currency: "USD",
    reference: registrationId,
    description: "Miles for Minds Run 2027 registration",
  });
  if (!capture || !isMatchingRaceCapture(tier, capture, registrationId, orderId)) {
    throw new Error("PayPal payment amount or currency did not match this registration package.");
  }
  return {capture, paymentFields: verifiedRacePaymentFields(tier, capture.amount!.value!)};
}

export function verifiedRacePaymentFields(tier: unknown, capturedAmount: string) {
  const pricing = getRaceTierPricing(tier);
  if (!pricing) throw new Error("This registration package is not eligible for PayPal checkout.");
  return {
    feeKes: pricing.kes,
    feeUsd: Number(capturedAmount),
  };
}
