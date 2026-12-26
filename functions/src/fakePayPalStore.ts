/*
 * Where the fake PayPal keeps its orders.
 *
 * Firestore, because each Cloud Function call is its own invocation and
 * the fake has to remember an order between creating it and capturing
 * it, exactly as PayPal would. The emulator's Firestore is wiped with
 * the rest of the local data, so nothing survives a reset.
 *
 * Kept apart from fakePayPal itself so that file stays dependency-free
 * and testable with an in-memory store.
 */

import {getFirestore} from "firebase-admin/firestore";
import type {FakePayPalOrder, FakePayPalStore} from "./fakePayPal.js";

/** Local-only, and named so nobody mistakes it for a real record. */
const COLLECTION = "fakePaypalOrders";

/**
 * A store backed by the emulator's Firestore.
 *
 * @return {FakePayPalStore} The store the fake PayPal reads and writes.
 */
export function createFirestoreStore(): FakePayPalStore {
  const collection = () => getFirestore().collection(COLLECTION);
  return {
    async read(orderId) {
      if (!orderId) return null;
      const snapshot = await collection().doc(orderId).get();
      return snapshot.exists ?
        snapshot.data() as FakePayPalOrder :
        null;
    },
    async write(order) {
      await collection().doc(order.id).set(order);
    },
    async findByCaptureId(captureId) {
      const found = await collection()
        .where("captureId", "==", captureId).limit(1).get();
      return found.empty ?
        null :
        found.docs[0].data() as FakePayPalOrder;
    },
  };
}
