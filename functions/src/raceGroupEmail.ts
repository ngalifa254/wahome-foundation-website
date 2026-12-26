/*
 * The group confirmation email.
 *
 * Composing it is kept pure and separate from sending it, so the wording can
 * be tested without Firestore and without any risk of a message going out.
 *
 * Nothing here decides whether to send: the caller checks the setting first,
 * and while that setting is off this module is never called at all.
 */

/** The Foundation's public contact address, as the site footer shows it. */
export const FOUNDATION_CONTACT_EMAIL = "info@wahomefoundation.com";

/** One participant as the email lists them. */
export interface GroupEmailParticipant {
  name: string;
  category: string;
  tier: string;
}

/** Everything the email needs. */
export interface GroupEmailInput {
  groupReference: string;
  groupName: string | null;
  contactName: string;
  participants: GroupEmailParticipant[];
  subtotal: number;
  discount: number;
  total: number;
  currency: string;
  paymentStatus: "pending" | "verified";
  paymentMethod: string;
  paybillBusinessNumber: string;
  paybillAccountNumber: string;
}

/** A composed message, ready to queue. */
export interface GroupEmailMessage {
  subject: string;
  text: string;
  html: string;
}

/**
 * Formats an amount with its currency, the way the site writes money.
 * @param {string} currency The currency code.
 * @param {number} amount The amount.
 * @return {string} The formatted amount.
 */
function formatMoney(currency: string, amount: number): string {
  if (currency === "USD") return `USD ${amount.toFixed(2)}`;
  return `KES ${amount.toLocaleString("en-KE")}`;
}

/**
 * Escapes text for inclusion in the HTML part.
 * @param {string} value The raw text.
 * @return {string} The escaped text.
 */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Composes the one email the group contact receives.
 * @param {GroupEmailInput} input The group's details.
 * @return {GroupEmailMessage} The subject, plain text and HTML.
 */
export function composeGroupConfirmationEmail(
  input: GroupEmailInput,
): GroupEmailMessage {
  const paid = input.paymentStatus === "verified";
  const isMpesa = input.paymentMethod === "mpesa";
  const title = input.groupName ?
    `${input.groupName} — Miles for Minds Run 2027` :
    "Miles for Minds Run 2027 group registration";
  const subject = paid ?
    `Payment confirmed — ${input.groupReference}` :
    `Group registration received — ${input.groupReference}`;

  const statusLine = paid ?
    "Your group's payment has been confirmed. Every participant's place is " +
    "secured." :
    "Your group's places are saved and stay pending until the Foundation " +
    "confirms your payment.";

  const paybillLines = !paid && isMpesa ? [
    "",
    "How to pay by M-Pesa:",
    "1. Open M-Pesa and choose Lipa na M-Pesa.",
    "2. Select Pay Bill.",
    `3. Business Number: ${input.paybillBusinessNumber}`,
    `4. Account Number: ${input.paybillAccountNumber}`,
    `5. Enter ${formatMoney(input.currency, input.total)} and complete ` +
      "payment with your PIN.",
    "",
    "The account number is the same for everyone, so once you have paid, " +
    "please send your M-Pesa confirmation code and your group reference " +
    `(${input.groupReference}) to ${FOUNDATION_CONTACT_EMAIL} so we can ` +
    "match your payment to your group.",
  ] : [];

  const participantLines = input.participants.map(
    (participant, index) =>
      `${index + 1}. ${participant.name} — ${participant.category}, ` +
      `${participant.tier}`,
  );

  const text = [
    title,
    "",
    `Hello ${input.contactName},`,
    "",
    statusLine,
    "",
    `Group reference: ${input.groupReference}`,
    `Participants: ${input.participants.length}`,
    "",
    "Participants:",
    ...participantLines,
    "",
    `Subtotal: ${formatMoney(input.currency, input.subtotal)}`,
    `Group discount: -${formatMoney(input.currency, input.discount)}`,
    `Total: ${formatMoney(input.currency, input.total)}`,
    ...paybillLines,
    "",
    `Questions? Reply to this message or write to ${FOUNDATION_CONTACT_EMAIL}.`,
    "",
    "Wahome Foundation",
  ].join("\n");

  const html = [
    `<h1>${escapeHtml(title)}</h1>`,
    `<p>Hello ${escapeHtml(input.contactName)},</p>`,
    `<p>${escapeHtml(statusLine)}</p>`,
    `<p><strong>Group reference: ${escapeHtml(input.groupReference)}</strong>` +
      `<br>Participants: ${input.participants.length}</p>`,
    "<h2>Participants</h2>",
    "<ol>",
    ...input.participants.map(
      (participant) =>
        `<li>${escapeHtml(participant.name)} — ` +
        `${escapeHtml(participant.category)}, ` +
        `${escapeHtml(participant.tier)}</li>`,
    ),
    "</ol>",
    "<h2>Payment</h2>",
    "<table><tbody>",
    `<tr><td>Subtotal</td><td>${escapeHtml(
      formatMoney(input.currency, input.subtotal),
    )}</td></tr>`,
    `<tr><td>Group discount</td><td>-${escapeHtml(
      formatMoney(input.currency, input.discount),
    )}</td></tr>`,
    `<tr><td><strong>Total</strong></td><td><strong>${escapeHtml(
      formatMoney(input.currency, input.total),
    )}</strong></td></tr>`,
    "</tbody></table>",
    ...(paybillLines.length > 0 ?
      [`<p>${escapeHtml(paybillLines.slice(1).join(" "))}</p>`] :
      []),
    "<p>Questions? Reply to this message or write to " +
      `<a href="mailto:${FOUNDATION_CONTACT_EMAIL}">` +
      `${FOUNDATION_CONTACT_EMAIL}</a>.</p>`,
    "<p>Wahome Foundation</p>",
  ].join("\n");

  return {subject, text, html};
}
