import {fakePayPalAllowed} from "./fakePayPalGuard.js";
import {createFakePayPalFetch} from "./fakePayPal.js";
import {createFirestoreStore} from "./fakePayPalStore.js";
import {
  describePayPalCaptureFailure,
  PayPalCaptureRefused,
} from "./paypalCaptureIssues.js";

/*
 * Which fetch the PayPal calls go through.
 *
 * This is the single seam where the real PayPal is swapped for the
 * local fake, so everything built on top of it — order creation,
 * capture, amount and currency verification, reconciliation, the
 * webhook and the confirmation transactions — is the same code on
 * both sides and is never bypassed.
 *
 * An explicitly injected fetch always wins, because that is how the
 * existing tests supply their own mocks.
 */
let fakeFetch: typeof fetch | null = null;

/**
 * Picks the fetch implementation for a PayPal call.
 *
 * @param {Function} injected A caller-supplied fetch, or undefined.
 * @param {string} mode The configured PAYPAL_MODE.
 * @return {Function} The implementation to use.
 */
function resolveFetch(
  injected: typeof fetch | undefined,
  mode: string | undefined,
): typeof fetch {
  if (injected) return injected;
  if (!fakePayPalAllowed(process.env, mode)) return fetch;
  if (!fakeFetch) fakeFetch = createFakePayPalFetch(createFirestoreStore());
  return fakeFetch;
}

export interface PayPalOrderInput {
  clientId: string;
  clientSecret: string;
  amount: string;
  currency: string;
  reference: string;
  description: string;
  requestId?: string;
  landingPage?: "GUEST_CHECKOUT";
  shippingPreference?: "NO_SHIPPING";
  fetchImpl?: typeof fetch;
}

export interface PayPalOrderResult {
  id: string;
  status?: string;
  /** Present on a capture response. Stored so staff can trace a refund. */
  payer?: {email_address?: string};
  purchase_units?: Array<{
    reference_id?: string;
    custom_id?: string;
    amount?: {currency_code?: string; value?: string};
    payments?: {
      captures?: Array<{
        id?: string;
        status?: string;
        custom_id?: string;
        amount?: {currency_code?: string; value?: string};
      }>;
    };
  }>;
}

export interface PayPalCaptureDetails {
  id: string;
  status?: string;
  custom_id?: string;
  amount?: {currency_code?: string; value?: string};
  supplementary_data?: {
    related_ids?: {order_id?: string};
  };
}

interface PayPalTransactionSearchResult {
  transaction_details?: Array<{
    transaction_info?: {
      transaction_id?: string;
      paypal_reference_id?: string;
      paypal_reference_id_type?: string;
      transaction_status?: string;
      transaction_amount?: {currency_code?: string; value?: string};
    };
  }>;
}

export interface PayPalWebhookEvent {
  id?: string;
  event_type?: string;
  resource?: {
    id?: string;
    status?: string;
    custom_id?: string;
    amount?: {currency_code?: string; value?: string};
    supplementary_data?: {related_ids?: {order_id?: string}};
  };
}

export interface PayPalCaptureVerificationDiagnostics {
  httpStatus: number;
  paypalDebugId: string | null;
  expected: {
    orderStatus: "COMPLETED";
    captureStatus: "COMPLETED";
    reference: string;
    amount: string;
    currency: string;
  };
  received: {
    orderStatus: string | null;
    purchaseUnitReferenceId: string | null;
    purchaseUnitCustomId: string | null;
    captureCustomId: string | null;
    captureStatus: string | null;
    amount: string | null;
    currency: string | null;
  };
  matches: {
    orderStatus: boolean;
    reference: boolean;
    captureStatus: boolean;
    amount: boolean;
    currency: boolean;
  };
}

const paypalBaseUrl = (mode: string | undefined) => mode === "live" ?
  "https://api-m.paypal.com" :
  "https://api-m.sandbox.paypal.com";

