/**
 * The fields of a PayPal capture the webhook needs before it touches Firestore.
 */
export interface WebhookCapture {
  id?: string;
  status?: string;
  amount?: {currency_code?: string; value?: string};
}

/**
 * Tells whether a webhook capture is a completed USD payment with an amount.
 * The webhook writes nothing for any capture this returns false for.
 * @param {WebhookCapture | undefined} capture The capture from the event.
 * @return {boolean} True when the capture is completed, has an id and an
 *   amount, and is in USD.
 */
export function isSupportedWebhookCapture(
  capture: WebhookCapture | undefined,
): capture is WebhookCapture {
  return Boolean(
    capture?.id &&
    capture.status === "COMPLETED" &&
    capture.amount?.value &&
    capture.amount.currency_code === "USD",
  );
}
