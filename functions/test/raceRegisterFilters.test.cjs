"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  GROUP_FILTER_ALL,
  GROUP_FILTER_GROUPS,
  GROUP_FILTER_INDIVIDUALS,
  groupFilterLabel,
  groupFilterOptions,
  groupsAwaitingPayment,
  matchesGroupFilter,
  matchesRegistrationSearch,
  registrationSearchValues,
} = require("../lib/raceRegisterFilters.js");

const group = (overrides) => Object.assign({
  id: "g1",
  groupReference: "MFM-G-1234",
  groupName: "Riverside Runners",
  contactName: "Asha Kimani",
  contactEmail: "asha@example.test",
  contactPhone: "+254700111222",
  paymentStatus: "pending",
  registrationStatus: "active",
}, overrides || {});

const row = (overrides) => Object.assign({
  fullName: "Mary Wanjiku",
  email: "mary@example.test",
  phone: "+254700999888",
  paymentReceipt: "",
  groupId: "g1",
  groupReference: "MFM-G-1234",
}, overrides || {});

test("the filter offers everything, individuals, all groups, then each", () => {
  const options = groupFilterOptions([
    group({id: "g1", groupReference: "MFM-G-1111", groupName: "Alpha"}),
    group({id: "g2", groupReference: "MFM-G-2222", groupName: "Beta"}),
  ]);
  assert.deepEqual(options.map((option) => option.value),
    ["all", "none", "groups", "g1", "g2"]);
  assert.deepEqual(options.map((option) => option.label), [
    "All registrations",
    "Individuals only",
    "All groups",
    "Alpha — MFM-G-1111",
    "Beta — MFM-G-2222",
  ]);
});

test("each group is labelled by name and reference together", () => {
  assert.equal(
    groupFilterLabel(group({groupName: "Riverside Runners"})),
    "Riverside Runners — MFM-G-1234",
  );
});

test("a group with no name is labelled by its reference alone", () => {
  assert.equal(groupFilterLabel(group({groupName: ""})), "MFM-G-1234");
  assert.equal(groupFilterLabel(group({groupName: "   "})), "MFM-G-1234");
});

test("with no groups the filter offers no group entries", () => {
  assert.deepEqual(groupFilterOptions([]).map((option) => option.value),
    ["all", "none"]);
});

test("a cancelled group is not offered as a filter", () => {
  const options = groupFilterOptions([
    group({id: "g1"}),
    group({id: "g2", registrationStatus: "cancelled"}),
  ]);
  assert.deepEqual(options.map((option) => option.value),
    ["all", "none", "groups", "g1"]);
});

test("every cancelled group leaves 'All groups' out too", () => {
  const options = groupFilterOptions([
    group({id: "g1", registrationStatus: "cancelled"}),
  ]);
  assert.deepEqual(options.map((option) => option.value), ["all", "none"]);
});

test("'All registrations' keeps members and individuals alike", () => {
  assert.equal(matchesGroupFilter(row(), GROUP_FILTER_ALL), true);
  assert.equal(
    matchesGroupFilter(row({groupId: undefined}), GROUP_FILTER_ALL), true);
});

test("'Individuals only' drops every group member", () => {
  assert.equal(matchesGroupFilter(row(), GROUP_FILTER_INDIVIDUALS), false);
  assert.equal(
    matchesGroupFilter(row({groupId: undefined}), GROUP_FILTER_INDIVIDUALS),
    true);
  assert.equal(
    matchesGroupFilter(row({groupId: ""}), GROUP_FILTER_INDIVIDUALS), true);
});

test("'All groups' keeps every member and no individual", () => {
  assert.equal(matchesGroupFilter(row(), GROUP_FILTER_GROUPS), true);
  assert.equal(
    matchesGroupFilter(row({groupId: undefined}), GROUP_FILTER_GROUPS), false);
});

test("one group's id keeps only that group's members", () => {
  assert.equal(matchesGroupFilter(row({groupId: "g1"}), "g1"), true);
  assert.equal(matchesGroupFilter(row({groupId: "g2"}), "g1"), false);
  assert.equal(matchesGroupFilter(row({groupId: undefined}), "g1"), false);
});

test("the search reaches the group's name, reference and contact", () => {
  const member = row();
  const owner = group();
  assert.equal(
    matchesRegistrationSearch(member, owner, "Riverside"), true,
    "group name");
  assert.equal(
    matchesRegistrationSearch(member, owner, "MFM-G-1234"), true,
    "group reference");
  assert.equal(
    matchesRegistrationSearch(member, owner, "Asha"), true, "contact name");
  assert.equal(
    matchesRegistrationSearch(member, owner, "asha@example.test"), true,
    "contact email");
  assert.equal(
    matchesRegistrationSearch(member, owner, "254700111222"), true,
    "contact phone");
});

test("the participant's own details still find the row", () => {
  assert.equal(matchesRegistrationSearch(row(), group(), "Wanjiku"), true);
  assert.equal(
    matchesRegistrationSearch(row(), group(), "mary@example.test"), true);
  assert.equal(matchesRegistrationSearch(row(), group(), "700999888"), true);
});

test("the search ignores case and surrounding spaces", () => {
  assert.equal(
    matchesRegistrationSearch(row(), group(), "  riverSIDE  "), true);
  assert.equal(matchesRegistrationSearch(row(), group(), "mfm-g-1234"), true);
});

