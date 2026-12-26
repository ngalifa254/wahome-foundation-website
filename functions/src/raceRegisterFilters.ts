/*
 * The Race Register's group filter and its search.
 *
 * Kept out of the dashboard component so the rules can be tested without a
 * browser, in the same way raceRegisterTotals is.
 *
 * Searching a register that contains groups has to reach the group as well
 * as the person: staff are given a reference or an organisation's name far
 * more often than a runner's name, and a member row stores neither the
 * group's name nor its contact. Both are therefore looked up from the group
 * the row belongs to, so one query finds either.
 */

/** The fields the filter and the search read from a registration row. */
export interface RegisterRow {
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  paymentReceipt?: string | null;
  groupId?: string | null;
  groupReference?: string | null;
}

/** The fields they read from a group. */
export interface RegisterGroup {
  id: string;
  groupReference?: string | null;
  groupName?: string | null;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  paymentStatus?: string;
  paymentMethod?: string;
  registrationStatus?: string;
}

/** One entry in the group filter. */
export interface GroupFilterOption {
  value: string;
  label: string;
}

/** The filter values that are not a group id. */
export const GROUP_FILTER_ALL = "all";
export const GROUP_FILTER_INDIVIDUALS = "none";
export const GROUP_FILTER_GROUPS = "groups";

/**
 * How one group reads in the filter: its name first, because that is what
 * staff are told on the phone, with the reference after it to pick between
 * two groups from the same organisation.
 * @param {RegisterGroup} group The group to label.
 * @return {string} The option label.
 */
export function groupFilterLabel(group: RegisterGroup): string {
  const reference = (group.groupReference || "").trim();
  const name = (group.groupName || "").trim();
  if (name && reference) return `${name} — ${reference}`;
  return reference || name || group.id;
}

/**
 * Builds the group filter's options: everything, individuals only, every
 * group together, then each group on its own.
 *
 * Cancelled groups are left out: filtering to one is a dead end, and their
 * members are still reachable through the status tabs.
 * @param {RegisterGroup[]} groups Every group the register loaded.
 * @return {GroupFilterOption[]} The options, in display order.
 */
export function groupFilterOptions(
  groups: readonly RegisterGroup[],
): GroupFilterOption[] {
  const active = groups.filter(
    (group) => group.registrationStatus !== "cancelled",
  );
  const options: GroupFilterOption[] = [
    {value: GROUP_FILTER_ALL, label: "All registrations"},
    {value: GROUP_FILTER_INDIVIDUALS, label: "Individuals only"},
  ];
  if (active.length > 0) {
    options.push({value: GROUP_FILTER_GROUPS, label: "All groups"});
    for (const group of active) {
      options.push({value: group.id, label: groupFilterLabel(group)});
    }
  }
  return options;
}

/**
 * Whether a row belongs in the view the group filter selects.
 * @param {RegisterRow} row The registration row.
 * @param {string} filter The selected filter value.
 * @return {boolean} True when the row should be shown.
 */
export function matchesGroupFilter(row: RegisterRow, filter: string): boolean {
  if (filter === GROUP_FILTER_ALL) return true;
  if (filter === GROUP_FILTER_INDIVIDUALS) return !row.groupId;
  if (filter === GROUP_FILTER_GROUPS) return Boolean(row.groupId);
  return row.groupId === filter;
}

/**
 * Everything one row can be found by, the group it belongs to included.
 * @param {RegisterRow} row The registration row.
 * @param {RegisterGroup|null|undefined} group Its group, if it has one.
 * @return {string[]} The searchable values, already trimmed of empties.
 */
export function registrationSearchValues(
  row: RegisterRow,
  group?: RegisterGroup | null,
): string[] {
  const values = [
    row.fullName,
    row.email,
    row.phone,
    row.paymentReceipt,
    row.groupReference,
    group?.groupReference,
    group?.groupName,
    group?.contactName,
    group?.contactEmail,
    group?.contactPhone,
  ];
  return values
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter((value) => value !== "");
}

/**
 * Whether a row matches the search box.
 *
 * An empty query matches everything, and matching ignores case and
 * surrounding spaces so a reference pasted from an email still finds its
 * group.
 * @param {RegisterRow} row The registration row.
 * @param {RegisterGroup|null|undefined} group Its group, if it has one.
 * @param {string} query What was typed in the search box.
 * @return {boolean} True when the row should be shown.
 */
