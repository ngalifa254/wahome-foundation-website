/*
 * Sponsorship packages, for the public site.
 *
 * The one package list lives in functions/src/sponsorshipPackages.ts and is
 * what the server stores a pledge from. This module re-exports it and adds the
 * one thing a page needs and a server does not: which colour each card is
 * drawn in. No component writes a package name, a price or a benefit line of
 * its own, so a card can never offer something the server would not record.
 */
import {
  SPONSORSHIP_COPY,
  SPONSORSHIP_PACKAGES,
  formatSponsorshipUsd,
  getSponsorshipPackage,
  packageTakesRecurrence,
  recurrenceLabel,
  type SponsorshipPackage,
  type SponsorshipRecurrence,
} from "../../functions/src/sponsorshipPackages";

export {
  SPONSORSHIP_COPY,
  SPONSORSHIP_PACKAGES,
  formatSponsorshipUsd,
  getSponsorshipPackage,
  packageTakesRecurrence,
  recurrenceLabel,
};
export type { SponsorshipPackage, SponsorshipRecurrence };

/*
 * How each card is drawn. "title" is the full-width navy panel with the
 * slanted green block; "green" and "blue" are the coloured side bars on the
 * four partner cards.
 */
export type SponsorCardVariant = "title" | "green" | "blue";

const CARD_VARIANTS: Record<string, SponsorCardVariant> = {
  title: "title",
  gold: "green",
  silver: "blue",
  water_station: "blue",
  community: "green",
};

/** The card colour for a package. */
export function sponsorCardVariant(id: string): SponsorCardVariant {
  return CARD_VARIANTS[id] ?? "green";
}

/** What the step 2 summary and the confirmation call the chosen package. */
export function describeSponsorshipChoice(
  packageId: string,
  recurrence: SponsorshipRecurrence,
): string {
  const chosen = getSponsorshipPackage(packageId);
  if (!chosen) return "";
  const price = formatSponsorshipUsd(chosen.amountUsd);
  return chosen.recurrenceApplies && recurrence === "every_year" ?
    `${chosen.name} — ${price} every year` :
    `${chosen.name} — ${price}`;
}