/** Gets a PayPal access token for the selected environment.
 * @param {PayPalOrderInput} input Credentials for the PayPal REST app.
 * @param {string} baseUrl PayPal API base URL.
 * @param {Function} fetchImpl Fetch implementation for the request.
 * @return {Promise<string>} The OAuth access token.
 */
async function getAccessToken(
  input: PayPalOrderInput,
  baseUrl: string,
  fetchImpl: typeof fetch,
): Promise<string> {
  const response = await fetchImpl(`${baseUrl}/v1/oauth2/token`, {
    method: "POST",
    headers: {
      "Authorization": `Basic ${Buffer.from(
        `${input.clientId}:${input.clientSecret}`,
      ).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: "grant_type=client_credentials",
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json() as {
    access_token?: string;
    error_description?: string;
  };
  if (!response.ok || !result.access_token) {
    throw new Error(
      result.error_description || "PayPal authentication failed.",
    );
  }
  return result.access_token;
}

/** Creates a PayPal order using server-verified amount and reference data.
 * @param {PayPalOrderInput} input Order details and server credentials.
 * @param {string | undefined} mode PayPal environment: sandbox or live.
 * @return {Promise<PayPalOrderResult>} The created PayPal order.
 */
export async function createPayPalOrder(
  input: PayPalOrderInput,
  mode: string | undefined = "sandbox",
): Promise<PayPalOrderResult> {
  const fetchImpl = resolveFetch(input.fetchImpl, mode);
  const baseUrl = paypalBaseUrl(mode);
  const accessToken = await getAccessToken(input, baseUrl, fetchImpl);
  const response = await fetchImpl(`${baseUrl}/v2/checkout/orders`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${accessToken}`,
      "content-type": "application/json",
      ...(input.requestId ? {"PayPal-Request-Id": input.requestId} : {}),
    },
    body: JSON.stringify({
      intent: "CAPTURE",
      ...(input.shippingPreference ? {
        payment_source: {
          paypal: {
            experience_context: {
              ...(input.landingPage ? {landing_page: input.landingPage} : {}),
              ...(input.shippingPreference ? {
                shipping_preference: input.shippingPreference,
              } : {}),
            },
          },
        },
      } : {}),
      purchase_units: [{
        reference_id: input.reference,
        custom_id: input.reference,
        description: input.description,
        amount: {currency_code: input.currency, value: input.amount},
      }],
    }),
    signal: AbortSignal.timeout(15000),
  });
  const result = await response.json() as PayPalOrderResult & {
    message?: string;
    name?: string;
  };
  if (!response.ok || !result.id) {
    throw new Error(
      result.message || result.name || "PayPal checkout could not be created.",
    );
  }
  return result;
}

/** Captures an approved PayPal order and validates its captured amount.
 * @param {PayPalOrderInput} input Expected order details and
 *   server credentials.
 * @param {string} orderId PayPal order ID returned to the browser.
 * @param {string | undefined} mode PayPal environment: sandbox or live.
 * @param {Function} onVerificationMismatch Optional safe mismatch diagnostics
 *   callback.
 * @return {Promise<PayPalOrderResult | null>} Valid completed payment or null.
 */
