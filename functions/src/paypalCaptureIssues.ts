/*
 * What PayPal actually refused, and what each side should be told.
 *
 * A capture PayPal will not take comes back as HTTP 422 with an issue
 * code. Until now every 422 was treated as the one case we knew about
 * — an order captured once already — so the code re-read the order,
 * found it was not COMPLETED, and reported a mismatch. A buyer whose
 * card was declined was therefore told the amount or currency did not
 * match: a reason that is both wrong and impossible to act on, because
 * it names a problem with our prices rather than with their card.
 *
 * The order is still re-read on every 422, because only its status can
 * prove whether money moved, and telling someone "nothing was charged"
 * about a payment that did go through is the one mistake worth going
 * out of the way to avoid. The issue code decides only the wording,
 * and only once that re-read shows the order was not completed.
 */

/** The 422 that means the money is already taken, not refused. */
export const ALREADY_CAPTURED = "ORDER_ALREADY_CAPTURED";

/** What a refused capture means for the buyer and for staff. */
export interface PayPalCaptureFailure {
  /** PayPal's own issue code, or "" when it sent none. */
  issue: string;
  /** What the person paying is shown. */
  buyerMessage: string;
  /** What the register shows staff. */
  adminReason: string;
}

/** Said after every refusal, because it is the part people worry about. */
const NOTHING_TAKEN =
  "Nothing has been confirmed and you have not been charged.";

/** The way out, offered every time, because both rails stay open. */
const WAYS_ON = "You can try again, or switch to M-Pesa.";

/**
 * Pulls PayPal's issue code out of an error body.
 *
 * Live PayPal puts it in details[0].issue and sets name to
 * UNPROCESSABLE_ENTITY. Some responses carry the code in name itself,
 * so both are read before giving up.
 *
 * @param {unknown} body The parsed JSON of the 422 response.
 * @return {string} The issue code, or "" when there is none.
 */
export function payPalIssueCode(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const record = body as {name?: unknown; details?: unknown};

  if (Array.isArray(record.details)) {
    for (const detail of record.details) {
      const issue = detail && typeof detail === "object" ?
        (detail as {issue?: unknown}).issue :
        undefined;
      if (typeof issue === "string" && issue.length > 0) return issue;
    }
  }

  /*
   * UNPROCESSABLE_ENTITY is the HTTP status spelled out, not a reason,
   * so it is never treated as the issue.
   */
  if (typeof record.name === "string" && record.name.length > 0 &&
    record.name !== "UNPROCESSABLE_ENTITY") {
    return record.name;
  }

  return "";
}

/**
 * Describes a refused capture for the buyer and for the register.
 *
 * @param {unknown} body The parsed JSON of the 422 response.
 * @return {PayPalCaptureFailure} What each side should be told.
 */
export function describePayPalCaptureFailure(
  body: unknown,
): PayPalCaptureFailure {
  const issue = payPalIssueCode(body);

  if (issue === "INSTRUMENT_DECLINED" || issue === "TRANSACTION_REFUSED") {
    return {
      issue,
      buyerMessage: `Your card was declined. ${NOTHING_TAKEN} ${WAYS_ON}`,
      adminReason: "The card was declined by the bank or card processor. " +
        "Nothing was captured.",
    };
  }

  if (issue === "ORDER_NOT_APPROVED" || issue === "PAYER_ACTION_REQUIRED") {
    return {
      issue,
      buyerMessage: `This payment was not approved in PayPal. ${
        NOTHING_TAKEN} ${WAYS_ON}`,
      adminReason: "The payer did not approve the PayPal order. " +
        "Nothing was captured.",
    };
  }

  if (issue === "ORDER_EXPIRED") {
    return {
      issue,
      buyerMessage: `This payment window has expired. ${
        NOTHING_TAKEN} ${WAYS_ON}`,
      adminReason: "The PayPal order expired before it was captured. " +
        "Nothing was captured.",
    };
  }

  if (issue === ALREADY_CAPTURED) {
    /*
     * Normally never reached: when PayPal says the order was captured
     * already, the re-read finds it COMPLETED and the payment is
     * verified without charging the buyer again. This wording is for
     * the contradiction — captured, yet not completed — which is for
     * staff to look at rather than something to push back at the buyer.
     */
    return {
      issue,
      buyerMessage: "We could not confirm this payment. Nothing has been " +
        "confirmed yet. Please contact us before paying again.",
      adminReason: "PayPal reports this order as already captured, but the " +
        "order is not completed. Check PayPal before confirming.",
    };
  }

  /*
   * An issue we have not met. The buyer still gets the two facts that
   * matter — no money moved, and both rails are still open — and the
   * register gets the raw code so staff can look it up.
   */
  return {
    issue,
    buyerMessage: `PayPal could not take this payment. ${
      NOTHING_TAKEN} ${WAYS_ON}`,
    adminReason: issue ?
      `PayPal refused the capture (${issue}). Nothing was captured.` :
      "PayPal refused the capture. Nothing was captured.",
  };
}

/**
 * Thrown when PayPal refuses a capture and no money moved.
 *
 * It carries the wording for both audiences, so the callables do not
 * have to read a message string to work out what happened.
 */
export class PayPalCaptureRefused extends Error {
  readonly issue: string;
  readonly buyerMessage: string;
  readonly adminReason: string;

  /**
   * @param {PayPalCaptureFailure} failure What PayPal refused and why.
   */
  constructor(failure: PayPalCaptureFailure) {
    super(failure.adminReason);
    this.name = "PayPalCaptureRefused";
    this.issue = failure.issue;
    this.buyerMessage = failure.buyerMessage;
    this.adminReason = failure.adminReason;
  }
}
