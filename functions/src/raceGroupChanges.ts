/*
 * Changing a group after it has been submitted: withdrawing one member, and
 * the figures an admin is shown before committing.
 *
 * Two regimes, decided by whether the group has actually paid:
 *
 *   pending - the money has not moved, so the group is re-priced. The ten
 *             percent survives a group dropping below the minimum, because
 *             the minimum is a rule about submitting, not a condition a group
 *             must keep meeting.
 *
 *   paid    - what was charged is history. The member leaves the head count
 *             but their share stays in the money received, so the recorded
 *             total still matches what was actually taken. Nothing is
 *             refunded and nothing is re-priced.
 *
 * In both regimes the last remaining member cannot be withdrawn: a group of
 * nobody is cancelled, not emptied.
 */
import {priceGroup, type GroupCurrency} from "./raceGroupPricing.js";

/** A stored group member, as these functions need it. */
export interface GroupMemberSummary {
  id: string;
  registrationTier: string;
  memberStatus?: string;
  registrationStatus?: string;
}

/** Why a withdrawal cannot go ahead. */
export type WithdrawalRefusal =
  | "not-a-member"
  | "already-withdrawn"
  | "last-member";

/** The figures an admin sees before committing a withdrawal. */
export interface WithdrawalPreview {
  memberId: string;
  /** True when the group has paid and the money therefore stands. */
  groupHasPaid: boolean;
  previousCount: number;
  newCount: number;
  previousTotal: number;
  newTotal: number;
  currency: GroupCurrency;
  /** The re-priced figures, for a pending group only. */
  repriced: {
    subtotal: number;
    discount: number;
    total: number;
    shares: number[];
    memberIds: string[];
  } | null;
  /** Identifies the group state this preview was taken from. */
  fingerprint: string;
}

/** Thrown when a withdrawal is not allowed. */
export class WithdrawalError extends Error {
  readonly reason: WithdrawalRefusal;

  /**
   * @param {WithdrawalRefusal} reason Why it was refused.
   * @param {string} message What to tell the admin.
   */
  constructor(reason: WithdrawalRefusal, message: string) {
    super(message);
    this.name = "WithdrawalError";
    this.reason = reason;
  }
}

/** Thrown when an M-Pesa code has already confirmed a different group. */
export class MpesaCodeReusedError extends Error {
  readonly ownerGroupId: string;

  /**
   * @param {string} ownerGroupId The group that used the code first.
   * @param {string} ownerReference That group's short reference.
   */
  constructor(ownerGroupId: string, ownerReference: string) {
    super(
      "This M-Pesa code has already confirmed group " +
      `${ownerReference || ownerGroupId}. ` +
      "One payment cannot confirm two groups.",
    );
    this.name = "MpesaCodeReusedError";
    this.ownerGroupId = ownerGroupId;
  }
}

/**
 * Checks that an M-Pesa code has not already confirmed a different group.
 *
 * The Paybill account number is the same for every payer, so the code is the
 * only thing tying a payment to a group. Letting one code confirm two groups
 * would record the same money twice. Confirming the same group again with
 * the same code is allowed, because that is a retry, not a second payment.
 * @param {object|null} existing The stored code record, if there is one.
 * @param {string} groupId The group being confirmed now.
 */
export function assertMpesaCodeUnused(
  existing: {groupId?: unknown; groupReference?: unknown} | null | undefined,
  groupId: string,
): void {
  if (!existing) return;
  const owner = typeof existing.groupId === "string" ? existing.groupId : "";
  if (owner && owner !== groupId) {
    const reference = typeof existing.groupReference === "string" ?
      existing.groupReference :
      "";
    throw new MpesaCodeReusedError(owner, reference);
  }
}

/**
 * Whether a member still counts towards the group.
 * @param {GroupMemberSummary} member The stored member.
 * @return {boolean} True when the member is live.
 */
export function isLiveMember(member: GroupMemberSummary): boolean {
  return member.memberStatus !== "withdrawn" &&
    member.registrationStatus !== "cancelled";
}

/**
 * A short, stable signature of the group state a preview was taken from.
 *
 * The save re-reads the group and compares this. If the membership, the total
 * or the payment status has moved in between, the save is abandoned and a
 * fresh preview is shown, so an admin can never commit against figures that
 * have already changed.
 * @param {object} state The live member ids, total and payment status.
 * @return {string} The signature.
 */
