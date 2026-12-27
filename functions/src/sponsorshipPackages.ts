/*
 * The sponsorship packages for Miles for Minds, and the only place their
 * prices live.
 *
 * This is the sponsorship counterpart of racePricing.ts: the public form, the
 * Cloud Function that stores an enquiry and the admin dashboard all read this
 * one list, so a card, a stored pledge and an exported row can never disagree
 * about what a package is called or what it costs. The browser sends a package
 * id and nothing else about the money; the server looks the amount up here.
 *
 * Pure data and pure functions with no imports, so it bundles into the site
 * cleanly, exactly as the race pricing table does.
 */

/** How often a sponsor means to give. */
export type SponsorshipRecurrence = "one_time" | "every_year";

export interface SponsorshipPackage {
  /** Stored on the enquiry; never shown to a visitor. */
  id: string;
  name: string;
  /**
   * The price in US dollars, or null for a package with no fixed amount.
   * A null amount is not zero: nothing has been pledged yet, and the figure
   * must never be shown or exported as money.
   */
  amountUsd: number | null;
  /** The benefits, in the words the public form shows. */
  description: string;
  /** Only one sponsor may hold this package. */
  exclusive: boolean;
  /**
   * Whether the visitor is asked to choose between giving this year only and
   * giving every year. False for a one-time commitment and for the packages
   * that carry no amount, where the question would mean nothing.
   */
  recurrenceApplies: boolean;
  /** Shown instead of the benefit text on the Title Sponsor panel. */
  rights?: string;
  /** The race editions a Title Sponsor's naming rights would cover. */
  editions?: string;
  /** The commitment line under the Title Sponsor price. */
  commitment?: string;
  /** Shown on the card itself, where a package is not granted on submission. */
  caveat?: string;
}

/**
 * Every package a visitor may choose, in the order the form lists them.
 *
 * Title Sponsor comes first and fills the row: it is the exclusive package,
 * and the form says plainly that choosing it is a request, not a claim on the
 * naming rights.
 */
export const SPONSORSHIP_PACKAGES: readonly SponsorshipPackage[] = [
  {
    id: "title",
    name: "Title Sponsor",
    amountUsd: 5000,
    commitment: "One-time commitment",
    rights: "Exclusive naming rights",
    editions: "2027 + 2028 race editions",
    description: "Premier logo placement on race T-shirts, banners and " +
      "digital materials. Featured website and social recognition. Race-day " +
      "acknowledgments and sponsor activation.",
    caveat: "Subject to confirmation.",
    exclusive: true,
    recurrenceApplies: false,
  },
  {
    id: "gold",
    name: "Gold Partner",
    amountUsd: 2000,
    description: "Large logo on race T-shirts, banners and digital " +
      "materials. Featured social recognition; race-day acknowledgments and " +
      "activation.",
    exclusive: false,
    recurrenceApplies: true,
  },
  {
    id: "silver",
    name: "Silver Partner",
    amountUsd: 1000,
    description: "Logo on race T-shirts and selected race materials. " +
      "Website, social and race-day recognition.",
    exclusive: false,
    recurrenceApplies: true,
  },
  {
    id: "water_station",
    name: "Water Station Partner",
    amountUsd: 500,
    description: "Branded signage at a designated water station, subject to " +
      "availability. Website and social recognition.",
    exclusive: false,
    recurrenceApplies: true,
  },
  {
    id: "community",
    name: "Community Partner",
    amountUsd: 200,
    description: "Name listed on event website and shared supporter " +
      "acknowledgment.",
    exclusive: false,
    recurrenceApplies: true,
  },
  {
    id: "in_kind",
    name: "In-kind contribution",
    amountUsd: null,
    description: "Offer goods or services instead of money.",
    exclusive: false,
    recurrenceApplies: false,
  },
  {
    id: "undecided",
    name: "Not sure yet",
    amountUsd: null,
    description: "Please contact me to talk about the options.",
    exclusive: false,
    recurrenceApplies: false,
  },
];

/** The heading, standfirst and small print the package list is shown under. */
export const SPONSORSHIP_COPY = {
  heading: "Your brand. A child\u2019s future.",
  intro: "Support children\u2019s education through the Thomas D.K. Wahome " +
    "Scholarship Program.",
  smallPrint: "Printed logo placement subject to production deadlines. " +
    "Water-station signage subject to availability.",
} as const;

/**
 * Looks up a package by the id the browser sent.
 * @param {unknown} id The package id from the request.
 * @return {SponsorshipPackage | null} The package, or null when the id is not
 *   one this event offers.
 */
export function getSponsorshipPackage(id: unknown): SponsorshipPackage | null {
  if (typeof id !== "string") return null;
  return SPONSORSHIP_PACKAGES.find((item) => item.id === id) ?? null;
}

/**
 * Whether a package asks the visitor how often they mean to give.
 * @param {unknown} id The package id.
 * @return {boolean} True when the yearly question applies.
 */
export function packageTakesRecurrence(id: unknown): boolean {
  return getSponsorshipPackage(id)?.recurrenceApplies === true;
}

/**
 * Builds the pledge fields stored on a sponsor enquiry.
 *
 * The amount comes from the package and only from the package, so an amount
 * typed into a request body is ignored rather than trusted. A package with no
 * fixed figure stores null, never zero: zero would read as a pledge of
 * nothing, and null reads as "no figure yet", which is the truth.
 *
 * The recurrence is forced to a one-time commitment wherever the form does not
 * ask the question, so a crafted request cannot record a Title Sponsor or an
 * in-kind offer as a yearly pledge.
 * @param {unknown} id The package id the visitor chose.
 * @param {unknown} recurrence The recurrence the browser sent.
 * @return {object} The package id and name, the pledged amount with its
 *   currency, and the normalised recurrence.
 */
export function sponsorshipPledgeFields(id: unknown, recurrence: unknown): {
  packageId: string;
  packageName: string;
  pledgedAmountUsd: number | null;
  pledgeCurrency: "USD" | null;
  recurrence: SponsorshipRecurrence;
} {
  const chosen = getSponsorshipPackage(id);
  if (!chosen) throw new Error("Choose one of the sponsorship packages.");
  const yearly = chosen.recurrenceApplies && recurrence === "every_year";
  return {
    packageId: chosen.id,
    packageName: chosen.name,
    pledgedAmountUsd: chosen.amountUsd,
    pledgeCurrency: chosen.amountUsd === null ? null : "USD",
    recurrence: yearly ? "every_year" : "one_time",
  };
}

/**
 * Formats a package price the way the cards and the admin table show it.
 * @param {number | null} amountUsd The package amount in US dollars.
 * @return {string} The price, or an empty string when there is no figure.
 */
export function formatSponsorshipUsd(amountUsd: number | null): string {
  if (amountUsd === null) return "";
  return `US$${amountUsd.toLocaleString("en-US")}`;
}

/**
 * How a stored recurrence reads in the admin dashboard and the export.
 * @param {unknown} recurrence The stored recurrence.
 * @return {string} "Every year" or "One-time".
 */
export function recurrenceLabel(recurrence: unknown): string {
  return recurrence === "every_year" ? "Every year" : "One-time";
}
