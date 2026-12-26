/*
 * The one definition of a valid name, email address and phone number.
 *
 * Both the individual registration path and the group path validate contact
 * details, and a second copy of these rules would be free to drift from the
 * first: a phone number accepted by one form and rejected by the other is the
 * kind of bug nobody notices until a registration is lost. The callables in
 * index.ts wrap these and rethrow as HttpsError; the group path collects them
 * per row so the form can mark the exact field.
 *
 * Pure functions with no imports, so this bundles into the site cleanly.
 */

/** A field that failed validation. The message is safe to show a visitor. */
export class FieldValidationError extends Error {}

/**
 * Turns a field key into the wording the messages use.
 * For example participantName becomes "participant name".
 * @param {string} key The field key.
 * @return {string} The humanised field name.
 */
export function humanizeFieldKey(key: string): string {
  return key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);
}

/**
 * Trims a required text field and checks its length.
 * Collapses runs of whitespace, so a pasted name keeps one space.
 * @param {unknown} value The untrusted value.
 * @param {string} key The field key, used in the message.
 * @param {number} maxLength The longest accepted value.
 * @return {string} The normalised text.
 */
export function normalizeRequiredText(
  value: unknown,
  key: string,
  maxLength: number,
): string {
  if (typeof value !== "string") {
    throw new FieldValidationError(
      `Please enter a valid ${humanizeFieldKey(key)}.`,
    );
  }
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (trimmed.length < 2 || trimmed.length > maxLength) {
    throw new FieldValidationError(
      `Please enter a valid ${humanizeFieldKey(key)}.`,
    );
  }
  return trimmed;
}

/**
 * Validates and lowercases an email address.
 * @param {unknown} value The untrusted value.
 * @return {string} The normalised address.
 */
export function normalizeEmailAddress(value: unknown): string {
  if (typeof value !== "string") {
    throw new FieldValidationError("Please enter a valid email address.");
  }
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new FieldValidationError("Please enter a valid email address.");
  }
  return email;
}

/**
 * Validates a phone number, keeping the formatting the visitor typed.
 * @param {unknown} value The untrusted value.
 * @return {string} The validated phone number.
 */
export function normalizePhoneNumber(value: unknown): string {
  if (typeof value !== "string") {
    throw new FieldValidationError("Please enter a valid phone number.");
  }
  const phone = value.trim();
  const digitCount = phone.replace(/\D/g, "").length;
  if (!/^[+0-9() .-]{7,24}$/.test(phone) || digitCount < 7 || digitCount > 15) {
    throw new FieldValidationError("Please enter a valid phone number.");
  }
  return phone;
}

/** The message shown when an M-Pesa confirmation code is not valid. */
export const MPESA_CODE_MESSAGE =
  "Enter the 10-character M-Pesa confirmation code from your SMS.";

/**
 * Normalises an M-Pesa confirmation code: trimmed and upper case.
 *
 * The same ten-character rule the donation flow has always used, shared so
 * the group confirmation and the donation form cannot accept different codes.
 * @param {unknown} value The untrusted code.
 * @return {string} The normalised code.
 */
export function normalizeMpesaTransactionCode(value: unknown): string {
  const code = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (!/^[A-Z0-9]{10}$/.test(code)) {
    throw new FieldValidationError(MPESA_CODE_MESSAGE);
  }
  return code;
}

/**
 * The race categories a registration may use.
 * Shared so the individual and group paths cannot accept different sets.
 */
export const ALLOWED_RACE_CATEGORIES: readonly string[] = [
  "21k",
  "10k",
  "5k",
  "children_fun_run",
  "children_5k",
];

/** The categories that are only for participants under eighteen. */
export const CHILDREN_RACE_CATEGORIES: readonly string[] = [
  "children_fun_run",
  "children_5k",
];
