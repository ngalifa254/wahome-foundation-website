const assert = require("node:assert/strict");
const {describe, it} = require("node:test");
const {
  UNREACHABLE_ENQUIRY_MESSAGE,
  UNREACHABLE_MESSAGE,
  isUnreachableServer,
  sponsorFailureMessage,
  unreachableMessage,
} = require("../lib/callableErrors.js");

/*
 * What a sponsor is told when the connection drops mid-submission.
 *
 * The same handling the race registration form gives it, from the same
 * module: nothing was lost, and trying again is safe. The sponsor form says
 * "enquiry" where the race form says "registration", and the sentence is
 * built once so the two cannot drift apart on the part that matters.
 */

describe("the retry message a dropped connection gets", () => {
  it("is the one sentence both public forms share", () => {
    assert.equal(
      UNREACHABLE_MESSAGE,
      "We couldn't confirm your registration. Your details are still here. " +
      "Check your connection and try again.",
    );
    assert.equal(
      UNREACHABLE_ENQUIRY_MESSAGE,
      "We couldn't confirm your enquiry. Your details are still here. " +
      "Check your connection and try again.",
    );
    assert.equal(unreachableMessage("registration"), UNREACHABLE_MESSAGE);
  });

  it("promises the details are still on the page", () => {
    // The sentence the whole retry story rests on: a sponsor who sees this
    // must know they have not lost what they typed.
    assert.match(UNREACHABLE_ENQUIRY_MESSAGE, /Your details are still here/);
    assert.match(UNREACHABLE_ENQUIRY_MESSAGE, /try again/);
  });
});

describe("a failed sponsor submission", () => {
  it("says the details are kept whenever the server was never reached", () => {
    const unreachable = [
      {code: "functions/unavailable", message: "unavailable"},
      {code: "functions/deadline-exceeded", message: "deadline-exceeded"},
      {code: "functions/internal", message: "internal"},
      {code: "functions/internal", message: "internal [0]"},
      {name: "TypeError", message: "Failed to fetch"},
    ];
    for (const error of unreachable) {
      assert.equal(isUnreachableServer(error), true);
      assert.equal(
        sponsorFailureMessage(error, "fallback"),
        UNREACHABLE_ENQUIRY_MESSAGE,
      );
    }
  });

  it("shows what the server said when the server did answer", () => {
    assert.equal(
      sponsorFailureMessage(
        {code: "functions/invalid-argument", message: "Choose one of the sponsorship packages. [400]"},
        "fallback",
      ),
      "Choose one of the sponsorship packages.",
    );
  });

  it("falls back to its own wording when there is nothing to show", () => {
    assert.equal(sponsorFailureMessage({}, "fallback"), "fallback");
    assert.equal(sponsorFailureMessage(null, "fallback"), "fallback");
  });
});