export function groupFingerprint(state: {
  memberIds: readonly string[];
  total: number;
  paymentStatus: string;
}): string {
  const canonical = [
    [...state.memberIds].sort().join(","),
    state.total.toFixed(2),
    state.paymentStatus,
  ].join("|");
  // FNV-1a, enough to notice a change and short enough to pass around.
  let hash = 0x811c9dc5;
  for (let index = 0; index < canonical.length; index += 1) {
    hash ^= canonical.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${hash.toString(16)}-${state.memberIds.length}`;
}

/**
 * Works out what withdrawing one member would do, without changing anything.
 * @param {object} input The group's members, state and currency.
 * @return {WithdrawalPreview} The figures to show before committing.
 */
export function previewMemberWithdrawal(input: {
  members: readonly GroupMemberSummary[];
  memberId: string;
  currency: GroupCurrency;
  currentTotal: number;
  paymentStatus: string;
}): WithdrawalPreview {
  const live = input.members.filter(isLiveMember);
  const target = input.members.find((member) => member.id === input.memberId);
  if (!target) {
    throw new WithdrawalError(
      "not-a-member",
      "That participant is not part of this group.",
    );
  }
  if (!isLiveMember(target)) {
    throw new WithdrawalError(
      "already-withdrawn",
      "That participant has already been withdrawn.",
    );
  }
  if (live.length <= 1) {
    throw new WithdrawalError(
      "last-member",
      "This is the group's last participant. Cancel the whole group instead " +
      "of withdrawing them.",
    );
  }

  const groupHasPaid = input.paymentStatus === "verified";
  const remaining = live.filter((member) => member.id !== input.memberId);
  const fingerprint = groupFingerprint({
    memberIds: live.map((member) => member.id),
    total: input.currentTotal,
    paymentStatus: input.paymentStatus,
  });

  /*
   * A paid group keeps its total: the withdrawn member's share stays in the
   * money received so the record still matches what was taken.
   */
  if (groupHasPaid) {
    return {
      memberId: input.memberId,
      groupHasPaid: true,
      previousCount: live.length,
      newCount: remaining.length,
      previousTotal: input.currentTotal,
      newTotal: input.currentTotal,
      currency: input.currency,
      repriced: null,
      fingerprint,
    };
  }

  const priced = priceGroup(
    remaining.map((member) => member.registrationTier),
    input.currency,
  );
  return {
    memberId: input.memberId,
    groupHasPaid: false,
    previousCount: live.length,
    newCount: remaining.length,
    previousTotal: input.currentTotal,
    newTotal: priced.total,
    currency: input.currency,
    repriced: {
      subtotal: priced.subtotal,
      discount: priced.discount,
      total: priced.total,
      shares: priced.shares,
      memberIds: remaining.map((member) => member.id),
    },
    fingerprint,
  };
}

/**
 * The reason a group cannot be confirmed by hand, or "" when it can be.
 *
 * A PayPal group is never confirmed by hand. Only a capture PayPal itself
 * reports, checked for amount and currency, may mark one paid: a staff
 * member cannot see a PayPal payment from the register, and confirming on
 * a guess records money that may never have arrived. The reconciliation
 * tools are the route, whether or not an order is currently open.
 *
 * Lives here, as a pure function, so the callable and the register share
 * one rule and it can be tested without Firestore.
 *
 * @param {object} group The group's payment and status fields.
 * @param {string} [group.paymentMethod] The rail the group chose.
 * @param {string} [group.paymentProvider] The provider actually used.
 * @param {string} [group.paymentStatus] Whether it is already verified.
 * @param {string} [group.registrationStatus] Whether it is cancelled.
 * @return {string} The refusal in plain words, or "" to allow it.
 */
export function groupHandConfirmRefusal(group: {
  paymentMethod?: string | null;
  paymentProvider?: string | null;
  paymentStatus?: string | null;
  registrationStatus?: string | null;
}): string {
  if (group.registrationStatus === "cancelled") {
    return "This group has been cancelled.";
  }
  if (group.paymentStatus === "verified") {
    return "This group's payment is already confirmed.";
  }
  if (group.paymentMethod === "paypal" || group.paymentProvider === "paypal") {
    return "This group pays by PayPal, so it cannot be confirmed by " +
      "hand. Check the payment with the PayPal reconciliation tools, " +
      "which confirm the group when PayPal reports the capture.";
  }
  return "";
}
