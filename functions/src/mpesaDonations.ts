export interface MpesaDonationInput {
  firstName: string;
  lastName: string;
  email: string;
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

  const code = typeof data.code === "string" ?
    data.code.trim().toUpperCase() :
    "";
  if (!/^[A-Z0-9]{10}$/.test(code)) {
    throw new MpesaDonationError(
      "Enter the 10-character M-Pesa confirmation code from your SMS.",
    );
  }

  return {firstName, lastName, email, amountKes, code};
}