export async function capturePayPalOrder(
  input: PayPalOrderInput,
  orderId: string,
  mode: string | undefined = "sandbox",
  onVerificationMismatch?: (
    diagnostics: PayPalCaptureVerificationDiagnostics,
  ) => void,
): Promise<PayPalOrderResult | null> {
  const fetchImpl = resolveFetch(input.fetchImpl, mode);
  const baseUrl = paypalBaseUrl(mode);
  const accessToken = await getAccessToken(input, baseUrl, fetchImpl);
  let response = await fetchImpl(
    `${baseUrl}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`,
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "content-type": "application/json",
        "PayPal-Request-Id": `capture-${orderId}`,
      },
      body: "{}",
      signal: AbortSignal.timeout(15000),
    },
  );
  let result = await response.json() as PayPalOrderResult & {
    message?: string;
    name?: string;
  };
  /*
   * A 422 is PayPal declining to take the money, with one exception:
   * an order captured once already. Only that case is worth re-reading,
   * so an admin retry can verify the completed payment without charging
   * the buyer twice. Every other 422 is a refusal, and re-reading it
   * used to turn "your card was declined" into "the amount did not
   * match": a reason that was both wrong and impossible to act on.
   */
  if (!response.ok && response.status === 422) {
    const failure = describePayPalCaptureFailure(result);
    const orderResponse = await fetchImpl(
      `${baseUrl}/v2/checkout/orders/${encodeURIComponent(orderId)}`,
      {
        method: "GET",
        headers: {"Authorization": `Bearer ${accessToken}`},
        signal: AbortSignal.timeout(15000),
      },
    );
    const order = orderResponse.ok ?
      await orderResponse.json() as PayPalOrderResult :
      null;
    /*
     * The order's own status is the only thing that proves whether
     * money moved. COMPLETED means it did, and this is the retry after
     * a capture that succeeded before verification failed: carry on
     * and verify it rather than charging the buyer again. Anything
     * else is a refusal, named by its issue code.
     */
    if (order?.status === "COMPLETED") {
      response = orderResponse;
      result = order;
    } else {
      throw new PayPalCaptureRefused(failure);
    }
  }
  if (!response.ok) {
    throw new Error(
      result.message || result.name || "PayPal payment could not be captured.",
    );
  }
  const unit = result.purchase_units?.[0];
  const capture = unit?.payments?.captures?.[0];
  const matches = {
    orderStatus: result.status === "COMPLETED",
    // The capture response returns the purchase unit's reference_id. PayPal
    // does not consistently include custom_id in this response.
    reference: unit?.reference_id === input.reference ||
      unit?.custom_id === input.reference ||
      capture?.custom_id === input.reference,
    captureStatus: capture?.status === "COMPLETED",
    amount: capture?.amount?.value === input.amount,
    currency: capture?.amount?.currency_code === input.currency,
  };
  if (Object.values(matches).some((matchesExpected) => !matchesExpected)) {
    onVerificationMismatch?.({
      httpStatus: response.status,
      paypalDebugId: response.headers.get("paypal-debug-id"),
      expected: {
        orderStatus: "COMPLETED",
        captureStatus: "COMPLETED",
        reference: input.reference,
        amount: input.amount,
        currency: input.currency,
      },
      received: {
        orderStatus: result.status ?? null,
        purchaseUnitReferenceId: unit?.reference_id ?? null,
        purchaseUnitCustomId: unit?.custom_id ?? null,
        captureCustomId: capture?.custom_id ?? null,
        captureStatus: capture?.status ?? null,
        amount: capture?.amount?.value ?? null,
        currency: capture?.amount?.currency_code ?? null,
      },
      matches,
    });
    return null;
  }
  return result;
}

/** Retrieves a completed PayPal capture by its merchant transaction ID.
 * @param {PayPalOrderInput} input Server credentials and expected payment data.
 * @param {string} captureId PayPal merchant transaction/capture ID.
 * @param {string | undefined} mode PayPal environment: sandbox or live.
 * @return {Promise<PayPalCaptureDetails>} PayPal capture details.
 */
export async function getPayPalCapture(
  input: PayPalOrderInput,
  captureId: string,
  mode: string | undefined = "sandbox",
): Promise<PayPalCaptureDetails> {
  const fetchImpl = resolveFetch(input.fetchImpl, mode);
  const baseUrl = paypalBaseUrl(mode);
  const accessToken = await getAccessToken(input, baseUrl, fetchImpl);
  const response = await fetchImpl(
    `${baseUrl}/v2/payments/captures/${encodeURIComponent(captureId)}`,
    {
      method: "GET",
      headers: {"Authorization": `Bearer ${accessToken}`},
      signal: AbortSignal.timeout(15000),
    },
  );
  const result = await response.json() as PayPalCaptureDetails & {
    message?: string;
    name?: string;
  };
  if (!response.ok || result.id !== captureId) {
    throw new Error(
      result.message || result.name || "PayPal capture could not be found.",
    );
  }
  return result;
}

