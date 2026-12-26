"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  FieldValidationError,
  PHONE_MESSAGE,
  normalizePhoneNumber,
} = require("../lib/fieldValidation.js");

const rejects = (value) => assert.throws(
  () => normalizePhoneNumber(value),
  (error) => error instanceof FieldValidationError &&
    error.message === PHONE_MESSAGE,
  `expected ${JSON.stringify(value)} to be rejected`,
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
  rejects("86866585");
});

test("a Kenyan number of the wrong length is refused", () => {
  rejects("071234567");      // one short
  rejects("07123456789");    // one long
  rejects("+25471234567");   // one short
  rejects("+2547123456789"); // one long
});

test("a Kenyan prefix that is not a mobile one is refused", () => {
  rejects("0812345678");
  rejects("0212345678");
  rejects("+254212345678");
  rejects("+254812345678");
});

test("a local number with no country code is refused", () => {
  rejects("712345678");
  rejects("112345678");
});

test("an international number must carry a plus and country code", () => {
  assert.equal(normalizePhoneNumber("+447911123456"), "+447911123456");
  assert.equal(normalizePhoneNumber("+1 415 555 0132"), "+14155550132");
  assert.equal(normalizePhoneNumber("+27 82 123 4567"), "+27821234567");
});

test("an international number that is too short or long is refused", () => {
  rejects("+1234567");          // 7 digits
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
