"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  FieldValidationError,
  PHONE_MESSAGE,
  PHONE_COUNTRY_CODE_MESSAGE,
  normalizePhoneNumber,
} = require("../lib/fieldValidation.js");

const rejects = (value) => assert.throws(
  () => normalizePhoneNumber(value),
  (error) => error instanceof FieldValidationError &&
    error.message === PHONE_MESSAGE,
  `expected ${JSON.stringify(value)} to be rejected`,
);

/*
 * Refused, and told to add a country code. This is the answer for a number
 * written with no +: it may be a foreign number in its own local form, and
 * the Kenyan examples in PHONE_MESSAGE would be the wrong advice.
 */
const asksForCountryCode = (value) => assert.throws(
  () => normalizePhoneNumber(value),
  (error) => error instanceof FieldValidationError &&
    error.message === PHONE_COUNTRY_CODE_MESSAGE,
  `expected ${JSON.stringify(value)} to be asked for a country code`,
);

test("a Kenyan 07 number is accepted and stored as +254", () => {
  assert.equal(normalizePhoneNumber("0712345678"), "+254712345678");
  assert.equal(normalizePhoneNumber("0787654321"), "+254787654321");
});

test("a Kenyan 01 number is accepted and stored as +254", () => {
  assert.equal(normalizePhoneNumber("0112345678"), "+254112345678");
  assert.equal(normalizePhoneNumber("0198765432"), "+254198765432");
});

test("the +254 form is accepted and kept", () => {
  assert.equal(normalizePhoneNumber("+254712345678"), "+254712345678");
  assert.equal(normalizePhoneNumber("+254112345678"), "+254112345678");
});

test("254 without a plus is accepted and given one", () => {
  assert.equal(normalizePhoneNumber("254712345678"), "+254712345678");
});

test("the same number written three ways is stored identically", () => {
  const stored = "+254712345678";
  assert.equal(normalizePhoneNumber("0712345678"), stored);
  assert.equal(normalizePhoneNumber("254712345678"), stored);
  assert.equal(normalizePhoneNumber("+254 712 345 678"), stored);
});

test("spaces, brackets, dots and dashes are formatting, not digits", () => {
  assert.equal(normalizePhoneNumber("0712 345 678"), "+254712345678");
  assert.equal(normalizePhoneNumber("(071) 234-5678"), "+254712345678");
  assert.equal(normalizePhoneNumber("0712.345.678"), "+254712345678");
  assert.equal(normalizePhoneNumber("  0712345678  "), "+254712345678");
});

test("the number the form used to accept is now refused", () => {
  asksForCountryCode("86866585");
});

test("a Kenyan number of the wrong length is refused", () => {
  // No +, so these could be a foreign number written locally.
  asksForCountryCode("071234567");   // one short
  asksForCountryCode("07123456789"); // one long
  // A + said the country, so the country code is not what is missing.
  rejects("+25471234567");   // one short
  rejects("+2547123456789"); // one long
});

test("a Kenyan prefix that is not a mobile one is refused", () => {
  asksForCountryCode("0812345678");
  asksForCountryCode("0212345678");
  rejects("+254212345678");
  rejects("+254812345678");
});

test("a local number with no country code is refused", () => {
  asksForCountryCode("712345678");
  asksForCountryCode("112345678");
});

test("an international number must carry a plus and country code", () => {
  assert.equal(normalizePhoneNumber("+447911123456"), "+447911123456");
  assert.equal(normalizePhoneNumber("+1 415 555 0132"), "+14155550132");
  assert.equal(normalizePhoneNumber("+27 82 123 4567"), "+27821234567");
});

test("an international number of seven to fifteen digits is accepted", () => {
  assert.equal(normalizePhoneNumber("+1234567"), "+1234567");             // 7
  assert.equal(normalizePhoneNumber("+123456789012345"), "+123456789012345"); // 15
});

test("an international number longer than E.164 allows is refused", () => {
  rejects("+1234567890123456"); // 16 digits
});

test("an international number cannot start its country code with zero", () => {
  rejects("+0123456789");
});

test("letters, symbols and empty values are refused", () => {
  rejects("");
  rejects("   ");
  rejects("not a phone");
  rejects("+254 712 345 67A");
  rejects("0712345678 ext 9");
  rejects("+254-712-345-678#");
});

test("a value that is not a string is refused", () => {
  rejects(undefined);
  rejects(null);
  rejects(254712345678);
  rejects({phone: "0712345678"});
  rejects(["0712345678"]);
});

test("the message tells someone what shape to use", () => {
  assert.match(PHONE_MESSAGE, /0712345678/);
  assert.match(PHONE_MESSAGE, /0112345678/);
  assert.match(PHONE_MESSAGE, /country code/);
});

test("the country-code message names the one thing that will fix it", () => {
  assert.match(PHONE_COUNTRY_CODE_MESSAGE, /country code/i);
  assert.match(PHONE_COUNTRY_CODE_MESSAGE, /\+44 7700 900123/);
});

/*
 * The registrations this fix is for. A runner abroad writes their number the
 * way they write it at home, so both the + form and the local form have to
 * lead somewhere useful.
 */
test("a UK runner can register", () => {
  assert.equal(normalizePhoneNumber("+44 7700 900123"), "+447700900123");
  assert.equal(normalizePhoneNumber("+447700900123"), "+447700900123");
});

test("a US runner can register", () => {
  assert.equal(normalizePhoneNumber("+1 415 555 2671"), "+14155552671");
  assert.equal(normalizePhoneNumber("+1-415-555-2671"), "+14155552671");
});

test("a Ugandan runner can register", () => {
  assert.equal(normalizePhoneNumber("+256 700 123456"), "+256700123456");
  assert.equal(normalizePhoneNumber("+256700123456"), "+256700123456");
});

test("a foreign number written in its own local form asks for the code", () => {
  asksForCountryCode("07700900123");  // UK, as a UK runner types it
  asksForCountryCode("447700900123"); // UK, country code but no plus
  asksForCountryCode("4155552671");   // US, no plus
});

/*
 * The guarantee the fix rests on: nothing above changes what a Kenyan number
 * becomes. Stored records and the dashboard search that matches on them read
 * the same before and after.
 */
test("every Kenyan form still normalises exactly as it did", () => {
  const cases = {
    "0712345678": "+254712345678",
    "0112345678": "+254112345678",
    "0787654321": "+254787654321",
    "0198765432": "+254198765432",
    "254712345678": "+254712345678",
    "+254712345678": "+254712345678",
    "+254 712 345 678": "+254712345678",
    "0712 345 678": "+254712345678",
    "(071) 234-5678": "+254712345678",
    "0712.345.678": "+254712345678",
    "  0712345678  ": "+254712345678",
  };
  for (const [written, stored] of Object.entries(cases)) {
    assert.equal(normalizePhoneNumber(written), stored, `${written} changed`);
  }
});

test("a Kenyan number three digits short is not read as international", () => {
  // +254712345 is nine digits after the +, which the international rule
  // would otherwise accept as a valid country code and subscriber.
  rejects("+254712345");
});
