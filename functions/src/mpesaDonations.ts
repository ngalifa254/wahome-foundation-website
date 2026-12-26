import {
  MPESA_CODE_MESSAGE,
  normalizeMpesaTransactionCode,
} from "./fieldValidation.js";

export interface MpesaDonationInput {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  amountKes: number;
  code: string;
}

/** Raised when a donation request fails validation. */
export class MpesaDonationError extends Error {}

const MIN_KES = 10;
const MAX_KES = 500000;

/**
 * Validates an optional or required name field.
 * @param {unknown} value The raw value from the request.
 * @param {string} label The field label, used in error messages.
 * @param {boolean} required Whether an empty value is an error.
 * @return {string} The trimmed name, or "" when optional and empty.
 */
function cleanName(value: unknown, label: string, required: boolean): string {
  if (value === undefined || value === null || value === "") {
    if (required) {
      throw new MpesaDonationError(`Please enter your ${label}.`);
    }
    return "";
  }
  if (typeof value !== "string") {
    throw new MpesaDonationError(`Please enter a valid ${label}.`);
  }
  const cleaned = value.trim().replace(/\s+/g, " ");
  if (required && cleaned.length === 0) {
    throw new MpesaDonationError(`Please enter your ${label}.`);
  }
  if (cleaned.length > 100) {
    throw new MpesaDonationError(`The ${label} is too long.`);
  }
  return cleaned;
}

/**
 * Validates a required Kenyan mobile number and returns it in the 2547XXXXXXXX
 * form. Accepts 07XX, 01XX, 2547XX and +2547XX, with spaces, dashes or
 * brackets allowed between digits.
 * @param {unknown} value The raw phone value from the request.
 * @return {string} The phone number as 2547XXXXXXXX.
 */
export function normalizeKenyanPhone(value: unknown): string {
  if (value === undefined || value === null || value === "") {
    throw new MpesaDonationError("Please enter your phone number.");
  }
  if (typeof value !== "string") {
    throw new MpesaDonationError("Please enter a valid phone number.");
  }
  const compact = value.replace(/[\s()-]/g, "");
  const local = /^0([17]\d{8})$/.exec(compact);
  const international = /^(?:\+?254)([17]\d{8})$/.exec(compact);
  const digits = local ?? international;
  if (!digits) {
    throw new MpesaDonationError(
      "Enter a valid Kenyan phone number, such as 0712 345 678 or " +
      "+254 712 345 678.",
    );
  }
  return `254${digits[1]}`;
}

/**
 * Checks a donor-reported M-Pesa payment. Nothing here trusts the browser:
 * every field is re-validated and normalised before a pending donation is
 * written.
 * @param {Record<string, unknown>} data The raw request data.
 * @return {MpesaDonationInput} The validated donation fields.
 */
export function normalizeMpesaDonation(
  data: Record<string, unknown>,
): MpesaDonationInput {
  const firstName = cleanName(data.firstName, "first name", true);
  const lastName = cleanName(data.lastName, "last name", false);
  const phone = normalizeKenyanPhone(data.phone);

  let email = "";
  if (data.email !== undefined && data.email !== null && data.email !== "") {
    if (typeof data.email !== "string") {
      throw new MpesaDonationError("Please enter a valid email address.");
    }
    email = data.email.trim().toLowerCase();
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (email.length > 254 || !emailPattern.test(email)) {
      throw new MpesaDonationError("Please enter a valid email address.");
    }
  }

  const amountKes = data.amountKes;
  const isWholeAmount = typeof amountKes === "number" &&
    Number.isInteger(amountKes);
  if (!isWholeAmount || amountKes < MIN_KES || amountKes > MAX_KES) {
    throw new MpesaDonationError(
      `Enter a whole KES amount between ${MIN_KES} and ` +
      `${MAX_KES.toLocaleString("en-US")}.`,
    );
  }

  // The one definition of an M-Pesa code, shared with group confirmation.
  let code: string;
  try {
    code = normalizeMpesaTransactionCode(data.code);
  } catch {
    throw new MpesaDonationError(MPESA_CODE_MESSAGE);
  }

  return {firstName, lastName, email, phone, amountKes, code};
}