test("an empty search matches everything", () => {
  assert.equal(matchesRegistrationSearch(row(), group(), ""), true);
  assert.equal(matchesRegistrationSearch(row(), group(), "   "), true);
});

test("a search that matches nothing is not a match", () => {
  assert.equal(matchesRegistrationSearch(row(), group(), "Nairobi"), false);
});

test("an individual row is searched without a group", () => {
  const solo = row({groupId: undefined, groupReference: undefined});
  assert.equal(matchesRegistrationSearch(solo, null, "Wanjiku"), true);
  assert.equal(matchesRegistrationSearch(solo, undefined, "Riverside"), false);
});

test("a group's contact details do not leak into an unrelated row", () => {
  const solo = row({groupId: undefined, groupReference: undefined});
  assert.equal(matchesRegistrationSearch(solo, null, "Asha"), false);
});

test("missing and blank fields are never searchable values", () => {
  const sparse = {fullName: "  ", email: null, phone: undefined};
  assert.deepEqual(registrationSearchValues(sparse, null), []);
  assert.equal(matchesRegistrationSearch(sparse, null, "a"), false);
});

test("groups awaiting payment are the active, unpaid ones", () => {
  const waiting = groupsAwaitingPayment([
    group({id: "pending"}),
    group({id: "paid", paymentStatus: "verified"}),
    group({id: "cancelled", registrationStatus: "cancelled"}),
    group({id: "cancelled-and-paid", registrationStatus: "cancelled",
      paymentStatus: "verified"}),
  ]);
  assert.deepEqual(waiting.map((entry) => entry.id), ["pending"]);
});

const {
  canConfirmGroupByHand,
  groupStatusCounts,
  groupStatusLabel,
  matchesGroupSearch,
  sortGroupsPendingFirst,
} = require("../lib/raceRegisterFilters.js");

test("a PayPal group can never be confirmed by hand", () => {
  assert.equal(canConfirmGroupByHand(group({paymentMethod: "paypal"})), false);
  assert.equal(
    canConfirmGroupByHand(group({paymentMethod: "paypal",
      paymentStatus: "pending"})), false);
});

test("a pending M-Pesa group can be confirmed by hand", () => {
  assert.equal(canConfirmGroupByHand(group({paymentMethod: "mpesa"})), true);
});

test("a paid or cancelled group cannot be confirmed again", () => {
  assert.equal(
    canConfirmGroupByHand(group({paymentStatus: "verified"})), false);
  assert.equal(
    canConfirmGroupByHand(group({registrationStatus: "cancelled"})), false);
});

test("a PayPal group reads as awaiting PayPal, not pending", () => {
  assert.equal(groupStatusLabel(group({paymentMethod: "paypal"})),
    "Awaiting PayPal");
  assert.equal(groupStatusLabel(group({paymentMethod: "mpesa"})), "Pending");
  assert.equal(groupStatusLabel(group({paymentStatus: "verified"})),
    "Confirmed");
  assert.equal(groupStatusLabel(group({registrationStatus: "cancelled"})),
    "Cancelled");
});

test("a cancelled group reads as cancelled whatever it paid", () => {
  assert.equal(
    groupStatusLabel(group({registrationStatus: "cancelled",
      paymentStatus: "verified"})),
    "Cancelled");
});

test("groups are searched by reference, name and contact", () => {
  const entry = group();
  assert.equal(matchesGroupSearch(entry, "MFM-G-1234"), true);
  assert.equal(matchesGroupSearch(entry, "riverside"), true);
  assert.equal(matchesGroupSearch(entry, "Asha"), true);
  assert.equal(matchesGroupSearch(entry, "asha@example.test"), true);
  assert.equal(matchesGroupSearch(entry, "254700111222"), true);
  assert.equal(matchesGroupSearch(entry, "Nairobi"), false);
  assert.equal(matchesGroupSearch(entry, "  "), true);
});

test("pending groups are listed before paid and cancelled ones", () => {
  const ordered = sortGroupsPendingFirst([
    group({id: "paid", paymentStatus: "verified"}),
    group({id: "cancelled", registrationStatus: "cancelled"}),
    group({id: "pending"}),
    group({id: "pending2"}),
  ]);
  assert.deepEqual(ordered.map((entry) => entry.id),
    ["pending", "pending2", "paid", "cancelled"]);
});

test("ordering does not change the array it was given", () => {
  const input = [
    group({id: "paid", paymentStatus: "verified"}),
    group({id: "pending"}),
  ];
  sortGroupsPendingFirst(input);
  assert.deepEqual(input.map((entry) => entry.id), ["paid", "pending"]);
});

test("the group tabs count active groups only", () => {
  const counts = groupStatusCounts([
    group({id: "a"}),
    group({id: "b", paymentStatus: "verified"}),
    group({id: "c", registrationStatus: "cancelled"}),
    group({id: "d", paymentMethod: "paypal"}),
  ]);
  assert.deepEqual(counts, {all: 3, verified: 1, pending: 2});
});

test("the group tab counts always add up", () => {
  const groups = [
    group({id: "a"}), group({id: "b", paymentStatus: "verified"}),
    group({id: "c", registrationStatus: "cancelled"}),
  ];
  const counts = groupStatusCounts(groups);
  assert.equal(counts.verified + counts.pending, counts.all);
});
