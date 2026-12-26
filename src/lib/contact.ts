/*
 * The Foundation's public contact details.
 *
 * Re-exported from the server module so the address the confirmation screen
 * shows and the address the confirmation email asks people to write to are
 * always the same one. The site footer uses it too.
 *
 * There is deliberately no phone number here: the site publishes none, and
 * inventing one for a payment-matching instruction would send people nowhere.
 */
export { FOUNDATION_CONTACT_EMAIL } from "../../functions/src/raceGroupEmail";