/** Retrieves a PayPal order so a caller can see whether it was ever paid.
 *
 * Used before abandoning an order: an order that has any capture, or that
 * PayPal reports as COMPLETED, has taken money and must not be discarded.
 * Unlike getPayPalCapture this asks about the order itself, so it answers even
 * when no capture exists, which is the case this check is for.
 * @param {PayPalOrderInput} input Server credentials.
 * @param {string} orderId The PayPal order ID saved on the record.
 * @param {string | undefined} mode PayPal environment: sandbox or live.
 * @return {Promise<PayPalOrderResult>} The PayPal order as PayPal holds it.
 */
export async function getPayPalOrder(
  input: PayPalOrderInput,
  orderId: string,
  mode: string | undefined = "sandbox",
): Promise<PayPalOrderResult> {
  const fetchImpl = resolveFetch(input.fetchImpl, mode);
  const baseUrl = paypalBaseUrl(mode);
  const accessToken = await getAccessToken(input, baseUrl, fetchImpl);
  const response = await fetchImpl(
    `${baseUrl}/v2/checkout/orders/${encodeURIComponent(orderId)}`,
    {
      method: "GET",
      headers: {"Authorization": `Bearer ${accessToken}`},
      signal: AbortSignal.timeout(15000),
    },
  );
  const result = await response.json() as PayPalOrderResult & {
    message?: string;
    name?: string;
  };
  if (!response.ok || result.id !== orderId) {
    throw new Error(
      result.message || result.name || "PayPal order could not be found.",
    );
  }
  return result;
}

/** Finds the capture transaction for a known PayPal order without asking the
 * donor to copy its transaction ID from a receipt. PayPal transaction search
 * can lag behind a capture, so the signed capture webhook remains the real-time
 * path and callers should present this as an on-demand recovery action.
 * @param {PayPalOrderInput} input Server credentials and expected payment data.
 * @param {string} orderId PayPal order ID saved on the pending record.
 * @param {string | undefined} mode PayPal environment.
 * @return {Promise<string>} The matching PayPal transaction/capture ID.
 */
export async function findPayPalCaptureIdByOrderId(
  input: PayPalOrderInput,
  orderId: string,
  mode: string | undefined = "sandbox",
): Promise<string> {
  const fetchImpl = resolveFetch(input.fetchImpl, mode);
  const baseUrl = paypalBaseUrl(mode);
  const accessToken = await getAccessToken(input, baseUrl, fetchImpl);
  const end = new Date();
  const start = new Date(end.getTime() - 30 * 24 * 60 * 60 * 1000);
  const query = new URLSearchParams({
    transaction_id: orderId,
    start_date: start.toISOString(),
    end_date: end.toISOString(),
    fields: "transaction_info",
    page_size: "100",
  });
  const response = await fetchImpl(
    `${baseUrl}/v1/reporting/transactions?${query.toString()}`,
    {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "PayPal-Enforce-ISO8601-Format": "true",
      },
      signal: AbortSignal.timeout(15000),
    },
  );
  const result = await response.json() as PayPalTransactionSearchResult & {
    message?: string;
    name?: string;
  };
  if (!response.ok) {
    throw new Error(
      result.message || result.name ||
        "PayPal transaction search is unavailable.",
    );
  }

  const matchingIds = new Set(
    (result.transaction_details ?? []).flatMap(
      ({transaction_info: transaction}) => {
        if (!transaction?.transaction_id ||
          transaction.paypal_reference_id !== orderId ||
          transaction.paypal_reference_id_type !== "ODR" ||
          transaction.transaction_status !== "S" ||
          transaction.transaction_amount?.value !== input.amount ||
          transaction.transaction_amount?.currency_code !== input.currency) {
          return [];
        }
        return [transaction.transaction_id];
      },
    ),
  );
  if (matchingIds.size !== 1) {
    throw new Error(matchingIds.size > 1 ?
      "More than one completed PayPal transaction matched this order." :
      "PayPal has not returned a completed transaction for this order yet.");
  }
  return [...matchingIds][0];
}

