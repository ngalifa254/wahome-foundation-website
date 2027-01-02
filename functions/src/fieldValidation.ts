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
export const PHONE_MESSAGE =
  "Enter a Kenyan mobile number like 0712345678 or 0112345678, " +
  "or an international number starting with + and its country code.";

/**
 * The message for a number with no + that is not a valid Kenyan one.
 *
 * Someone abroad types their number the way they type it at home, so a UK
 * runner enters 07700 900123. That starts 0 and is not a Kenyan mobile, and
 * the general message above answers it with Kenyan examples, which reads as
 * "your number is wrong" rather than "tell us which country". This says the
 * one thing that will fix it.
 */
export const PHONE_COUNTRY_CODE_MESSAGE =
  "Add your country code, e.g. +44 7700 900123";

/**
 * Validates a phone number and stores it in one shape.
 *
 * The old rule accepted any seven to fifteen digits, which let a landline
 * fragment such as 86866585 through. A registration is matched to an M-Pesa
 * payment by the payer's number, so a number that cannot receive M-Pesa is
 * worse than no number: it looks usable and is not.
 *
 * Kenyan mobile numbers are the 07 and 01 prefixes, nine digits after the
 * country code. They are stored as +254…, the form the M-Pesa statement
 * shows, so 0712345678, 254712345678 and +254 712 345 678 cannot be filed
 * as three different people.
 *
 * Anything outside Kenya must carry its own country code behind a +, which
 * is the only way to tell a foreign number from a mistyped local one.
 * @param {unknown} value The untrusted value.
 * @return {string} The number in +2547…, +2541… or +<country code>… form.
 */
export function normalizePhoneNumber(value: unknown): string {
  if (typeof value !== "string") {
    throw new FieldValidationError(PHONE_MESSAGE);
  }
  // Spaces, brackets, dots and dashes are how people write numbers, not
  // part of them. Everything else is rejected rather than stripped.
  const cleaned = value.trim().replace(/[() .\-\u2010-\u2015]/g, "");
  if (!/^\+?[0-9]+$/.test(cleaned)) {
    throw new FieldValidationError(PHONE_MESSAGE);
  }

  // Whether they declared a country themselves. This decides which message a
  // refusal carries: someone who wrote a + was telling us the country and got
  // the number wrong, while someone who wrote none may simply not know we
  // need one.
  const declaresCountry = cleaned.startsWith("+");

  // The two Kenyan shapes, unchanged. Every Kenyan number normalises to the
  // same +254… it always has, so stored records and the dashboard search
  // that matches on them are untouched by this function's other branches.
  const kenyanLocal = /^0([17][0-9]{8})$/.exec(cleaned);
  if (kenyanLocal) return `+254${kenyanLocal[1]}`;

  const kenyanFull = /^(?:\+?254)([17][0-9]{8})$/.exec(cleaned);
  if (kenyanFull) return `+254${kenyanFull[1]}`;

  /*
   * A number that starts 0 or 254 and reached here is a malformed Kenyan one,
   * not an international number, so it is refused rather than kept. This must
   * stay ahead of the international branch below: +254712345 would otherwise
   * pass as a nine-digit international number instead of being caught as a
   * Kenyan number three digits short.
   *
   * A UK number written 07700 900123 also lands here, which is why the
   * refusal asks for a country code when none was given.
   */
  if (/^(?:0|\+?254)/.test(cleaned)) {
    throw new FieldValidationError(
      declaresCountry ? PHONE_MESSAGE : PHONE_COUNTRY_CODE_MESSAGE,
    );
  }

  // E.164: a country code that cannot start with 0, and seven to fifteen
  // digits in all.
  const international = /^\+([1-9][0-9]{6,14})$/.exec(cleaned);
  if (international) return `+${international[1]}`;

  // Digits with no + and no Kenyan shape: 447700900123, or a bare 712345678.
  // The country code is the missing piece, so that is what is asked for.
  throw new FieldValidationError(
    declaresCountry ? PHONE_MESSAGE : PHONE_COUNTRY_CODE_MESSAGE,
  );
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
