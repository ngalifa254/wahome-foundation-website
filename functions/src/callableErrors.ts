/*
 * Turning a failed callable into something a person can act on.
 *
 * When the browser cannot reach the Cloud Functions at all, the Firebase
 * SDK throws its own placeholder: code "functions/internal" with the
 * message "internal [0]", where 0 is the HTTP status of a request that
 * never completed. That string reached the registration form unchanged,
 * so someone whose wifi dropped mid-submission was told "internal [0]"
 * and had no idea whether their registration had gone through.
 *
 * A genuine server-side failure also arrives as "functions/internal",
 * but with a real message, which is worth showing. So the test is not
 * the code alone: it is the SDK's own placeholder message, plus the
 * codes that only ever mean the round trip failed.
 */

/**
 * The one reassurance both public forms give when the submission never
 * reached the server: nothing was lost, and trying again is safe. One
 * sentence pattern, so the race form and the sponsor form cannot drift apart
 * on the thing a person most needs to be told.
 * @param {string} what What they were submitting, named as they would name it.
 * @return {string} The message to show.
 */
export function unreachableMessage(what: string): string {
  return `We couldn't confirm your ${what}. Your details are still here. ` +
    "Check your connection and try again.";
}

/** Shown whenever a registration never reached the server. */
export const UNREACHABLE_MESSAGE = unreachableMessage("registration");

/** Shown whenever a sponsor enquiry never reached the server. */
export const UNREACHABLE_ENQUIRY_MESSAGE = unreachableMessage("enquiry");

/**
 * Whether this failure means the server was never reached.
 *
 * @param {unknown} error Whatever the callable threw.
 * @return {boolean} True when nothing got through to the server.
 */
export function isUnreachableServer(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = typeof (error as {code?: unknown}).code === "string" ?
    (error as {code: string}).code :
    "";
  const message = typeof (error as {message?: unknown}).message === "string" ?
    (error as {message: string}).message :
    "";

  // The two codes that only ever mean the round trip itself failed.
  if (code === "functions/unavailable") return true;
  if (code === "functions/deadline-exceeded") return true;

  /*
   * The SDK's placeholder, which it uses when there is no response to
   * read a message from: the bare word, optionally followed by the
   * status in brackets. A real server message never looks like this,
   * so a genuine internal error still shows what it said.
   */
  if (code === "functions/internal" &&
    /^internal(\s*\[\d+\])?$/.test(message.trim())) {
    return true;
  }

  // A fetch that never resolved, if it reaches us unwrapped.
  if (!code && /^(TypeError|NetworkError)$/.test(
    String((error as {name?: unknown}).name ?? ""),
  )) {
    return true;
  }

  return false;
}

/**
 * Strips the HTTP status the SDK tacks onto a callable error.
 *
 * The Firebase client appends the status in brackets, so a message
 * written for the person reading it arrives as "Your card was
 * declined. ... [400]". The number means nothing to them and belongs
 * in the logs, not on the page.
 *
 * @param {unknown} error Whatever the callable threw.
 * @param {string} fallback What to say when there is nothing better.
 * @return {string} The message, without the bracketed status.
 */
export function callableMessage(error: unknown, fallback: string): string {
  const raw = error && typeof error === "object" &&
    typeof (error as {message?: unknown}).message === "string" ?
    (error as {message: string}).message :
    "";
  const cleaned = raw.replace(/\s*\[\d+\]\s*$/, "").trim();
  return cleaned || fallback;
}

/**
 * The message to show when a registration submission fails.
 *
 * @param {unknown} error Whatever the callable threw.
 * @param {string} fallback What to say when there is nothing better.
 * @return {string} The message for the person who submitted the form.
 */
export function registrationFailureMessage(
  error: unknown,
  fallback: string,
): string {
  if (isUnreachableServer(error)) return UNREACHABLE_MESSAGE;
  /*
   * Read the message off anything that carries one. A FirebaseError is
   * an Error, but not every thrown thing is, and the server's wording is
   * worth more than a generic fallback wherever it can be found.
   */
  return callableMessage(error, fallback);
}

/**
 * The message to show when a sponsor enquiry fails.
 *
 * The same handling the race form gives a dropped connection, in the sponsor
 * form's own words: the details stay on screen, and the retry carries the
 * same submission id, so trying again cannot file a second enquiry.
 * @param {unknown} error Whatever the callable threw.
 * @param {string} fallback What to say when there is nothing better.
 * @return {string} The message for the person who submitted the form.
 */
export function sponsorFailureMessage(
  error: unknown,
  fallback: string,
): string {
  if (isUnreachableServer(error)) return UNREACHABLE_ENQUIRY_MESSAGE;
  return callableMessage(error, fallback);
}
