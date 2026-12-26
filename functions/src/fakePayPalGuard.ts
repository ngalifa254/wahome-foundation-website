/*
 * Whether the fake PayPal may stand in for the real one.
 *
 * This is the only thing between a developer's laptop and a payment
 * rail that confirms registrations without taking money, so it is a
 * single pure function with no dependencies: easy to read, and tested
 * directly rather than through the emulator.
 *
 * Three independent conditions, all required. Any one of them failing
 * in production is enough, and production fails all three:
 *
 *   1. FUNCTIONS_EMULATOR is set to "true" only by the Firebase
 *      emulator. A deployed function never sees it.
 *   2. FAKE_PAYPAL must be set to exactly "enabled". It lives in
 *      functions/.env.local, which Firebase loads for the emulator
 *      and never uploads on deploy, and which git ignores.
 *   3. PAYPAL_MODE must not be "live". Even with both flags somehow
 *      forced on, a configuration pointing at real PayPal refuses to
 *      be faked, so the fake can never be what answers for real money.
 */

/** The environment variable that opts a local machine in. */
export const FAKE_PAYPAL_FLAG = "FAKE_PAYPAL";

/** The one value of that variable which turns the fake on. */
export const FAKE_PAYPAL_ON = "enabled";

/**
 * Whether the fake PayPal is allowed to answer in this process.
 *
 * @param {NodeJS.ProcessEnv | Record<string, string | undefined>} env
 *   The process environment to read the two flags from.
 * @param {string | undefined} mode The configured PAYPAL_MODE.
 * @return {boolean} True only when all three conditions hold.
 */
export function fakePayPalAllowed(
  env: Record<string, string | undefined>,
  mode?: string,
): boolean {
  // 1. The Firebase emulator, and nothing else, sets this.
  if (env.FUNCTIONS_EMULATOR !== "true") return false;
  // 2. An explicit, exact opt-in on this machine.
  if (env[FAKE_PAYPAL_FLAG] !== FAKE_PAYPAL_ON) return false;
  // 3. Never stand in front of a live-mode configuration.
  if (mode === "live") return false;
  return true;
}

/**
 * The same decision, phrased for a caller that wants to explain itself.
 *
 * Used by the callable the fake checkout window talks to, so a refusal
 * says which condition failed rather than a bare "not allowed".
 *
 * @param {Record<string, string | undefined>} env The process environment.
 * @param {string | undefined} mode The configured PAYPAL_MODE.
 * @return {string} The reason it is refused, or "" when it is allowed.
 */
export function fakePayPalRefusal(
  env: Record<string, string | undefined>,
  mode?: string,
): string {
  if (env.FUNCTIONS_EMULATOR !== "true") {
    return "The fake PayPal only runs under the Firebase emulator.";
  }
  if (env[FAKE_PAYPAL_FLAG] !== FAKE_PAYPAL_ON) {
    return `The fake PayPal is off. Set ${FAKE_PAYPAL_FLAG}=` +
      `${FAKE_PAYPAL_ON} in functions/.env.local to turn it on.`;
  }
  if (mode === "live") {
    return "The fake PayPal refuses to run while PAYPAL_MODE is live.";
  }
  return "";
}