export function matchesRegistrationSearch(
  row: RegisterRow,
  group: RegisterGroup | null | undefined,
  query: string,
): boolean {
  const needle = (query || "").trim().toLowerCase();
  if (needle === "") return true;
  return registrationSearchValues(row, group)
    .some((value) => value.toLowerCase().includes(needle));
}

/**
 * The groups a staff member still has to act on: active, not yet paid.
 *
 * These are lifted above the table, because a group that nobody confirms is
 * money the Foundation has not collected, and the table alone buries it
 * among the members.
 * @param {RegisterGroup[]} groups Every group the register loaded.
 * @return {RegisterGroup[]} The groups awaiting payment.
 */
export function groupsAwaitingPayment<T extends RegisterGroup>(
  groups: readonly T[],
): T[] {
  return groups.filter((group) =>
    group.registrationStatus !== "cancelled" &&
    group.paymentStatus !== "verified");
}

/**
 * Whether a group can be marked paid by a staff member.
 *
 * A PayPal group never can. Only a capture PayPal itself reports, checked
 * for amount and currency, may mark one paid; from the register a staff
 * member cannot see a PayPal payment at all, so confirming would be a
 * guess recorded as money. The server refuses it too.
 * @param {RegisterGroup} group The group.
 * @return {boolean} True only for a group that pays by M-Pesa.
 */
export function canConfirmGroupByHand(group: RegisterGroup): boolean {
  return group.paymentMethod !== "paypal" &&
    group.paymentStatus !== "verified" &&
    group.registrationStatus !== "cancelled";
}

/**
 * The status word shown against a group.
 * @param {RegisterGroup} group The group.
 * @return {string} Cancelled, Confirmed, Awaiting PayPal or Pending.
 */
export function groupStatusLabel(group: RegisterGroup): string {
  if (group.registrationStatus === "cancelled") return "Cancelled";
  if (group.paymentStatus === "verified") return "Confirmed";
  return group.paymentMethod === "paypal" ? "Awaiting PayPal" : "Pending";
}

/**
 * Whether a group matches the search box, by reference, name or contact.
 * @param {RegisterGroup} group The group.
 * @param {string} query What was typed in the search box.
 * @return {boolean} True when the group should be shown.
 */
export function matchesGroupSearch(
  group: RegisterGroup,
  query: string,
): boolean {
  const needle = (query || "").trim().toLowerCase();
  if (needle === "") return true;
  return [
    group.groupReference,
    group.groupName,
    group.contactName,
    group.contactEmail,
    group.contactPhone,
  ]
    .map((value) => (typeof value === "string" ? value.trim() : ""))
    .filter((value) => value !== "")
    .some((value) => value.toLowerCase().includes(needle));
}

/**
 * Orders groups so the ones still owed money come first.
 *
 * Staff open this view to collect, and a paid group is a record rather
 * than a task. Cancelled groups sink to the bottom.
 * @param {RegisterGroup[]} groups The groups to order.
 * @return {RegisterGroup[]} A new array, pending first.
 */
export function sortGroupsPendingFirst<T extends RegisterGroup>(
  groups: readonly T[],
): T[] {
  const rank = (group: T): number => {
    if (group.registrationStatus === "cancelled") return 2;
    return group.paymentStatus === "verified" ? 1 : 0;
  };
  return [...groups].sort((left, right) => rank(left) - rank(right));
}

/** How many groups sit in each status tab. */
export interface GroupStatusCounts {
  all: number;
  verified: number;
  pending: number;
}

/**
 * Counts groups per status tab, cancelled ones excluded from every count
 * so the tabs agree with what the table shows.
 * @param {RegisterGroup[]} groups Every group loaded.
 * @return {GroupStatusCounts} The counts for the tabs.
 */
export function groupStatusCounts(
  groups: readonly RegisterGroup[],
): GroupStatusCounts {
  const active = groups.filter(
    (group) => group.registrationStatus !== "cancelled",
  );
  const verified = active.filter(
    (group) => group.paymentStatus === "verified",
  ).length;
  return {
    all: active.length,
    verified,
    pending: active.length - verified,
  };
}