/** Ensures this PayPal app is subscribed to completed payment captures.
 * @param {PayPalOrderInput} input Server credentials.
 * @param {string} webhookUrl Public Cloud Function webhook URL.
 * @param {string | undefined} mode PayPal environment.
 * @return {Promise<string>} The registered webhook ID.
 */
export async function ensurePayPalCaptureWebhook(
  input: PayPalOrderInput,
  webhookUrl: string,
  mode: string | undefined = "sandbox",
): Promise<string> {
  const fetchImpl = resolveFetch(input.fetchImpl, mode);
  const baseUrl = paypalBaseUrl(mode);
  const accessToken = await getAccessToken(input, baseUrl, fetchImpl);
  const listResponse = await fetchImpl(`${baseUrl}/v1/notifications/webhooks`, {
    headers: {"Authorization": `Bearer ${accessToken}`},
    signal: AbortSignal.timeout(15000),
  });
  const listResult = await listResponse.json() as {
    webhooks?: Array<{id?: string; url?: string}>;
    message?: string;
  };
  if (!listResponse.ok) {
    throw new Error(
      listResult.message ||
        "PayPal webhook subscriptions could not be checked.",
    );
  }
  const existing = listResult.webhooks?.find((webhook) =>
    webhook.url === webhookUrl && webhook.id,
  );
  if (existing?.id) return existing.id;

  const createResponse = await fetchImpl(
    `${baseUrl}/v1/notifications/webhooks`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        url: webhookUrl,
        event_types: [{name: "PAYMENT.CAPTURE.COMPLETED"}],
      }),
      signal: AbortSignal.timeout(15000),
    });
  const createResult = await createResponse.json() as {
    id?: string;
    message?: string;
  };
  if (!createResponse.ok || !createResult.id) {
    throw new Error(
      createResult.message || "PayPal could not register the payment webhook.",
    );
  }
  return createResult.id;
}

/** Verifies a PayPal webhook using PayPal's signature verification API.
 * @param {PayPalOrderInput} input Server credentials.
 * @param {string} webhookId Registered PayPal webhook ID.
 * @param {Record<string, string>} headers PayPal transmission headers.
 * @param {PayPalWebhookEvent} event Original webhook event.
 * @param {string | undefined} mode PayPal environment.
 * @return {Promise<boolean>} Whether PayPal verified the signature.
 */
export async function verifyPayPalWebhook(
  input: PayPalOrderInput,
  webhookId: string,
  headers: Record<string, string>,
  event: PayPalWebhookEvent,
  mode: string | undefined = "sandbox",
): Promise<boolean> {
  const fetchImpl = resolveFetch(input.fetchImpl, mode);
  const baseUrl = paypalBaseUrl(mode);
  const accessToken = await getAccessToken(input, baseUrl, fetchImpl);
  const response = await fetchImpl(
    `${baseUrl}/v1/notifications/verify-webhook-signature`, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${accessToken}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        auth_algo: headers["paypal-auth-algo"],
        cert_url: headers["paypal-cert-url"],
        transmission_id: headers["paypal-transmission-id"],
        transmission_sig: headers["paypal-transmission-sig"],
        transmission_time: headers["paypal-transmission-time"],
        webhook_id: webhookId,
        webhook_event: event,
      }),
      signal: AbortSignal.timeout(15000),
    },
  );
  const result = await response.json() as {
    verification_status?: string;
    message?: string;
  };
  if (!response.ok) {
    throw new Error(
      result.message || "PayPal could not verify the webhook signature.",
    );
  }
  return result.verification_status === "SUCCESS";
}
