/*
 * Validating a group registration submission.
 *
 * Kept apart from index.ts so it can be tested without Firestore, in the same
 * way normalizeMpesaDonation is. It validates every row and collects every
 * fault before throwing, rather than stopping at the first: a contact filling
 * in forty participants should be told about all the bad rows at once, not
 * made to resubmit forty times.
 *
 * Each fault carries the row index and the field name, so the form can mark
 * the exact cell. A null index means a contact or consent field rather than a
 * participant row.
 */
import {
  ALLOWED_RACE_CATEGORIES,
  CHILDREN_RACE_CATEGORIES,
  FieldValidationError,
  normalizeEmailAddress,
  normalizePhoneNumber,
  normalizeRequiredText,
} from "./fieldValidation.js";
import {getRaceTierPricing} from "./racePricing.js";
import {
  assertGroupSize,
  priceGroup,
  RACE_GROUP_CONFIG,
  type GroupCurrency,
} from "./raceGroupPricing.js";

/** One field that failed validation. index is null for contact fields. */
export interface GroupFieldError {
  index: number | null;
  field: string;
  message: string;
}

/** Carries every field fault found in one submission. */
export class GroupRegistrationError extends Error {
  readonly errors: GroupFieldError[];

  /**
   * @param {GroupFieldError[]} errors Every fault found.
   */
  constructor(errors: GroupFieldError[]) {
    super(errors[0]?.message ?? "The group registration details are invalid.");
    this.name = "GroupRegistrationError";
    this.errors = errors;
  }
}

/** One validated participant, ready to store. */
export interface GroupParticipant {
  participantName: string;
  participantAge: number;
  gender: "male" | "female";
  raceCategory: string;
  registrationTier: string;
  participantIsMinor: boolean;
  contactEmail: string | null;
  contactPhone: string | null;
}

/** A validated group submission with the server's own pricing. */
export interface NormalizedGroupRegistration {
  submissionId: string;
  groupName: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  contactIsRunning: boolean;
  participants: GroupParticipant[];
  paymentMethod: "mpesa" | "paypal";
  currency: GroupCurrency;
  futureEventUpdates: boolean;
  subtotal: number;
  discount: number;
  total: number;
  shares: number[];
  /*
   * Both rails are priced up front and stored together. A group that later
   * moves from PayPal to M-Pesa then has a server-computed shilling total
   * waiting for it, rather than one worked out at the moment of the switch.
   */
  pricingKes: GroupRailPricing;
  pricingUsd: GroupRailPricing;
}

/** One rail's figures for a group. */
export interface GroupRailPricing {
  subtotal: number;
  discount: number;
  total: number;
  shares: number[];
}

/**
 * Validates a group submission and prices it on the server's own figures.
 *
 * Nothing price-like in the payload is read. The subtotal, the discount and
 * the total are all computed here from the stored tiers, so a tampered
 * browser cannot change what the group is charged.
 * @param {Record<string, unknown>} data The untrusted request payload.
 * @return {NormalizedGroupRegistration} The validated, priced submission.
 */
