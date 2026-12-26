/*
 * A fake PayPal, for local testing only.
 *
 * It stands exactly where the network does: it is a fetch implementation,
 * so it replaces the calls to PayPal and nothing else. Order creation,
 * capture, amount and currency verification, the reconciliation search,
 * the webhook and every confirmation transaction are our own code, and
 * they run here unchanged and for real. If our verification has a hole,
 * these tests find it, because the fake is on the far side of it.
 *
 * It speaks the subset of the PayPal REST API that paypalClient calls,
 * and it holds one piece of state the real PayPal holds too: what became
 * of each order. The buyer chooses that from the fake checkout window,
 * which is what the five outcomes below are.
 *
 * Guarded by fakePayPalAllowed. See fakePayPalGuard for why it cannot
 * reach production.
 */

/** What the buyer chose to do at the fake checkout window. */
export type FakePayPalOutcome =
  /** Approve and pay the right amount. */
  | "pay"
  /** Close the window without paying. */
  | "cancel"
  /** The payment method is refused. */
  | "decline"
  /** PayPal takes a different amount than the one we asked for. */
  | "wrong_amount"
  /** PayPal takes the money, then the response never reaches us. */
  | "lost_connection";

/** Every outcome the fake window may ask for. */
export const FAKE_PAYPAL_OUTCOMES: readonly FakePayPalOutcome[] = [
  "pay", "cancel", "decline", "wrong_amount", "lost_connection",
];

/** An order as the fake PayPal holds it. */
export interface FakePayPalOrder {
  id: string;
  reference: string;
  description: string;
  /** The amount we asked PayPal for. */
  amount: string;
  currency: string;
  status: "CREATED" | "COMPLETED";
  outcome: FakePayPalOutcome;
  captureId?: string;
  /** What was actually taken, which "wrong_amount" makes differ. */
  capturedAmount?: string;
  capturedAt?: number;
}

/** Where the fake keeps its orders between calls. */
export interface FakePayPalStore {
  read(orderId: string): Promise<FakePayPalOrder | null>;
  write(order: FakePayPalOrder): Promise<void>;
  /** Finds an order by the capture it produced. */
  findByCaptureId(captureId: string): Promise<FakePayPalOrder | null>;
}

/** Thrown in place of a network failure, to look like a dropped call. */
export class FakePayPalConnectionLost extends Error {
  /** Looks to a caller exactly like a dropped network call. */
  constructor() {
    super("fetch failed");
    this.name = "TypeError";
  }
}

/**
 * An in-memory store. Used by the tests, and as a fallback.
 *
 * @return {FakePayPalStore} A store holding orders for this process only.
 */
export function createMemoryStore(): FakePayPalStore {
  const orders = new Map<string, FakePayPalOrder>();
  return {
    async read(orderId) {
      return orders.get(orderId) ?? null;
    },
    async write(order) {
      orders.set(order.id, {...order});
    },
    async findByCaptureId(captureId) {
      for (const order of orders.values()) {
        if (order.captureId === captureId) return {...order};
      }
      return null;
    },
  };
}

/**
 * Adds two decimal money strings without going through a float.
 *
 * @param {string} amount The base amount, as PayPal formats it.
 * @param {number} cents How many cents to add.
 * @return {string} The new amount, to two decimal places.
 */
function shiftAmount(amount: string, cents: number): string {
  const base = Math.round(Number(amount) * 100) + cents;
  return (base / 100).toFixed(2);
}

/**
 * Builds a JSON Response the way the PayPal API would.
 *
 * @param {number} status The HTTP status code.
 * @param {unknown} body The JSON body.
 * @return {Response} A fetch Response.
 */
function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
      "paypal-debug-id": "fake-paypal-local",
    },
  });
}

/**
 * A random id in PayPal's shape, marked so it is never mistaken.
 *
 * @param {string} prefix What to put in front of the random part.
 * @return {string} The new id.
 */
const fakeId = (prefix: string) =>
  `${prefix}${Math.random().toString(36).slice(2, 10).toUpperCase()}`;

