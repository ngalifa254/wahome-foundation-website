/*
 * Race registration prices, for the public site.
 *
 * The one price table lives in functions/src/racePricing.ts and is the figure
 * the server charges. This module re-exports it and adds the formatting the
 * pages need, so no component keeps a price of its own: a component that wrote
 * its own number could disagree with what PayPal actually charges.
 *
 * The functions module is pure data and pure functions with no imports, so it
 * bundles into the site cleanly.
 */
import {
  RACE_REGISTRATION_PRICING,
  getRaceTierPricing,
  type PaidRaceTier,
} from "../../functions/src/racePricing";
import {
  RACE_GROUP_CONFIG,
  groupDiscountPercent,
  priceGroup,
  type GroupCurrency,
} from "../../functions/src/raceGroupPricing";

export { RACE_REGISTRATION_PRICING, getRaceTierPricing };
export type { PaidRaceTier };

/*
 * The group rules and the group discount come from the same server module the
 * Cloud Functions use, so the subtotal, discount and total a visitor sees are
 * worked out by the very code that will charge them. The form never does this
 * arithmetic itself.
 */
export { RACE_GROUP_CONFIG, groupDiscountPercent, priceGroup };
export type { GroupCurrency };

/** A priced group, ready to show in the live summary. */
export interface GroupSummary {
  subtotal: number;
  discount: number;
  total: number;
  shares: number[];
}

/**
 * Prices a list of tiers for the rail the visitor has chosen.
 * Rows with no tier chosen yet are skipped, so the summary stays live
 * while the form is still being filled in.
 */
export function summariseGroup(tiers: string[], currency: GroupCurrency): GroupSummary {
  const priced = tiers.filter((tier) => Boolean(getRaceTierPricing(tier)));
  if (priced.length === 0) return { subtotal: 0, discount: 0, total: 0, shares: [] };
  return priceGroup(priced, currency);
}

/** Formats an amount in the currency of the chosen rail. */
export function formatGroupAmount(currency: GroupCurrency, amount: number): string {
  return currency === "USD" ? formatUsdAmount(amount) : formatKes(amount);
}

/** Every tier a participant can pay for, in the order the page lists them. */
export const PAID_RACE_TIERS: readonly PaidRaceTier[] = ["Regular", "VIP", "VVIP"];

/**
 * Formats a shilling figure the way the site writes it: "KES 1,000".
 * Always KES, never "KSh".
 */
export function formatKes(kes: number): string {
  return `KES ${kes.toLocaleString("en-KE")}`;
}

/** Formats a dollar figure as "USD 5". */
export function formatUsd(usd: number): string {
  return `USD ${usd.toLocaleString("en-US")}`;
}

/** Formats a dollar figure with cents, as a payment total: "USD 5.00". */
export function formatUsdAmount(usd: number): string {
  return `USD ${usd.toFixed(2)}`;
}

/**
 * Both prices for a tier, side by side: "KES 500 · USD 5".
 *
 * The two figures are alternatives, not a sum. A participant pays one or the
 * other depending on the rail they choose, and the two are never added.
 */
export function tierPriceLine(tier: string): string {
  const pricing = getRaceTierPricing(tier);
  if (!pricing) return "Free";
  return `${formatKes(pricing.kes)} · ${formatUsd(pricing.usd)}`;
}

/**
 * Both prices in their most compact form: "KES 500 / USD 5".
 *
 * For somewhere narrow, such as a select option, where "·" between the two
 * figures would be mistaken for a separator between list items.
 */
export function tierPriceShort(tier: string): string {
  const pricing = getRaceTierPricing(tier);
  if (!pricing) return "Free";
  return `${formatKes(pricing.kes)} / ${formatUsd(pricing.usd)}`;
}

/** The tier's PayPal price, or null for a tier that cannot be paid online. */
export function tierUsd(tier: string): number | null {
  return getRaceTierPricing(tier)?.usd ?? null;
}

/** The tier's M-Pesa price. Zero for beneficiary-school students. */
export function tierKes(tier: string): number {
  return getRaceTierPricing(tier)?.kes ?? 0;
}
