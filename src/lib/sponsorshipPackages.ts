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
 * slanted green block; "green" and "blue" are the coloured side bars; "plain"
 * is the quieter card for the two packages that carry no amount.
 */
export type SponsorCardVariant = "title" | "green" | "blue" | "plain";

const CARD_VARIANTS: Record<string, SponsorCardVariant> = {
  title: "title",
  gold: "green",
  silver: "blue",
  water_station: "blue",
  community: "green",
  in_kind: "plain",
  undecided: "plain",
};

/** The card colour for a package; anything unlisted is drawn plain. */
export function sponsorCardVariant(id: string): SponsorCardVariant {
  return CARD_VARIANTS[id] ?? "plain";
}

/**
 * What the confirmation and the review line call the chosen package.
 * A package with no fixed amount says so in words rather than showing a
 * figure, so nothing on the page can be read as a price that is not one.
 */
export function describeSponsorshipChoice(
  packageId: string,
  recurrence: SponsorshipRecurrence,
): string {
  const chosen = getSponsorshipPackage(packageId);
  if (!chosen) return "";
  if (chosen.amountUsd === null) return chosen.name;
  const price = formatSponsorshipUsd(chosen.amountUsd);
  return chosen.recurrenceApplies && recurrence === "every_year" ?
    `${chosen.name} — ${price} every year` :
    `${chosen.name} — ${price}`;
}