/**
 * The capture object, as PayPal nests it inside an order.
 *
 * @param {FakePayPalOrder} order The stored order.
 * @return {object} The purchase_units entry for a captured order.
 */
function capturedUnit(order: FakePayPalOrder) {
  return {
    reference_id: order.reference,
    custom_id: order.reference,
    amount: {currency_code: order.currency, value: order.amount},
    payments: {
      captures: [{
        id: order.captureId,
        status: "COMPLETED",
        custom_id: order.reference,
        amount: {
          currency_code: order.currency,
          value: order.capturedAmount ?? order.amount,
        },
      }],
    },
  };
}

/**
 * Builds the fake PayPal as a fetch implementation.
 *
 * @param {FakePayPalStore} store Where orders are kept between calls.
 * @return {Function} A stand-in for fetch against the PayPal API.
 */
export function createFakePayPalFetch(store: FakePayPalStore): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input.toString());
    const path = url.pathname;
    const method = (init?.method ?? "GET").toUpperCase();
    const jsonBody = (): Record<string, unknown> => {
      if (typeof init?.body !== "string" || !init.body) return {};
      try {
        return JSON.parse(init.body) as Record<string, unknown>;
      } catch {
        return {};
      }
    };

    // Authentication. The fake has no credentials to check: the point is
    // to exercise our code, not PayPal's sign-in.
    if (path === "/v1/oauth2/token") {
      return json(200, {access_token: "fake-paypal-token", expires_in: 3600});
    }

    // Create an order.
    if (path === "/v2/checkout/orders" && method === "POST") {
      const body = jsonBody();
      const unit = (body.purchase_units as Array<Record<string, never>>)[0];
      const amount = unit.amount as unknown as {
        currency_code: string; value: string;
      };
      const order: FakePayPalOrder = {
        id: fakeId("FAKE-ORDER-"),
        reference: String(unit.reference_id ?? ""),
        description: String(unit.description ?? ""),
        amount: amount.value,
        currency: amount.currency_code,
        status: "CREATED",
        // Until the buyer presses a button at the fake window, an order
        // is an ordinary one that would be paid in full.
        outcome: "pay",
      };
      await store.write(order);
      return json(201, {id: order.id, status: "CREATED", links: []});
    }

    const captureMatch = /^\/v2\/checkout\/orders\/([^/]+)\/capture$/.exec(
      path,
    );
    if (captureMatch && method === "POST") {
      const order = await store.read(decodeURIComponent(captureMatch[1]));
      if (!order) {
        return json(404, {
          name: "RESOURCE_NOT_FOUND",
          message: "The order was not found.",
        });
      }

      // Already captured. PayPal answers 422, and our client then re-reads
      // the order so an admin retry can verify a payment already taken
      // rather than charging again. That path is exercised here.
      if (order.status === "COMPLETED") {
        return json(422, {
          name: "UNPROCESSABLE_ENTITY",
          message: "The requested action could not be performed.",
          details: [{
            issue: "ORDER_ALREADY_CAPTURED",
            description: "Order already captured.",
          }],
        });
      }

      if (order.outcome === "cancel") {
        // Live PayPal's shape: the reason is in details[0].issue.
        return json(422, {
          name: "UNPROCESSABLE_ENTITY",
          message: "The requested action could not be performed.",
          details: [{
            issue: "ORDER_NOT_APPROVED",
            description: "Payer has not yet approved the order.",
          }],
        });
      }

      if (order.outcome === "decline") {
        // No money moves and the order stays open, so the buyer can try
        // again with another method. PayPal's own wording.
        return json(422, {
          name: "UNPROCESSABLE_ENTITY",
          message: "The requested action could not be performed.",
          details: [{
            issue: "INSTRUMENT_DECLINED",
            description: "The instrument presented was either declined " +
              "by the processor or bank, or it cannot be used for this " +
              "payment.",
          }],
        });
      }

      // Everything below this line takes the money.
      const captured: FakePayPalOrder = {
        ...order,
        status: "COMPLETED",
        captureId: fakeId("FAKE-CAPTURE-"),
        // The whole point of this outcome: PayPal reports a different
        // figure from the one we asked for, and our verification has to
        // notice rather than confirm whatever arrived.
        capturedAmount: order.outcome === "wrong_amount" ?
          shiftAmount(order.amount, -500) :
          order.amount,
        capturedAt: Date.now(),
      };
      await store.write(captured);

      if (order.outcome === "lost_connection") {
        // The money is taken and PayPal knows it; we never hear back.
        // Our record stays pending and only reconciliation can find it,
        // which is exactly the failure this outcome is here to rehearse.
        throw new FakePayPalConnectionLost();
      }

      return json(201, {
        id: captured.id,
        status: "COMPLETED",
        payer: {email_address: "fake.buyer@example.test"},
        purchase_units: [capturedUnit(captured)],
      });
    }

    const orderMatch = /^\/v2\/checkout\/orders\/([^/]+)$/.exec(path);
    if (orderMatch && method === "GET") {
      const order = await store.read(decodeURIComponent(orderMatch[1]));
      if (!order) {
        return json(404, {
          name: "RESOURCE_NOT_FOUND",
          message: "The order was not found.",
        });
      }
      // Whether this order ever took money is the question our withdrawal,
      // cancellation and switch-to-M-Pesa guards ask before they release
      // an order, so a lost-connection order must answer honestly: paid.
      return json(200, order.status === "COMPLETED" ? {
        id: order.id,
        status: "COMPLETED",
        purchase_units: [capturedUnit(order)],
      } : {
        id: order.id,
        status: "CREATED",
        purchase_units: [{
          reference_id: order.reference,
          custom_id: order.reference,
          amount: {currency_code: order.currency, value: order.amount},
        }],
      });
    }

    const captureLookup = /^\/v2\/payments\/captures\/([^/]+)$/.exec(path);
    if (captureLookup && method === "GET") {
      const captureId = decodeURIComponent(captureLookup[1]);
      const order = await store.findByCaptureId(captureId);
      if (!order) {
        return json(404, {
          name: "RESOURCE_NOT_FOUND",
          message: "The capture was not found.",
        });
      }
      return json(200, {
        id: captureId,
        status: "COMPLETED",
        custom_id: order.reference,
        amount: {
          currency_code: order.currency,
          value: order.capturedAmount ?? order.amount,
        },
        supplementary_data: {related_ids: {order_id: order.id}},
      });
    }

    // The transaction search, which is how the admin reconciliation tools
    // find the capture for an order nobody got a receipt for. This is the
    // route back from a lost connection.
    if (path === "/v1/reporting/transactions" && method === "GET") {
      const orderId = url.searchParams.get("transaction_id") ?? "";
      const order = await store.read(orderId);
      if (!order || order.status !== "COMPLETED" || !order.captureId) {
        return json(200, {transaction_details: []});
      }
      return json(200, {
        transaction_details: [{
          transaction_info: {
            transaction_id: order.captureId,
            paypal_reference_id: order.id,
            paypal_reference_id_type: "ODR",
            transaction_status: "S",
            transaction_amount: {
              currency_code: order.currency,
              value: order.capturedAmount ?? order.amount,
            },
          },
        }],
      });
    }

    // Webhook registration and signature checks. The fake has no signing
    // keys, so it registers one webhook and vouches for what it sent.
    if (path === "/v1/notifications/webhooks" && method === "GET") {
      return json(200, {webhooks: []});
    }
    if (path === "/v1/notifications/webhooks" && method === "POST") {
      return json(201, {id: "FAKE-WEBHOOK-LOCAL"});
    }
    if (path === "/v1/notifications/verify-webhook-signature") {
      return json(200, {verification_status: "SUCCESS"});
    }

    return json(404, {
      name: "RESOURCE_NOT_FOUND",
      message: `The fake PayPal does not implement ${method} ${path}.`,
    });
  }) as typeof fetch;
}
