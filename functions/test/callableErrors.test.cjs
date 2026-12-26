"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  UNREACHABLE_MESSAGE,
  isUnreachableServer,
  registrationFailureMessage,
} = require("../lib/callableErrors");

/*
 * The exact string the Firebase SDK produced in the browser when the
 * Cloud Functions could not be reached, captured from a real failed
 * submission rather than guessed: code "functions/internal", message
 * "internal [0]". That pairing is the thing these tests pin down.
 */
const UNREACHABLE = {code: "functions/internal", message: "internal [0]"};

test("the SDK's unreachable placeholder is recognised", () => {
  assert.equal(isUnreachableServer(UNREACHABLE), true);
});

test("the placeholder without a status is recognised too", () => {
  assert.equal(isUnreachableServer(
    {code: "functions/internal", message: "internal"},
  ), true);
});

test("any status in the brackets counts, not only zero", () => {
  assert.equal(isUnreachableServer(
    {code: "functions/internal", message: "internal [502]"},
  ), true);
});

test("unavailable and deadline-exceeded are unreachable", () => {
  assert.equal(isUnreachableServer({code: "functions/unavailable"}), true);
  assert.equal(
    isUnreachableServer({code: "functions/deadline-exceeded"}),
    true,
  );
});

test("a bare failed fetch is unreachable", () => {
  assert.equal(isUnreachableServer(new TypeError("Failed to fetch")), true);
});

test("a real internal error is NOT treated as unreachable", () => {
  // The server was reached and said something; that something is worth
  // showing, so this must not be swallowed by the connection message.
  assert.equal(isUnreachableServer({
    code: "functions/internal",
    message: "The group could not be saved. Please try again.",
  }), false);
});

test("the server's own refusals are not unreachable", () => {
  for (const code of [
    "functions/invalid-argument",
    "functions/failed-precondition",
    "functions/permission-denied",
    "functions/already-exists",
  ]) {
    assert.equal(isUnreachableServer({code, message: "No."}), false, code);
  }
});

test("nothing at all is not unreachable", () => {
  assert.equal(isUnreachableServer(null), false);
  assert.equal(isUnreachableServer(undefined), false);
  assert.equal(isUnreachableServer("internal [0]"), false);
});

test("an unreachable server gets the wording the form must show", () => {
  assert.equal(
    registrationFailureMessage(UNREACHABLE, "Registration failed."),
    "We couldn't confirm your registration. Your details are still here. " +
    "Check your connection and try again.",
  );
  // Spelled out once, so a reword cannot pass unnoticed.
  assert.equal(UNREACHABLE_MESSAGE, "We couldn't confirm your registration. " +
    "Your details are still here. Check your connection and try again.");
});

test("'internal [0]' never reaches the person", () => {
  const shown = registrationFailureMessage(
    UNREACHABLE, "Registration failed.",
  );
  assert.ok(!shown.includes("internal"));
  assert.ok(!shown.includes("[0]"));
});

test("a server message is passed through unchanged", () => {
  assert.equal(
    registrationFailureMessage(
      {code: "functions/invalid-argument", message: "Enter an age."},
      "Registration failed.",
    ),
    "Enter an age.",
  );
});

test("an error with no message falls back", () => {
  assert.equal(
    registrationFailureMessage(new Error(""), "Registration failed."),
    "Registration failed.",
  );
  assert.equal(
    registrationFailureMessage("something odd", "Registration failed."),
    "Registration failed.",
  );
});

test("the bracketed HTTP status never reaches the person", () => {
  const {callableMessage} = require("../lib/callableErrors");
  assert.equal(
    callableMessage(
      {message: "Your card was declined. You can try again. [400]"},
      "Something went wrong.",
    ),
    "Your card was declined. You can try again.",
  );
  // A number that is part of the sentence is left alone.
  assert.equal(
    callableMessage({message: "Pay KES 500 [2] now"}, "fallback"),
    "Pay KES 500 [2] now",
  );
  assert.equal(callableMessage({message: "  [503]  "}, "fallback"), "fallback");
});