export function normalizeGroupRegistration(
  data: Record<string, unknown>,
): NormalizedGroupRegistration {
  const errors: GroupFieldError[] = [];

  /**
   * Runs a validator and records any fault against a field.
   * @param {number|null} index The row, or null for a contact field.
   * @param {string} field The field name.
   * @param {Function} validate The validator to run.
   * @return {*} The validated value, or null when it failed.
   */
  const collect = <T>(
    index: number | null,
    field: string,
    validate: () => T,
  ): T | null => {
    try {
      return validate();
    } catch (error) {
      errors.push({
        index,
        field,
        message: error instanceof FieldValidationError ?
          error.message :
          `Please check this ${field}.`,
      });
      return null;
    }
  };

  const submissionId = typeof data.submissionId === "string" ?
    data.submissionId.trim() :
    "";
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(submissionId)) {
    errors.push({
      index: null,
      field: "submissionId",
      message: "This submission could not be identified. " +
        "Please reload and try again.",
    });
  }

  const rawGroupName = typeof data.groupName === "string" ?
    data.groupName.trim() :
    "";
  const groupName = rawGroupName.length === 0 ?
    null :
    collect(null, "groupName", () =>
      normalizeRequiredText(rawGroupName, "groupName", 150));

  const contactName = collect(null, "contactName", () =>
    normalizeRequiredText(data.contactName, "contactName", 150));
  const contactEmail = collect(null, "contactEmail", () =>
    normalizeEmailAddress(data.contactEmail));
  const contactPhone = collect(null, "contactPhone", () =>
    normalizePhoneNumber(data.contactPhone));

  if (typeof data.contactIsRunning !== "boolean" &&
    data.contactIsRunning !== undefined) {
    errors.push({
      index: null,
      field: "contactIsRunning",
      message: "The \"I am also running\" choice is invalid.",
    });
  }
  const contactIsRunning = data.contactIsRunning === true;

  const rows = Array.isArray(data.participants) ? data.participants : null;
  if (!rows) {
    errors.push({
      index: null,
      field: "participants",
      message: "Please add the group's participants.",
    });
    throw new GroupRegistrationError(errors);
  }

  try {
    assertGroupSize(rows.length);
  } catch (error) {
    errors.push({
      index: null,
      field: "participants",
      message: error instanceof Error ?
        error.message :
        `A group needs ${RACE_GROUP_CONFIG.minParticipants} participants.`,
    });
  }

  const participants: GroupParticipant[] = [];
  rows.forEach((row, index) => {
    const isRow = typeof row === "object" && row !== null &&
      !Array.isArray(row);
    const entry = isRow ? row as Record<string, unknown> : null;
    if (!entry) {
      errors.push({
        index,
        field: "participantName",
        message: "Please complete this participant's details.",
      });
      return;
    }

    const participantName = collect(index, "participantName", () =>
      normalizeRequiredText(entry.participantName, "participantName", 150));

    const age = entry.participantAge;
    let participantAge: number | null = null;
    if (typeof age !== "number" || !Number.isInteger(age) ||
      age < 0 || age > 120) {
      errors.push({
        index,
        field: "participantAge",
        message: "Please enter a valid age between 0 and 120.",
      });
    } else {
      participantAge = age;
    }

    const gender = entry.gender;
    if (gender !== "male" && gender !== "female") {
      errors.push({
        index,
        field: "gender",
        message: "Please choose male or female.",
      });
    }

    const raceCategory = entry.raceCategory;
    const categoryValid = typeof raceCategory === "string" &&
      ALLOWED_RACE_CATEGORIES.includes(raceCategory);
    if (!categoryValid) {
      errors.push({
        index,
        field: "raceCategory",
        message: "Please choose a valid race category.",
      });
    }

    const registrationTier = entry.registrationTier;
    const tierValid = typeof registrationTier === "string" &&
      Boolean(getRaceTierPricing(registrationTier));
    if (!tierValid) {
      errors.push({
        index,
        field: "registrationTier",
        message: registrationTier === "Beneficiary school student" ?
          "Free school places are registered separately, not in a group." :
          "Please choose a valid registration type.",
      });
    }

    const participantIsMinor = participantAge !== null && participantAge < 18;
    if (categoryValid && participantAge !== null &&
      CHILDREN_RACE_CATEGORIES.includes(raceCategory as string) &&
      !participantIsMinor) {
      errors.push({
        index,
        field: "raceCategory",
        message: "The Children's Fun Run is for participants under 18.",
      });
    }

    // Per-participant contact details are optional, so an empty value is
    // simply absent. A value that is present must still be valid.
    const rowEmailRaw = typeof entry.contactEmail === "string" ?
      entry.contactEmail.trim() :
      "";
    const rowEmail = rowEmailRaw.length === 0 ?
      null :
      collect(index, "contactEmail", () => normalizeEmailAddress(rowEmailRaw));
    const rowPhoneRaw = typeof entry.contactPhone === "string" ?
      entry.contactPhone.trim() :
      "";
    const rowPhone = rowPhoneRaw.length === 0 ?
      null :
      collect(index, "contactPhone", () => normalizePhoneNumber(rowPhoneRaw));

    if (participantName !== null && participantAge !== null &&
      tierValid && categoryValid &&
      (gender === "male" || gender === "female")) {
      participants.push({
        participantName,
        participantAge,
        gender,
        raceCategory: raceCategory as string,
        registrationTier: registrationTier as string,
        participantIsMinor,
        contactEmail: rowEmail,
        contactPhone: rowPhone,
      });
    }
  });

  if (data.permissionConfirmed !== true) {
    errors.push({
      index: null,
      field: "permissionConfirmed",
      message: "Confirm that you have permission to submit " +
        "these participants' details.",
    });
  }

  const hasMinor = participants.some((entry) => entry.participantIsMinor);
  if (hasMinor && data.guardianConsentConfirmed !== true) {
    errors.push({
      index: null,
      field: "guardianConsentConfirmed",
      message: "Confirm a parent or guardian has consented for " +
        "each participant under 18.",
    });
  }

  if (data.privacyNoticeAccepted !== true) {
    errors.push({
      index: null,
      field: "privacyNoticeAccepted",
      message: "Accept the privacy notice to submit this registration.",
    });
  }

  if (typeof data.futureEventUpdates !== "boolean") {
    errors.push({
      index: null,
      field: "futureEventUpdates",
      message: "The future-events preference is invalid.",
    });
  }

  const requestedMethod = data.paymentMethod ?? "mpesa";
  if (requestedMethod !== "mpesa" && requestedMethod !== "paypal") {
    errors.push({
      index: null,
      field: "paymentMethod",
      message: "Please choose how you would like to pay.",
    });
  }

  if (errors.length > 0) throw new GroupRegistrationError(errors);

  const paymentMethod = requestedMethod as "mpesa" | "paypal";
  const currency: GroupCurrency = paymentMethod === "paypal" ? "USD" : "KES";
  const tiers = participants.map((entry) => entry.registrationTier);
  const pricingKes = priceGroup(tiers, "KES");
  const pricingUsd = priceGroup(tiers, "USD");
  const priced = currency === "USD" ? pricingUsd : pricingKes;

  return {
    submissionId,
    groupName,
    contactName: contactName as string,
    contactEmail: contactEmail as string,
    contactPhone: contactPhone as string,
    contactIsRunning,
    participants,
    paymentMethod,
    currency,
    futureEventUpdates: data.futureEventUpdates === true,
    subtotal: priced.subtotal,
    discount: priced.discount,
    total: priced.total,
    shares: priced.shares,
    pricingKes: {
      subtotal: pricingKes.subtotal,
      discount: pricingKes.discount,
      total: pricingKes.total,
      shares: pricingKes.shares,
    },
    pricingUsd: {
      subtotal: pricingUsd.subtotal,
      discount: pricingUsd.discount,
      total: pricingUsd.total,
      shares: pricingUsd.shares,
    },
  };
}
