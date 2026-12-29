import React, { useCallback, useEffect, useRef, useState } from "react";
import { EmailAuthProvider, reauthenticateWithCredential, sendPasswordResetEmail, updatePassword } from "firebase/auth";
import { httpsCallable } from "firebase/functions";
import { functions } from "../lib/firebase";
import { auth } from "../lib/adminAuth";
import AdminReportsPage from "./AdminReportsPage";
import {Pagination, paginateRows, type AdminPageSize} from "./components/admin/Pagination";
import {useConfirm, type ConfirmRequest} from "./components/admin/ConfirmDialog";
import {findGroupsSharingATotal, summariseRaceMoney} from "../../functions/src/raceRegisterTotals";
import {canConfirmGroupByHand, groupFilterOptions, groupStatusCounts, groupStatusLabel, groupsAwaitingPayment, matchesGroupFilter, matchesGroupSearch, matchesRegistrationSearch, sortGroupsPendingFirst} from "../../functions/src/raceRegisterFilters";
import {groupDiscountPercent} from "../lib/racePricing";
import PasswordInput from "./components/PasswordInput";
import {SearchInput} from "./components/admin/SearchInput";
import {SegmentedControl} from "./components/admin/SegmentedControl";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger} from "./components/ui/dropdown-menu";
import mainLogo from "../imports/mainlogo.png";
import {downloadExcel, type ExcelColumn} from "../lib/excelExport";
import {SPONSORSHIP_PACKAGES, formatSponsorshipUsd, getSponsorshipPackage, recurrenceLabel} from "../lib/sponsorshipPackages";
import {motion, MotionConfig} from "motion/react";
import {
  Users,
  ArrowLeft,
  Handshake,
  Heart,
  Mail,
  X,
  PieChart,
  GraduationCap,
  UserPlus,
  MoreHorizontal,
  Settings as SettingsIcon,
  LogOut,
  UserMinus
} from "lucide-react";
import { useAdminTheme } from "./useAdminTheme";

export interface Registration {
  id: string;
  fullName: string;
  age: number;
  gender?: "male" | "female" | "";
  category: "Children's Fun Run" | "5KM Run/Walk" | "10KM Run" | "21KM Half Marathon";
  registrationTier: string;
  feeKes: number | null;
  feeUsd?: number | null;
  /** The currency of amount: "KES", "USD", or empty for a free entry. */
  currency?: string;
  /** The fee in its own currency. Never combined with another currency. */
  amount?: number | null;
  paypalCaptureId?: string;
  /** An order released by the switch to M-Pesa, kept so the trail survives. */
  abandonedPaypalOrderId?: string;
  beneficiarySchoolName: string;
  schoolRepresentativeName: string;
  schoolRepresentativeEmail: string;
  schoolRepresentativePhone: string;
  email: string;
  phone: string;
  paymentStatus: "verified" | "pending" | "failed";
  paymentMethod?: string;
  paypalOrderId?: string;
  paymentReceipt?: string;
  paymentError?: string;
  registrationStatus?: "active" | "cancelled";
  /** The group this entry belongs to, if any. Actions key on this id. */
  groupId?: string;
  /** The short label staff and the contact quote. Never a lookup key. */
  groupReference?: string;
  memberStatus?: "active" | "withdrawn" | "";
  /** Whether a withdrawn share stays in the money received. */
  countsTowardMoney?: boolean;
  mpesaTransactionCode?: string;
  createdAt: string;
}

/** A group of 5 to 50 participants that pays once, with the discount. */
export interface RaceGroup {
  id: string;
  groupReference: string;
  groupName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  participantCount: number;
  withdrawnCount: number;
  subtotal: number;
  discount: number;
  total: number;
  currency: string;
  paymentMethod: string;
  paymentStatus: "verified" | "pending";
  registrationStatus?: "active" | "cancelled";
  mpesaTransactionCode?: string;
  paymentReceipt?: string;
  paypalOrderId?: string;
  paypalCaptureId?: string;
  paymentReconciliationRequired?: boolean;
  paymentReconciliationReason?: string;
  paymentError?: string;
  createdAt: string;
}

interface ListRegistrationsResponse {
  registrations: Registration[];
}

interface AdminUserManagementAccessResponse {
  canManageUsers: boolean;
  canCreateSuperadmin: boolean;
  role?: "staff" | "superadmin" | null;
  roles?: string[];
  /*
   * What the server says this account may do. Older deployments of the
   * callable do not send it, so an absent list is read as "unknown" and the
   * dashboard falls back to offering the action and letting the server refuse
   * it - which is how it behaved before permissions were named.
   */
  permissions?: string[];
}

interface AdminTeamMember {
  id: string;
  displayName: string;
  email: string;
  role: "staff" | "superadmin";
}

interface CreateAdminUserResponse {
  uid: string;
  email: string;
  displayName: string;
  role: "staff" | "superadmin";
}

export interface GeneralDonation {
  id: string;
  donorName: string;
  donorEmail: string;
  amount: number;
  currency: string;
  paymentStatus: "verified" | "pending" | "failed";
  paymentProvider: string;
  paypalOrderId: string;
  paymentReceipt: string;
  paymentReference: string;
  createdAt: string;
  paymentMethod?: string;
  isTest?: boolean;
}

function removeDuplicateVerifiedDonations(donations: GeneralDonation[]): GeneralDonation[] {
  const seenReceipts = new Set<string>();
  return donations.filter((donation) => {
    if (donation.paymentStatus !== "verified" || !donation.paymentReceipt.trim()) return true;
    const receipt = donation.paymentReceipt.trim().toLowerCase();
    if (seenReceipts.has(receipt)) return false;
    seenReceipts.add(receipt);
    return true;
  });
}

interface ListGeneralDonationsResponse {
  donations: GeneralDonation[];
}

interface ListEventSponsorsResponse {
  sponsors: Sponsor[];
}

export interface SponsorInquiry {
  id: string;
  contactName: string;
  organization: string;
  contactEmail: string;
  contactPhone: string;
  supportMessage: string;
  status: string;
  submittedAt: string;
  /*
   * The sponsorship package, and the pledge that goes with it. An enquiry
   * filed before packages existed carries none of this: the id comes back
   * empty and the amount null, and every place below shows that as plainly
   * not recorded rather than as a package or a figure of zero.
   */
  packageId: string;
  packageName: string;
  pledgedAmountUsd: number | null;
  recurrence: string;
  needsInvoice: boolean;
  billingOrganization: string;
  billingEmail: string;
  /* Set only once staff have moved the enquiry to a different package. */
  packageChangedAt: string;
}

interface ListSponsorInquiriesResponse {
  inquiries: SponsorInquiry[];
}

function formatKshInput(value: string): string {
  const digits = value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function formatKsh(value: unknown): string {
  return (typeof value === "number" && Number.isFinite(value) ? value : 0).toLocaleString("en-US");
}

/*
 * Dates read the way Student Center writes them — "Nov 3, 2026" — rather than
 * the "Nov,03-2026" this used to produce. Nairobi, because that is where the
 * event is and when a staff member says "today" that is the day they mean.
 */
const adminDateFormat = new Intl.DateTimeFormat("en-US", {timeZone: "Africa/Nairobi", month: "short", day: "numeric", year: "numeric"});

function formatAdminDate(value: string): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "Date unavailable";
  return adminDateFormat.format(new Date(value));
}

function nairobiFilenameDate(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

/*
 * A registration's fee, in its own currency.
 *
 * KES and USD figures are never converted and never added: a participant pays
 * one or the other. Older records carry no currency or amount, so those fall
 * back to the shilling fee, which is what every registration used to be.
 */
function formatRegistrationAmount(item: {currency?: string; amount?: number | null; feeKes: number | null}): string {
  const amount = typeof item.amount === "number" ? item.amount : item.feeKes;
  if (amount === null || amount === undefined) return "—";
  if (amount === 0) return "Free";
  const currency = item.currency || "KES";
  return `${currency} ${amount.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
}

/*
 * How the entry fee was paid. "admin_confirmed" was the old label for a
 * Paybill payment found on the statement by staff, so it reads as M-Pesa.
 */
function paymentMethodLabel(method: string | undefined): string {
  if (method === "paypal") return "PayPal";
  if (method === "mpesa" || method === "admin_confirmed") return "M-Pesa";
  if (method === "school_sponsored") return "School";
  return "—";
}

/*
 * A donation records its provider in the same vocabulary a registration uses
 * for its payment method, so it is shown in the same words. Anything this does
 * not recognise is shown as it was stored rather than turned into a dash: an
 * unexpected provider should be visible, not swallowed.
 */
function paymentProviderLabel(provider: string | undefined): string {
  if (!provider) return "—";
  const known = paymentMethodLabel(provider);
  return known === "—" ? provider : known;
}

function getRegistrationFee(_tier: string, fee: unknown): number | null {
  if (typeof fee === "number" && Number.isFinite(fee)) return fee;
  return null;
}

// Firebase reports a request it could not complete (for example, when the local
// Functions emulator is not running) as "internal". Show a plain explanation instead.
function describeLoadError(cause: unknown, fallback: string): string {
  const code = typeof cause === "object" && cause !== null && "code" in cause ? String((cause as {code: unknown}).code) : "";
  const message = cause instanceof Error ? cause.message : "";
  if (code.includes("internal") || code.includes("unavailable") || message === "internal") {
    if (import.meta.env.DEV) return "The server could not complete this request. If you are working locally, start the Firebase emulators (npm.cmd run emulators) and try again.";
    return "The server could not complete this request. Please try again in a moment.";
  }
  return message || fallback;
}

// Records created before package tiers existed have no tier. The server labels them
// "Legacy registration"; the admin UI shows a plain "Not recorded" instead.
function formatRegistrationTier(tier: string | null | undefined): string {
  if (!tier || tier === "Legacy registration") return "Not recorded";
  return tier;
}
// Package line for the details dialog: tier (when recorded) and fee, joined by a single separator.
function describePackage(tier: string | null | undefined, item: {currency?: string; amount?: number | null; feeKes: number | null}): string {
  const parts: string[] = [];
  if (formatRegistrationTier(tier) !== "Not recorded") parts.push(tier as string);
  const fee = formatRegistrationAmount(item);
  parts.push(fee === "—" ? "Price not recorded" : fee);
  return parts.join(" · ");
}
/*
 * The package an enquiry asked for, and the pledge beside it.
 *
 * A pledge is not money received: no report sums these figures, and the
 * column they sit in says "pledged" so a staff member reading the table
 * cannot mistake one for a payment. A package with no fixed amount, and an
 * enquiry filed before packages existed, both show a dash rather than zero.
 */
function formatSponsorPackage(inquiry: {packageName: string; packageId: string}): string {
  return inquiry.packageName || (inquiry.packageId ? inquiry.packageId : "Not recorded");
}

function formatSponsorPledge(amountUsd: number | null): string {
  return typeof amountUsd === "number" && Number.isFinite(amountUsd) ?
    `USD ${amountUsd.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2})}` :
    "\u2014";
}

const menuItemClass = "cursor-pointer rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-muted data-[disabled]:opacity-50";
function paymentStatusLabel(status: "verified" | "pending" | "failed"): string {
  return status === "verified" ? "Payment confirmed" : status === "failed" ? "Payment failed" : "Pending";
}

export interface Sponsor {
  id: string;
  companyName: string;
  contactPerson: string;
  email: string;
  amount: number;
  status: "Confirmed" | "Pledged";
  logoSubmitted: boolean;
  inKindContribution?: string;
}

type DashboardView = "registrations" | "donations" | "sponsors" | "inquiries" | "reports" | "settings";

// One class for every rail item, link or button, so the 64px icon rail and the
// 240px labelled sidebar are the same control at two widths.
/** Shown when an account without payments.paypal.reconcile tries a recovery. */
const PAYPAL_RECONCILE_DENIED =
  "You do not have permission to verify PayPal payments.";

const SIDEBAR_ITEM_CLASS =
  "relative flex h-11 w-full items-center justify-center gap-3 rounded-md text-[15px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:justify-start lg:px-3";

// Settings is reached from the account menu, not the rail, so it is not here.
const NAV_ITEMS: Array<{view: Exclude<DashboardView, "settings">; label: string; icon: typeof Users}> = [
  {view: "registrations", label: "Registrations", icon: Users},
  {view: "sponsors", label: "Sponsors", icon: Handshake},
  {view: "inquiries", label: "Sponsor enquiries", icon: Mail},
  {view: "donations", label: "General donations", icon: Heart},
  {view: "reports", label: "Reports", icon: PieChart},
];

/** Two letters from a display name, or the first two of the email's local part. */
function accountInitialsFor(displayName: string | null | undefined, email: string | null | undefined): string {
  const name = (displayName || "").trim();
  if (name) {
    const parts = name.split(/\s+/).filter(Boolean);
    if (parts.length > 1) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    return parts[0].slice(0, 2).toUpperCase();
  }
  const local = (email || "").split("@")[0] ?? "";
  return (local.slice(0, 2) || "?").toUpperCase();
}

export default function EventRegistrationsDashboard({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const [activeView, setActiveView] = useState<DashboardView>("registrations");
  const previousViewRef = useRef<DashboardView>("registrations");
  const [signOutError, setSignOutError] = useState("");

  useAdminTheme();

  // Replaces window.confirm: see components/admin/ConfirmDialog.
  const [confirm, confirmDialog] = useConfirm();

  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [isLoadingRegistrations, setIsLoadingRegistrations] = useState(true);
  const [registrationLoadError, setRegistrationLoadError] = useState("");

  const [donations, setDonations] = useState<GeneralDonation[]>([]);
  const [isLoadingDonations, setIsLoadingDonations] = useState(false);
  const [donationLoadError, setDonationLoadError] = useState("");
  const [donationActionError, setDonationActionError] = useState("");
  const [selectedDonation, setSelectedDonation] = useState<GeneralDonation | null>(null);
  const [showTestRecords, setShowTestRecords] = useState(false);
  const [donationCurrencyFilter, setDonationCurrencyFilter] = useState("all");

  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [isLoadingSponsors, setIsLoadingSponsors] = useState(true);
  const [sponsorLoadError, setSponsorLoadError] = useState("");
  const [sponsorSaveError, setSponsorSaveError] = useState("");
  const [sponsorEditorOpen, setSponsorEditorOpen] = useState(false);
  const [inquiryEditorOpen, setInquiryEditorOpen] = useState(false);
  const [editingInquiry, setEditingInquiry] = useState<SponsorInquiry | null>(null);
  const [inquiryForm, setInquiryForm] = useState({contactName: "", organization: "", contactEmail: "", contactPhone: "", supportMessage: "", status: "new", needsInvoice: false, billingOrganization: "", billingEmail: "", sponsorshipPackage: "", recurrence: "one_time"});
  const [inquiryPackageFilter, setInquiryPackageFilter] = useState("all");
  const [isSavingInquiry, setIsSavingInquiry] = useState(false);
  const [inquiryActionError, setInquiryActionError] = useState("");
  const [isSavingSponsor, setIsSavingSponsor] = useState(false);
  const [editingSponsor, setEditingSponsor] = useState<Sponsor | null>(null);
  const [sponsorForm, setSponsorForm] = useState({
    companyName: "",
    contactPerson: "",
    email: "",
    amount: "",
    status: "Pledged" as Sponsor["status"],
    logoSubmitted: false,
    inKindContribution: "",
  });

  const [sponsorInquiries, setSponsorInquiries] = useState<SponsorInquiry[]>([]);
  const [isLoadingInquiries, setIsLoadingInquiries] = useState(false);
  const [inquiryLoadError, setInquiryLoadError] = useState("");

  const [activeTab, setActiveTab] = useState<"all" | "verified" | "pending">("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [paymentMethodFilter, setPaymentMethodFilter] = useState<string>("all");
  const [pageSize, setPageSize] = useState<AdminPageSize>(25);
  const [groups, setGroups] = useState<RaceGroup[]>([]);
  const [groupFilter, setGroupFilter] = useState<string>("all");
  /*
   * Participants or groups. Remembered, because a staff member chasing
   * group payments works in that view for a whole session and should not
   * have to choose it again after every reload.
   */
  const [registerView, setRegisterView] = useState<"participants" | "groups">(() => {
    try {
      return window.localStorage.getItem("wahome.registerView") === "groups" ? "groups" : "participants";
    } catch {
      return "participants";
    }
  });
  const [openGroupId, setOpenGroupId] = useState("");
  const [groupActionError, setGroupActionError] = useState("");
  const [groupLoadError, setGroupLoadError] = useState("");
  const [busyGroupId, setBusyGroupId] = useState("");
  /* The group whose confirmation window is open, and what it has collected. */
  const [groupToConfirm, setGroupToConfirm] = useState<RaceGroup | null>(null);
  const [groupConfirmCode, setGroupConfirmCode] = useState("");
  const [groupConfirmError, setGroupConfirmError] = useState("");
  const [registrationPage, setRegistrationPage] = useState(1);
  const [sponsorPage, setSponsorPage] = useState(1);
  const [inquiryPage, setInquiryPage] = useState(1);
  const [donationPage, setDonationPage] = useState(1);
  const [selectedParticipant, setSelectedParticipant] = useState<Registration | null>(null);
  const [registrationsView, setRegistrationsView] = useState<"list" | "summary">("list");
  const [reconcilingPayment, setReconcilingPayment] = useState("");
  const [paymentRecoveryError, setPaymentRecoveryError] = useState("");
  const [paypalCaptureIds, setPaypalCaptureIds] = useState<Record<string, string>>({});
  const [canManageUsers, setCanManageUsers] = useState(false);
  const [canCreateSuperadmin, setCanCreateSuperadmin] = useState(false);
  const [isCheckingUserAccess, setIsCheckingUserAccess] = useState(true);
  /*
   * The permissions the server resolved for this account, or null until the
   * answer arrives (and on an older deployment that does not send them).
   * The server checks every call anyway; this only decides what the dashboard
   * is willing to put on screen and to fire off by itself.
   */
  const [permissions, setPermissions] = useState<ReadonlySet<string> | null>(null);
  /*
   * Whether the dashboard should offer an action at all.
   *
   * Unknown - the answer has not arrived yet, or the deployment does not send
   * it - means yes, because that is what the dashboard did before and because
   * the server refuses anything this is wrong about. It decides what is shown,
   * never what is allowed.
   */
  const may = useCallback(
    (permission: string) => permissions === null || permissions.has(permission),
    [permissions],
  );
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const addUserToggleRef = useRef<HTMLButtonElement>(null);
  const [newAdminName, setNewAdminName] = useState("");
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [newAdminRole, setNewAdminRole] = useState<"staff" | "superadmin">("staff");
  const [isCreatingAdminUser, setIsCreatingAdminUser] = useState(false);
  const [adminUserError, setAdminUserError] = useState("");
  const [adminUserMessage, setAdminUserMessage] = useState("");
  const [pendingSetupEmail, setPendingSetupEmail] = useState("");
  const [isResendingSetupEmail, setIsResendingSetupEmail] = useState(false);
  const [accountRole, setAccountRole] = useState<"staff" | "superadmin" | null>(null);
  const [adminTeam, setAdminTeam] = useState<AdminTeamMember[]>([]);
  const [isLoadingTeam, setIsLoadingTeam] = useState(false);
  const [teamError, setTeamError] = useState("");
  const [teamPage, setTeamPage] = useState(1);
  const [isChangePasswordOpen, setIsChangePasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordMessage, setPasswordMessage] = useState("");
  const [memberToRemove, setMemberToRemove] = useState<AdminTeamMember | null>(null);
  const [isRemovingMember, setIsRemovingMember] = useState(false);
  const [teamMessage, setTeamMessage] = useState("");
  const [removeError, setRemoveError] = useState("");
  const [excelExportError, setExcelExportError] = useState("");

  const loadRegistrations = useCallback(async (quiet = false) => {
    if (!functions) {
      if (!quiet) {
        setRegistrationLoadError("Registrations are unavailable right now.");
        setIsLoadingRegistrations(false);
      }
      return;
    }

    if (!quiet) {
      setIsLoadingRegistrations(true);
      setRegistrationLoadError("");
    }
    try {
      const listRegistrations = httpsCallable<unknown, ListRegistrationsResponse>(functions, "listEventRegistrations");
      const response = await listRegistrations();
      const normalizedRegistrations = response.data.registrations.map((item) => ({
        ...item,
        feeKes: getRegistrationFee(item.registrationTier, item.feeKes),
      }));
      const nextRegistrations = normalizedRegistrations.sort((left, right) => {
        const leftTime = Date.parse(left.createdAt);
        const rightTime = Date.parse(right.createdAt);
        const safeLeftTime = Number.isFinite(leftTime) ? leftTime : Number.NEGATIVE_INFINITY;
        const safeRightTime = Number.isFinite(rightTime) ? rightTime : Number.NEGATIVE_INFINITY;
        return safeRightTime - safeLeftTime;
      });
      setRegistrations((current) => JSON.stringify(current) === JSON.stringify(nextRegistrations) ? current : nextRegistrations);
    } catch (cause) {
      if (!quiet) setRegistrationLoadError(describeLoadError(cause, "Could not load event registrations."));
    } finally {
      if (!quiet) setIsLoadingRegistrations(false);
    }
  }, []);

  const markRegistrationUnpaid = async (item: Registration) => {
    if (!functions || !await confirm({
      title: `Mark ${item.fullName} as unpaid?`,
      body: "Their entry goes back to pending and has to be verified again before it counts.",
      confirmLabel: "Mark unpaid",
    })) return;
    setReconcilingPayment(`admin:${item.id}`);
    setPaymentRecoveryError("");
    try {
      const unconfirm = httpsCallable<{registrationId: string}, {paymentStatus: "pending"}>(functions, "unconfirmRaceRegistration");
      await unconfirm({registrationId: item.id});
      await loadRegistrations();
    } catch (cause) {
      setPaymentRecoveryError(cause instanceof Error ? cause.message : "Could not mark this registration unpaid.");
    } finally {
      setReconcilingPayment("");
    }
  };

  const cancelRegistration = async (item: Registration) => {
    if (!functions || !await confirm({
      title: `Cancel ${item.fullName}'s registration?`,
      body: "It comes off the dashboard. The record and any payment history stay in Firestore, and nothing is refunded here.",
      confirmLabel: "Cancel registration",
      destructive: true,
    })) return;
    setReconcilingPayment(`admin:${item.id}`);
    setPaymentRecoveryError("");
    try {
      const cancel = httpsCallable<{registrationId: string}, {registrationStatus: "cancelled"}>(functions, "cancelRaceRegistration");
      await cancel({registrationId: item.id});
      await loadRegistrations();
    } catch (cause) {
      setPaymentRecoveryError(cause instanceof Error ? cause.message : "Could not cancel this registration.");
    } finally {
      setReconcilingPayment("");
    }
  };

  // Donations that were not taken through PayPal (for example M-Pesa) can be confirmed or unmarked by staff.
  const isPayPalDonation = (item: GeneralDonation) => item.paymentProvider.toLowerCase() === "paypal";
  const changeDonationStatus = async (item: GeneralDonation, action: "confirmGeneralDonation" | "unconfirmGeneralDonation", question: ConfirmRequest) => {
    if (!functions || !await confirm(question)) return;
    setReconcilingPayment(`donation:${item.id}`);
    setDonationActionError("");
    try {
      const change = httpsCallable<{donationId: string}, {paymentStatus: string}>(functions, action);
      await change({donationId: item.id});
      await loadDonations(showTestRecords, true);
    } catch (cause) {
      setDonationActionError(cause instanceof Error ? cause.message : "Could not change this donation.");
    } finally {
      setReconcilingPayment("");
    }
  };

  /**
   * Takes a donation off this list. The document, its payment history and its
   * place in the donation reports are kept, so the confirmation says as much:
   * "delete" here means "stop listing", not "destroy".
   */
  const hideDonation = async (item: GeneralDonation) => {
    if (!functions || !await confirm({
      title: `Remove ${formatCurrencyAmount(item.currency, item.amount)} from ${item.donorName}?`,
      body: "It comes off this list. The donation record and its payment history stay in Firestore and still count towards the reports, but putting the row back needs a Firestore edit.",
      confirmLabel: "Remove from list",
      destructive: true,
    })) return;
    setReconcilingPayment(`donation:${item.id}`);
    setDonationActionError("");
    try {
      const hide = httpsCallable<{donationId: string}, {hidden: true}>(functions, "hideGeneralDonation");
      await hide({donationId: item.id});
      await loadDonations(showTestRecords, true);
    } catch (cause) {
      setDonationActionError(cause instanceof Error ? cause.message : "Could not remove this donation.");
    } finally {
      setReconcilingPayment("");
    }
  };

  const openInquiryEditor = (inquiry: SponsorInquiry) => {
    setInquiryActionError("");
    setEditingInquiry(inquiry);
    setInquiryForm({
      contactName: inquiry.contactName,
      organization: inquiry.organization ?? "",
      contactEmail: inquiry.contactEmail,
      contactPhone: inquiry.contactPhone ?? "",
      supportMessage: inquiry.supportMessage ?? "",
      status: inquiry.status || "new",
      needsInvoice: inquiry.needsInvoice === true,
      billingOrganization: inquiry.billingOrganization ?? "",
      billingEmail: inquiry.billingEmail ?? "",
      sponsorshipPackage: inquiry.packageId ?? "",
      recurrence: inquiry.recurrence || "one_time",
    });
    setInquiryEditorOpen(true);
  };

  const saveInquiry = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!functions || !editingInquiry) return;
    setIsSavingInquiry(true);
    setInquiryActionError("");
    try {
      /*
       * An enquiry with no package recorded keeps none: leaving the chooser
       * on "Not recorded" sends no package at all, rather than asking the
       * server to accept an empty one.
       */
      const {sponsorshipPackage, ...rest} = inquiryForm;
      const save = httpsCallable<{id: string} & Partial<typeof inquiryForm>, {updated: true}>(functions, "updateSponsorInquiry");
      await save({id: editingInquiry.id, ...rest, ...(sponsorshipPackage ? {sponsorshipPackage} : {})});
      setInquiryEditorOpen(false);
      setEditingInquiry(null);
      await loadSponsorInquiries();
    } catch (cause) {
      setInquiryActionError(cause instanceof Error ? cause.message : "Could not save this enquiry.");
    } finally {
      setIsSavingInquiry(false);
    }
  };

  /** Unlike a donation, an enquiry carries no payment, so this really deletes. */
  const deleteInquiry = async (inquiry: SponsorInquiry) => {
    if (!functions || !await confirm({
      title: `Delete the enquiry from ${inquiry.contactName || "this contact"}${inquiry.organization ? ` (${inquiry.organization})` : ""}?`,
      body: "The enquiry and everything on it go for good.",
      confirmLabel: "Delete enquiry",
      destructive: true,
      irreversible: true,
    })) return;
    setIsSavingInquiry(true);
    setInquiryActionError("");
    try {
      const remove = httpsCallable<{id: string}, {deleted: true}>(functions, "deleteSponsorInquiry");
      await remove({id: inquiry.id});
      await loadSponsorInquiries();
    } catch (cause) {
      setInquiryActionError(cause instanceof Error ? cause.message : "Could not delete this enquiry.");
    } finally {
      setIsSavingInquiry(false);
    }
  };

  // PayPal entries with an order are verified from the details dialog, where the capture tools are.
  const verifyFromMenu = async (item: Registration) => {
    if (item.paypalOrderId) {
      setSelectedParticipant(item);
      return;
    }
    await confirmRegistration(item);
  };

  /*
   * Releases an abandoned PayPal order so the entry can be paid by M-Pesa.
   *
   * Offered only on a pending entry that still holds a PayPal order. The
   * server asks PayPal whether that order ever took money and refuses if it
   * did, so this cannot be used to paper over a real payment; after a
   * successful switch the ordinary Confirm payment action works.
   */
  const switchRegistrationToMpesa = async (item: Registration): Promise<void> => {
    if (!functions) return;
    if (!await confirm({
      title: `Switch ${item.fullName}'s registration to M-Pesa?`,
      body:
        `This releases PayPal order ${item.paypalOrderId} so the entry can be paid by Paybill at ${formatRegistrationAmount({currency: "KES", amount: item.feeKes, feeKes: item.feeKes})}.\n\n` +
        "PayPal is checked first: if that order has taken a payment, nothing changes and you should use the reconciliation tools instead.",
      confirmLabel: "Switch to M-Pesa",
    })) return;
    setReconcilingPayment(`admin:${item.id}`);
    setPaymentRecoveryError("");
    try {
      const switchToMpesa = httpsCallable<{registrationId: string}, {paymentMethod: "mpesa"; currency: "KES"; amount: number}>(functions, "switchRaceRegistrationToMpesa");
      await switchToMpesa({registrationId: item.id});
      await loadRegistrations();
    } catch (cause) {
      setPaymentRecoveryError(cause instanceof Error ? cause.message : "Could not switch this registration to M-Pesa.");
    } finally {
      setReconcilingPayment("");
    }
  };

  const confirmRegistration = async (item: Registration): Promise<boolean> => {
    const isSchoolEntry = item.registrationTier === "Beneficiary school student";
    if (!functions || !await confirm({
      title: isSchoolEntry
        ? `Confirm ${item.fullName}'s free beneficiary-school entry?`
        : `Confirm payment for ${item.fullName}?`,
      body: isSchoolEntry
        ? "The entry is marked verified without a payment."
        : `${formatRegistrationTier(item.registrationTier)}, ${formatRegistrationAmount(item) === "—" ? "price unavailable" : formatRegistrationAmount(item)}. Only do this once the payment has been checked.`,
      confirmLabel: "Confirm entry",
    })) return false;
    setReconcilingPayment(`admin:${item.id}`);
    setPaymentRecoveryError("");
    try {
      const confirm = httpsCallable<{registrationId: string}, {paymentStatus: "verified"}>(functions, "confirmRaceRegistration");
      await confirm({registrationId: item.id});
      await loadRegistrations();
      return true;
    } catch (cause) {
      setPaymentRecoveryError(cause instanceof Error ? cause.message : "Could not confirm this registration.");
      return false;
    } finally {
      setReconcilingPayment("");
    }
  };

  const loadSponsors = useCallback(async () => {
    if (!functions) {
      setSponsorLoadError("Sponsors are unavailable right now.");
      setIsLoadingSponsors(false);
      return;
    }

    setIsLoadingSponsors(true);
    setSponsorLoadError("");
    try {
      const listSponsors = httpsCallable<unknown, ListEventSponsorsResponse>(functions, "listEventSponsors");
      const response = await listSponsors();
      setSponsors(response.data.sponsors.map((sponsor) => ({
        ...sponsor,
        amount: typeof sponsor.amount === "number" && Number.isFinite(sponsor.amount) ? sponsor.amount : 0,
      })));
    } catch (cause) {
      setSponsorLoadError(describeLoadError(cause, "Could not load event sponsors."));
    } finally {
      setIsLoadingSponsors(false);
    }
  }, []);

  const loadSponsorInquiries = useCallback(async () => {
    if (!functions) {
      setInquiryLoadError("Sponsor enquiries are unavailable right now.");
      setIsLoadingInquiries(false);
      return;
    }

    setIsLoadingInquiries(true);
    setInquiryLoadError("");
    try {
      const listInquiries = httpsCallable<unknown, ListSponsorInquiriesResponse>(functions, "listSponsorInquiries");
      const response = await listInquiries();
      setSponsorInquiries(response.data.inquiries);
    } catch (cause) {
      setInquiryLoadError(describeLoadError(cause, "Could not load sponsor enquiries."));
    } finally {
      setIsLoadingInquiries(false);
    }
  }, []);

  const loadDonations = useCallback(async (includeTestRecords = false, quiet = false) => {
    if (!functions) {
      if (!quiet) {
        setDonationLoadError("Donations are unavailable right now.");
        setIsLoadingDonations(false);
      }
      return;
    }

    if (!quiet) {
      setIsLoadingDonations(true);
      setDonationLoadError("");
    }
    try {
      const listDonations = httpsCallable<{includeTestRecords?: boolean}, ListGeneralDonationsResponse>(functions, "listGeneralDonations");
      const response = await listDonations({includeTestRecords});
      const normalizedDonations = response.data.donations.map((donation) => ({
        ...donation,
        amount: typeof donation.amount === "number" && Number.isFinite(donation.amount) ? donation.amount : 0,
        donorName: typeof donation.donorName === "string" ? donation.donorName : "Anonymous donor",
        donorEmail: typeof donation.donorEmail === "string" ? donation.donorEmail : "",
        paymentReceipt: typeof donation.paymentReceipt === "string" ? donation.paymentReceipt : "",
        paymentReference: typeof donation.paymentReference === "string" ? donation.paymentReference : donation.id,
        isTest: donation.isTest === true,
      }));
      const nextDonations = removeDuplicateVerifiedDonations(normalizedDonations);
      setDonations((current) => JSON.stringify(current) === JSON.stringify(nextDonations) ? current : nextDonations);
    } catch (cause) {
      if (!quiet) setDonationLoadError(describeLoadError(cause, "Could not load general donations."));
    } finally {
      if (!quiet) setIsLoadingDonations(false);
    }
  }, []);

  /*
   * The only way a PayPal group becomes paid: ask PayPal about the order
   * and let the server verify the amount and currency before it confirms
   * anyone. Nothing here marks money received on a staff member's say-so.
   */
  const reconcileGroupPayPal = async (group: RaceGroup) => {
    if (!functions || !group.paypalOrderId) return;
    if (!may("payments.paypal.reconcile")) {
      setGroupActionError(PAYPAL_RECONCILE_DENIED);
      return;
    }
    setReconcilingPayment(`group:${group.id}`);
    setGroupActionError("");
    try {
      const capture = httpsCallable<
        {groupId: string; orderId: string},
        {paymentStatus: string}
      >(functions, "reconcileRacePayPalCapture");
      await capture({groupId: group.id, orderId: group.paypalOrderId});
      await Promise.all([loadRegistrations(), loadGroups()]);
    } catch (cause) {
      setGroupActionError(cause instanceof Error ? cause.message : "PayPal could not confirm this group's payment.");
    } finally {
      setReconcilingPayment("");
    }
  };

  /*
   * The PayPal recovery path. captureRacePayPalOrder is deliberately
   * unauthenticated - a participant paying their own entry fee is never signed
   * in - so nothing on the server stops a dashboard user from calling it.
   * docs/rbac-audit.md section 6 called that out: this is a staff action
   * riding on a public callable, and the only place it can be gated is here.
   *
   * That makes this check a real one rather than a hint, and the one place in
   * the dashboard where that is true. It is not a substitute for a server
   * check; it is what exists until the recovery path gets an admin-only
   * callable of its own.
   */
  const reconcilePayPalPayment = async (
    id: string,
    orderId: string,
  ) => {
    if (!functions) return;
    if (!may("payments.paypal.reconcile")) {
      setPaymentRecoveryError(PAYPAL_RECONCILE_DENIED);
      return;
    }
    const recoveryKey = `registration:${id}`;
    setReconcilingPayment(recoveryKey);
    setPaymentRecoveryError("");
    try {
      const capture = httpsCallable<
        {registrationId: string; orderId: string},
        {paymentStatus: "verified"; paymentReceipt: string}
      >(functions, "captureRacePayPalOrder");
      await capture({registrationId: id, orderId});
      await loadRegistrations();
    } catch (cause) {
      setPaymentRecoveryError(cause instanceof Error ? cause.message : "Could not verify this PayPal payment.");
    } finally {
      setReconcilingPayment("");
    }
  };

  const reconcileByCaptureId = async (
    id: string,
    automatic = false,
  ) => {
    if (!functions) return;
    if (!may("payments.paypal.reconcile")) {
      setPaymentRecoveryError(PAYPAL_RECONCILE_DENIED);
      return;
    }
    const captureKey = `registration:${id}`;
    const captureId = automatic ? "" : paypalCaptureIds[captureKey]?.trim() ?? "";
    if (!automatic && !/^[A-Z0-9]{10,24}$/i.test(captureId)) {
      setPaymentRecoveryError("Enter the Merchant Transaction ID from the PayPal receipt.");
      return;
    }
    const recoveryKey = `${automatic ? "auto" : "capture"}:${captureKey}`;
    setReconcilingPayment(recoveryKey);
    setPaymentRecoveryError("");
    try {
      const reconcile = httpsCallable<
        {registrationId: string; captureId: string},
        {paymentStatus: "verified"; paymentReceipt: string}
      >(functions, "reconcileRacePayPalCapture");
      await reconcile({registrationId: id, captureId});
      await loadRegistrations();
      setPaypalCaptureIds((current) => ({...current, [captureKey]: ""}));
    } catch (cause) {
      setPaymentRecoveryError(cause instanceof Error ? cause.message : "Could not verify this PayPal capture.");
    } finally {
      setReconcilingPayment("");
    }
  };

  useEffect(() => {
    void loadRegistrations();
    void loadGroups();
    void loadSponsors();
    void loadSponsorInquiries();
    void loadDonations();
  }, [loadDonations, loadRegistrations, loadSponsors, loadSponsorInquiries]);

  useEffect(() => {
    if (!functions) {
      setIsCheckingUserAccess(false);
      return;
    }
    let isCurrent = true;
    const getAccess = httpsCallable<unknown, AdminUserManagementAccessResponse>(functions, "getAdminUserManagementAccessV2");
    void getAccess().then(({data}) => {
      if (!isCurrent) return;
      setCanManageUsers(data.canManageUsers === true);
      setCanCreateSuperadmin(data.canCreateSuperadmin === true);
      setAccountRole(data.role === "superadmin" || data.role === "staff" ? data.role : null);
      setPermissions(Array.isArray(data.permissions) ? new Set(data.permissions) : null);
      setIsCheckingUserAccess(false);
    }).catch((cause) => {
      if (!isCurrent) return;
      setCanManageUsers(false);
      setCanCreateSuperadmin(false);
      setAccountRole(null);
      /*
       * Two different failures, two different answers.
       *
       * permission-denied is the server speaking: this account may not read
       * its own access, so it is given none and the dashboard offers nothing.
       * Anything else - offline, a cold start, a timeout - is not an answer at
       * all, and treating it as "no permissions" would tell a working
       * administrator they had lost access. Unknown falls back to what the
       * dashboard did before permissions existed: offer the action and let
       * the server refuse it.
       */
      const code = (cause as {code?: string} | null)?.code ?? "";
      setPermissions(code === "functions/permission-denied" || code === "permission-denied" ? new Set<string>() : null);
      setIsCheckingUserAccess(false);
    });
    return () => {
      isCurrent = false;
    };
  }, []);

  /*
   * Registering the PayPal webhook is a write to the live PayPal app, and it
   * fired on every dashboard mount for every admin regardless of whether they
   * were allowed to make it - docs/rbac-audit.md section 6 flagged it, because
   * the day payments.paypal.configure becomes a narrower permission this turns
   * into a permission-denied on every page load, swallowed by the catch below
   * and visible only in the console.
   *
   * It now waits for the permission set and runs once, only for an account
   * that holds it. An older deployment that sends no permissions still runs
   * it, exactly as before.
   */
  const hasConfiguredPayPal = useRef(false);
  useEffect(() => {
    if (!functions || isCheckingUserAccess || hasConfiguredPayPal.current) return;
    if (permissions && !permissions.has("payments.paypal.configure")) return;
    hasConfiguredPayPal.current = true;
    const configurePayPal = httpsCallable(functions, "ensurePayPalWebhook");
    void configurePayPal().catch((cause) => {
      console.error("Automatic PayPal verification could not be configured", cause instanceof Error ? cause.message : "unknown error");
    });
  }, [isCheckingUserAccess, permissions]);


  const loadAdminTeam = useCallback(async () => {
    if (!functions) return;
    setIsLoadingTeam(true);
    setTeamError("");
    try {
      const listAdminUsers = httpsCallable<unknown, {users: AdminTeamMember[]}>(functions, "listAdminUsers");
      const {data} = await listAdminUsers();
      setAdminTeam(data.users);
    } catch (cause) {
      setAdminTeam([]);
      setTeamError("Could not load the team. Please try again.");
      console.error("Could not load the admin team", cause instanceof Error ? cause.message : "unknown error");
    } finally {
      setIsLoadingTeam(false);
    }
  }, []);

  useEffect(() => {
    if (activeView === "settings" && canManageUsers) void loadAdminTeam();
  }, [activeView, canManageUsers, loadAdminTeam]);

  useEffect(() => {
    const refreshActivePayments = () => {
      if (activeView === "donations") void loadDonations(showTestRecords, true);
      if (activeView === "registrations") void loadRegistrations(true);
    };
    const timer = window.setInterval(refreshActivePayments, 20000);
    return () => window.clearInterval(timer);
  }, [activeView, loadDonations, loadRegistrations, showTestRecords]);

  // Keep the page from shifting sideways when a scrollbar appears or disappears between views.
  useEffect(() => {
    document.documentElement.style.scrollbarGutter = "stable";
    return () => {
      document.documentElement.style.scrollbarGutter = "";
    };
  }, []);

  // Cancelled entries stay in Firestore for the record, but the dashboard hides
  // them: counts, tabs, the category summary and the Excel export all read this list.
  const activeRegistrations = registrations.filter((item) => item.registrationStatus !== "cancelled");

  /*
   * The money tiles. Summed over every record the server returned, never
   * over the filtered or paginated view, so searching the table cannot
   * change the totals. Confirmed and pending stay separate, and shillings
   * are never added to dollars.
   */
  const moneyTotals = summariseRaceMoney(registrations);
  const sharedTotals = findGroupsSharingATotal(groups);
  const activeGroups = groups.filter((group) => group.registrationStatus !== "cancelled");
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  /* The groups a staff member still has to act on, lifted above the table. */
  const pendingGroups = groupsAwaitingPayment(groups);
  const groupOptions = groupFilterOptions(groups);
  const groupTabCounts = groupStatusCounts(groups);
  /*
   * The groups table: searched and status-filtered by the same controls as
   * the participants table, so the tabs and counts mean the same thing in
   * both views, and ordered so the ones still owed money come first.
   */
  const visibleGroups = sortGroupsPendingFirst(
    groups.filter((group) => group.registrationStatus !== "cancelled")
      .filter((group) => matchesGroupSearch(group, searchTerm))
      .filter((group) => activeTab === "all" ? true :
        activeTab === "verified" ? group.paymentStatus === "verified" :
          group.paymentStatus !== "verified")
      .filter((group) => paymentMethodFilter === "all" ? true :
        (group.paymentMethod === "paypal" ? "PayPal" : "M-Pesa") === paymentMethodFilter),
  );
  const openGroup = openGroupId ? groups.find((group) => group.id === openGroupId) ?? null : null;
  const verifiedCount = activeRegistrations.filter(r => r.paymentStatus === 'verified').length;
  const pendingCount = activeRegistrations.filter(r => r.paymentStatus === 'pending').length;
  const registrationsByCategory = activeRegistrations.reduce<Record<string, {total: number; confirmed: number; pending: number}>>((counts, item) => {
    const count = counts[item.category] ?? {total: 0, confirmed: 0, pending: 0};
    count.total += 1;
    if (item.paymentStatus === "verified") count.confirmed += 1;
    if (item.paymentStatus === "pending") count.pending += 1;
    counts[item.category] = count;
    return counts;
  }, {});
  const confirmedSponsors = sponsors.filter((sponsor) => sponsor.status === "Confirmed");
  const pledgedSponsors = sponsors.filter((sponsor) => sponsor.status === "Pledged");
  const categoryTotals = Object.values(registrationsByCategory).reduce((sum, count) => ({total: sum.total + count.total, confirmed: sum.confirmed + count.confirmed, pending: sum.pending + count.pending}), {total: 0, confirmed: 0, pending: 0});

  const handleSignOut = async () => {
    setSignOutError("");
    try {
      await onSignOut();
    } catch {
      setSignOutError("Could not sign out. Please try again.");
    }
  };

  // Collapse the add-user form once the account is fully set up, keeping the
  // confirmation visible in the Team section. Focus moves back to the toggle
  // because the submit button the admin just used is about to unmount.
  const closeAddUserForm = () => {
    setIsAddUserOpen(false);
    window.requestAnimationFrame(() => addUserToggleRef.current?.focus());
  };

  const handleCreateAdminUser = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!functions) {
      setAdminUserError("User management is unavailable right now.");
      return;
    }
    setIsCreatingAdminUser(true);
    setAdminUserError("");
    setAdminUserMessage("");
    setPendingSetupEmail("");
    const email = newAdminEmail.trim().toLowerCase();
    try {
      const createAdminUser = httpsCallable<
        {displayName: string; email: string; role: "staff" | "superadmin"},
        CreateAdminUserResponse
      >(functions, "createAdminUser");
      const response = await createAdminUser({
        displayName: newAdminName.trim(),
        email,
        role: newAdminRole,
      });
      const createdUser = response.data;
      setNewAdminName("");
      setNewAdminEmail("");
      setNewAdminRole("staff");
      setAdminUserMessage(`${createdUser.displayName} was added as ${createdUser.role}.`);
      void loadAdminTeam();
      if (!auth) {
        setPendingSetupEmail(createdUser.email);
        setAdminUserError("The account was created, but Firebase Auth is unavailable to send the password setup email.");
        return;
      }
      try {
        await sendPasswordResetEmail(auth, createdUser.email);
        setAdminUserMessage(`${createdUser.displayName} was added. A password setup email was sent to ${createdUser.email}.`);
        closeAddUserForm();
      } catch {
        setPendingSetupEmail(createdUser.email);
        setAdminUserError("The account was created, but the password setup email could not be sent. You can retry below.");
      }
    } catch (cause) {
      setAdminUserError(cause instanceof Error ? cause.message : "Could not create the admin account.");
    } finally {
      setIsCreatingAdminUser(false);
    }
  };

  const handleResendSetupEmail = async () => {
    if (!auth || !pendingSetupEmail) return;
    setIsResendingSetupEmail(true);
    setAdminUserError("");
    try {
      await sendPasswordResetEmail(auth, pendingSetupEmail);
      setAdminUserMessage(`A password setup email was sent to ${pendingSetupEmail}.`);
      setPendingSetupEmail("");
      closeAddUserForm();
    } catch {
      setAdminUserError("The password setup email could not be sent. Check Firebase Authentication email settings and try again.");
    } finally {
      setIsResendingSetupEmail(false);
    }
  };

  const resetChangePasswordForm = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmNewPassword("");
    setPasswordError("");
  };

  const handleChangePassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordError("");
    setPasswordMessage("");
    const user = auth?.currentUser;
    if (!user || !user.email) {
      setPasswordError("Your session has ended. Sign in again to change your password.");
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError("Use at least 8 characters for the new password.");
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError("The new passwords do not match.");
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError("Choose a new password that is different from your current one.");
      return;
    }
    setIsChangingPassword(true);
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, currentPassword));
      await updatePassword(user, newPassword);
      resetChangePasswordForm();
      setIsChangePasswordOpen(false);
      setPasswordMessage("Your password was changed. Use the new password next time you sign in.");
    } catch (cause) {
      const code = typeof cause === "object" && cause !== null && "code" in cause ? String((cause as {code: unknown}).code) : "";
      if (code === "auth/wrong-password" || code === "auth/invalid-credential" || code === "auth/invalid-login-credentials") {
        setPasswordError("Your current password is incorrect.");
      } else if (code === "auth/weak-password" || code === "auth/password-does-not-meet-requirements") {
        setPasswordError("That password is too weak. Use a longer password with a mix of letters, numbers, and symbols.");
      } else if (code === "auth/too-many-requests") {
        setPasswordError("Too many attempts. Wait a few minutes and try again.");
      } else {
        setPasswordError("Your password could not be changed. Please try again.");
      }
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleRemoveMember = async () => {
    if (!functions || !memberToRemove) return;
    setIsRemovingMember(true);
    setRemoveError("");
    setTeamMessage("");
    try {
      const removeAdminUser = httpsCallable<{uid: string}, {uid: string; email: string}>(functions, "removeAdminUser");
      await removeAdminUser({uid: memberToRemove.id});
      setTeamMessage(`${teamMemberLabel(memberToRemove)} was removed and can no longer sign in.`);
      setMemberToRemove(null);
      void loadAdminTeam();
    } catch (cause) {
      setRemoveError(cause instanceof Error ? cause.message : "Could not remove this team member.");
    } finally {
      setIsRemovingMember(false);
    }
  };

  const currentUid = auth?.currentUser?.uid ?? "";
  // The team list shows every admin account, including records added outside
  // the dashboard that have no name saved. Those fall back to the email.
  const teamMemberLabel = (member: AdminTeamMember) => member.displayName || member.email || "Unnamed admin";

  const canRemoveMember = (member: AdminTeamMember) =>
    canManageUsers && member.id !== currentUid && (member.role !== "superadmin" || accountRole === "superadmin");

  const openSponsorEditor = (sponsor?: Sponsor) => {
    setSponsorSaveError("");
    setEditingSponsor(sponsor ?? null);
    setSponsorForm(sponsor ? {
      companyName: sponsor.companyName,
      contactPerson: sponsor.contactPerson,
      email: sponsor.email,
      amount: formatKsh(sponsor.amount),
      status: sponsor.status,
      logoSubmitted: sponsor.logoSubmitted,
      inKindContribution: sponsor.inKindContribution ?? "",
    } : {
      companyName: "",
      contactPerson: "",
      email: "",
      amount: "",
      status: "Pledged",
      logoSubmitted: false,
      inKindContribution: "",
    });
    setSponsorEditorOpen(true);
  };

  const saveSponsor = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!functions) {
      setSponsorSaveError("Sponsors are unavailable right now.");
      return;
    }
    setIsSavingSponsor(true);
    setSponsorSaveError("");
    try {
      const save = httpsCallable<{
        id?: string;
        companyName: string;
        contactPerson: string;
        email: string;
        amount: number;
        status: Sponsor["status"];
        logoSubmitted: boolean;
        inKindContribution: string;
      }, {id: string}>(functions, "saveEventSponsor");
      await save({
        ...(editingSponsor ? {id: editingSponsor.id} : {}),
        ...sponsorForm,
        amount: Number(sponsorForm.amount.replace(/,/g, "")),
      });
      setSponsorEditorOpen(false);
      await loadSponsors();
    } catch (cause) {
      setSponsorSaveError(cause instanceof Error ? cause.message : "Could not save this sponsor.");
    } finally {
      setIsSavingSponsor(false);
    }
  };

  const verifySponsor = async (sponsor: Sponsor) => {
    if (!functions) {
      setSponsorSaveError("Sponsors are unavailable right now.");
      return;
    }
    setIsSavingSponsor(true);
    setSponsorSaveError("");
    try {
      const save = httpsCallable<{
        id: string;
        companyName: string;
        contactPerson: string;
        email: string;
        amount: number;
        status: Sponsor["status"];
        logoSubmitted: boolean;
        inKindContribution: string;
      }, {id: string}>(functions, "saveEventSponsor");
      await save({
        id: sponsor.id,
        companyName: sponsor.companyName,
        contactPerson: sponsor.contactPerson,
        email: sponsor.email,
        amount: sponsor.amount,
        status: "Confirmed",
        logoSubmitted: sponsor.logoSubmitted,
        inKindContribution: sponsor.inKindContribution ?? "",
      });
      await loadSponsors();
    } catch (cause) {
      setSponsorSaveError(cause instanceof Error ? cause.message : "Could not verify this sponsor.");
    } finally {
      setIsSavingSponsor(false);
    }
  };

  const deleteSponsor = async (sponsor: Sponsor) => {
    if (!functions || !await confirm({
      title: `Delete ${sponsor.companyName} from the sponsor list?`,
      body: "The sponsor and the amount recorded against them go for good.",
      confirmLabel: "Delete sponsor",
      destructive: true,
      irreversible: true,
    })) return;
    setSponsorSaveError("");
    try {
      const remove = httpsCallable<{id: string}, {deleted: true}>(functions, "deleteEventSponsor");
      await remove({id: sponsor.id});
      await loadSponsors();
    } catch (cause) {
      setSponsorSaveError(cause instanceof Error ? cause.message : "Could not delete this sponsor.");
    }
  };

  /*
   * The groups behind the grouped registrations. Loaded alongside them so
   * the group view and the per-row badges always agree with the table.
   */
  const loadGroups = useCallback(async () => {
    if (!functions) return;
    try {
      const list = httpsCallable<Record<string, never>, {groups: RaceGroup[]}>(functions, "listRaceGroups");
      const result = await list({});
      setGroups(result.data.groups ?? []);
      setGroupLoadError("");
    } catch (cause) {
      /*
       * A silent failure here used to leave the register looking as though
       * there were simply no groups, which is indistinguishable from a
       * broken call. Staff are told instead.
       */
      console.error("Could not load race groups", cause);
      setGroupLoadError(cause instanceof Error ? cause.message : "Groups could not be loaded.");
    }
  }, []);

  /*
   * Confirming a group is one decision about one payment, so it gets one
   * window: who the group is, who paid, who is still in it, what is owed,
   * and the M-Pesa code that ties the payment to this group and no other.
   *
   * A browser prompt could show none of that, and a staff member cannot
   * check a payment they cannot see.
   */
  const openGroupConfirm = (group: RaceGroup) => {
    setGroupActionError("");
    setGroupConfirmCode("");
    setGroupConfirmError("");
    setGroupToConfirm(group);
  };

  /*
   * Whether this member's group may be confirmed by hand. A PayPal group
   * may not: the server refuses it, so the button must not be offered
   * from a member's row or window either.
   */
  const memberGroupConfirmable = (item: Registration) => {
    const group = item.groupId ? groupsById.get(item.groupId) : undefined;
    return Boolean(group) && canConfirmGroupByHand(group as RaceGroup);
  };

  /** Opens the group window from a member's row, never a single-person one. */
  const openGroupConfirmForMember = (item: Registration) => {
    const group = item.groupId ? groupsById.get(item.groupId) : undefined;
    if (!group) {
      setGroupActionError("This member's group could not be loaded. Refresh and try again.");
      return;
    }
    setSelectedParticipant(null);
    openGroupConfirm(group);
  };

  const submitGroupConfirm = async () => {
    const group = groupToConfirm;
    if (!functions || !group) return;
    const isMpesa = group.paymentMethod !== "paypal";
    const code = groupConfirmCode.trim().toUpperCase();
    if (isMpesa && !/^[A-Z0-9]{10}$/.test(code)) {
      setGroupConfirmError("Enter the 10-character M-Pesa confirmation code from the statement.");
      return;
    }
    setGroupConfirmError("");
    setBusyGroupId(group.id);
    try {
      const call = httpsCallable<{groupId: string; mpesaTransactionCode?: string}, {paymentStatus: string; memberCount: number}>(functions, "confirmRaceGroup");
      await call({groupId: group.id, mpesaTransactionCode: isMpesa ? code : undefined});
      setGroupToConfirm(null);
      setGroupConfirmCode("");
      await Promise.all([loadRegistrations(), loadGroups()]);
    } catch (cause) {
      setGroupConfirmError(cause instanceof Error ? cause.message : "Could not confirm this group.");
    } finally {
      setBusyGroupId("");
    }
  };

  const cancelGroup = async (group: RaceGroup) => {
    if (!functions) return;
    setGroupActionError("");
    const paid = group.paymentStatus === "verified";
    const proceed = await confirm({
      title: `Cancel group ${group.groupReference}?`,
      body: paid ?
        `This cancels all ${group.participantCount} participants. The ${formatGroupMoney(group.currency, group.total)} already paid stays in the money received and is not refunded here.` :
        `This cancels all ${group.participantCount} participants. Nothing has been paid, so nothing is owed.`,
      confirmLabel: "Cancel group",
      destructive: true,
    });
    if (!proceed) return;
    setBusyGroupId(group.id);
    try {
      const call = httpsCallable<{groupId: string}, {registrationStatus: string}>(functions, "cancelRaceGroup");
      await call({groupId: group.id});
      await Promise.all([loadRegistrations(), loadGroups()]);
    } catch (cause) {
      setGroupActionError(cause instanceof Error ? cause.message : "Could not cancel this group.");
    } finally {
      setBusyGroupId("");
    }
  };

  /*
   * Withdrawing one participant. The server previews the change first, and
   * the dialog shows the old and the new total before anything is saved. The
   * fingerprint from that preview is handed back on save, so if the group
   * has moved on in the meantime nothing is written.
   */
  const withdrawMember = async (item: Registration) => {
    if (!functions || !item.groupId) return;
    setGroupActionError("");
    setBusyGroupId(item.groupId);
    try {
      const previewCall = httpsCallable<{groupId: string; registrationId: string}, {
        groupHasPaid: boolean; previousCount: number; newCount: number;
        previousTotal: number; newTotal: number; currency: string;
        fingerprint: string; groupReference: string; paymentMethod: string;
      }>(functions, "previewRaceGroupWithdrawal");
      const preview = (await previewCall({groupId: item.groupId, registrationId: item.id})).data;

      const body = preview.groupHasPaid ?
        [
          `${item.fullName} leaves group ${preview.groupReference}, which has already paid.`,
          `The group total stays ${formatGroupMoney(preview.currency, preview.previousTotal)} and their share stays in the money received, so the record still matches what was paid. Nothing is refunded.`,
          `Participants: ${preview.previousCount} to ${preview.newCount}.`,
        ].join("\n\n") :
        [
          `${item.fullName} leaves group ${preview.groupReference}, which has not paid yet.`,
          `Total: ${formatGroupMoney(preview.currency, preview.previousTotal)} to ${formatGroupMoney(preview.currency, preview.newTotal)}. The ${groupDiscountPercent()}% group discount still applies.`,
          `Participants: ${preview.previousCount} to ${preview.newCount}.`,
          preview.paymentMethod === "paypal" ?
            "Any PayPal order open for the old total will be released so it cannot be paid." :
            "Check first that the contact has not already paid the old amount by M-Pesa. If they have, confirm the payment before withdrawing anyone.",
        ].join("\n\n");

      const proceed = await confirm({
        title: `Withdraw ${item.fullName} from ${preview.groupReference}?`,
        body,
        confirmLabel: "Withdraw participant",
        destructive: true,
      });
      if (!proceed) return;

      const call = httpsCallable<{groupId: string; registrationId: string; fingerprint: string}, {participantCount: number}>(functions, "withdrawRaceGroupMember");
      await call({groupId: item.groupId, registrationId: item.id, fingerprint: preview.fingerprint});
      await Promise.all([loadRegistrations(), loadGroups()]);
    } catch (cause) {
      // A stale preview is not an error the admin caused: say what to do.
      const message = cause instanceof Error ? cause.message : "Could not withdraw this participant.";
      setGroupActionError(message);
    } finally {
      setBusyGroupId("");
    }
  };

  const filteredData = activeRegistrations.filter((item) => {
    /*
     * A member row stores neither its group's name nor its contact, so both
     * are read from the group it belongs to: staff are given an organisation
     * or a reference far more often than a runner's name.
     */
    const matchesSearch = matchesRegistrationSearch(
      item, item.groupId ? groupsById.get(item.groupId) : null, searchTerm);

    const matchesTab =
      activeTab === "all" ? true : item.paymentStatus === activeTab;

    const matchesCategory =
      selectedCategory === "all" ? true : item.category === selectedCategory;

    const matchesGroup = matchesGroupFilter(item, groupFilter);

    /*
     * School entries are matched by their own label rather than by fee, so a
     * free entry is never mistaken for an unpaid M-Pesa one.
     */
    const matchesPaymentMethod =
      paymentMethodFilter === "all" ? true :
        paymentMethodLabel(item.paymentMethod) === paymentMethodFilter;

    return matchesSearch && matchesTab && matchesCategory && matchesPaymentMethod && matchesGroup;
  });

  const searchedDonations = donations.filter((item) => {
    const matchesSearch =
      item.donorName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.donorEmail.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.paymentReceipt.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.paymentReference.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesSearch;
  });
  const donationCurrencies = Array.from(new Set(donations.map((item) => item.currency).filter(Boolean))).sort();
  const filteredDonations = searchedDonations.filter((item) => donationCurrencyFilter === "all" || item.currency === donationCurrencyFilter);
  // Totals count verified money only; pending M-Pesa entries are listed but not yet counted.
  const donationTotals = filteredDonations.filter((item) => item.isTest !== true && item.paymentStatus === "verified").reduce<Record<string, {amount: number; count: number}>>((totals, item) => {
    const total = totals[item.currency] ?? {amount: 0, count: 0};
    total.amount += item.amount;
    total.count += 1;
    totals[item.currency] = total;
    return totals;
  }, {});
  /*
   * Confirmed entry fees, grouped by currency and never summed across them:
   * KES and USD are separate money and adding them would invent a figure.
   * Free beneficiary-school entries are not revenue, so they are left out.
   * Cancelled entries are already excluded by activeRegistrations.
   */

  /*
   * Searched by the same box as every other view, and narrowed by package.
   * "Not recorded" is a real choice in that filter, because the enquiries
   * filed before packages existed are the ones a staff member most often
   * wants to pick out and follow up by hand.
   */
  const filteredSponsorInquiries = sponsorInquiries.filter((item) => {
    const query = searchTerm.toLowerCase();
    const matchesSearch = [item.contactName, item.organization, item.contactEmail, item.contactPhone, item.supportMessage, item.status, item.packageName, item.billingOrganization, item.billingEmail]
      .some((value) => (value || "").toLowerCase().includes(query));
    const matchesPackage = inquiryPackageFilter === "all" ? true :
      inquiryPackageFilter === "none" ? !item.packageId :
        item.packageId === inquiryPackageFilter;
    return matchesSearch && matchesPackage;
  });
  const resetAdminPages = () => {
    setRegistrationPage(1);
    setSponsorPage(1);
    setInquiryPage(1);
    setDonationPage(1);
  };
  useEffect(() => {
    resetAdminPages();
  }, [searchTerm, activeTab, selectedCategory, paymentMethodFilter, donationCurrencyFilter]);
  const pageRegistrations = paginateRows(filteredData, registrationPage, pageSize);
  const filteredSponsors = sponsors.filter((item) => {
    const query = searchTerm.toLowerCase();
    return [item.companyName, item.contactPerson, item.email, item.status]
      .some((value) => value.toLowerCase().includes(query));
  });
  const pageSponsors = paginateRows(filteredSponsors, sponsorPage, pageSize);
  const pageInquiries = paginateRows(filteredSponsorInquiries, inquiryPage, pageSize);
  const pageDonations = paginateRows(filteredDonations, donationPage, pageSize);
  /*
   * Four money figures, never mixed, plus a plain count of the records
   * that store no amount. Guessing a figure for an old registration would
   * turn a visible gap into an invisible error, so they are counted out
   * loud instead.
   */
  const renderMoneyTiles = () => (
    <div className="admin-money-tiles">
      <div className="admin-money-tile">
        <span className="admin-money-label">Participants</span>
        <strong className="admin-money-figure">{moneyTotals.participants.toLocaleString("en-US")}</strong>
        <span className="admin-money-note">{moneyTotals.confirmedParticipants} confirmed · {moneyTotals.pendingParticipants} pending{moneyTotals.withdrawn > 0 ? ` · ${moneyTotals.withdrawn} withdrawn` : ""}</span>
      </div>
      <div className="admin-money-tile">
        <span className="admin-money-label">Money received</span>
        <strong className="admin-money-figure">{formatGroupMoney("KES", moneyTotals.confirmed.kes)}</strong>
        <span className="admin-money-note">{formatGroupMoney("USD", moneyTotals.confirmed.usd)}</span>
      </div>
      <div className="admin-money-tile">
        <span className="admin-money-label">Money pending</span>
        <strong className="admin-money-figure">{formatGroupMoney("KES", moneyTotals.pending.kes)}</strong>
        <span className="admin-money-note">{formatGroupMoney("USD", moneyTotals.pending.usd)}</span>
      </div>
      <div className="admin-money-tile">
        <span className="admin-money-label">Not included</span>
        <strong className="admin-money-figure">{moneyTotals.excludedNoAmount}</strong>
        <span className="admin-money-note">{moneyTotals.excludedNoAmount === 0 ? "Every record has a stored amount" : `${moneyTotals.excludedNoAmount === 1 ? "registration has" : "registrations have"} no stored amount, so ${moneyTotals.excludedNoAmount === 1 ? "it is" : "they are"} left out of the money rather than guessed`}</span>
      </div>
    </div>
  );


  /*
   * The groups view: one row per group, pending first, opening in place to
   * show who is in it, how the price was reached and what can be done to
   * it. The cards and the warning band this replaces said the same things
   * twice and pushed the table itself off the screen.
   */
  const renderGroupsTable = () => {
    if (groupLoadError) {
      return <p role="alert" className="admin-note">Groups could not be loaded: {groupLoadError}</p>;
    }
    if (groups.length === 0) {
      return <p className="admin-state-message">No group registrations yet.</p>;
    }
    if (visibleGroups.length === 0) {
      return <p className="admin-state-message">No groups match these filters.</p>;
    }
    return <>
      {groupActionError && <p role="alert" className="admin-note">{groupActionError}</p>}
      <div className="admin-data-table-wrap">
        <table className="admin-data-table">
          <thead>
            <tr>
              <th>Group</th>
              <th className="admin-col-lg">Contact</th>
              <th className="admin-col-md numeric">Participants</th>
              <th className="admin-col-md">Method</th>
              <th className="admin-col-md numeric">Total</th>
              <th className="admin-col-status">Status</th>
              <th className="admin-col-actions">Action</th>
            </tr>
          </thead>
          <tbody>
            {visibleGroups.map((group) => {
              const open = openGroupId === group.id;
              const isMpesa = group.paymentMethod !== "paypal";
              const clash = isMpesa ? (sharedTotals.get(group.id) ?? []) : [];
              const members = registrations.filter((item) => item.groupId === group.id);
              const live = members.filter((item) => item.memberStatus !== "withdrawn" && item.registrationStatus !== "cancelled");
              return (
                <React.Fragment key={group.id}>
                  <tr onClick={() => setOpenGroupId(open ? "" : group.id)} aria-expanded={open} className="admin-group-row">
                    <td>
                      <span className="admin-cell-truncate font-medium text-foreground">{group.groupReference}</span>
                      <span className="admin-cell-sub">{group.groupName || "—"}</span>
                    </td>
                    <td className="admin-col-lg">
                      <span className="admin-cell-truncate" title={group.contactName}>{group.contactName}</span>
                      <span className="admin-cell-truncate admin-cell-sub" title={group.contactPhone}>{group.contactPhone || "—"}</span>
                    </td>
                    <td className="admin-col-md numeric">
                      {group.participantCount}
                      {group.withdrawnCount > 0 && <span className="admin-cell-sub">{group.withdrawnCount} withdrawn</span>}
                    </td>
                    <td className="admin-col-md">{isMpesa ? "M-Pesa" : "PayPal"}</td>
                    <td className="admin-col-md numeric">{formatGroupMoney(group.currency, group.total)}</td>
                    <td className="admin-col-status">
                      <span className="admin-status" data-status={group.paymentStatus === "verified" ? "verified" : "pending"}>{groupStatusLabel(group)}</span>
                    </td>
                    <td className="admin-col-actions" onClick={(event) => event.stopPropagation()}>
                      {canConfirmGroupByHand(group) ? (
                        <button type="button" disabled={busyGroupId === group.id} onClick={() => openGroupConfirm(group)} className="admin-primary-button disabled:opacity-60">
                          {busyGroupId === group.id ? "Working…" : "Confirm payment"}
                        </button>
                      ) : group.paymentStatus !== "verified" && !isMpesa && may("payments.paypal.reconcile") ? (
                        <button type="button" disabled={Boolean(reconcilingPayment) || !group.paypalOrderId} onClick={() => void reconcileGroupPayPal(group)} className="admin-secondary-button disabled:opacity-50" title={group.paypalOrderId ? "Ask PayPal about this order" : "No PayPal order has been started yet"}>
                          {reconcilingPayment === `group:${group.id}` ? "Checking…" : "Verify PayPal"}
                        </button>
                      ) : (
                        <span className="admin-cell-sub">—</span>
                      )}
                    </td>
                  </tr>
                  {open && (
                    <tr className="admin-group-detail-row">
                      <td colSpan={7}>
                        <div className="admin-group-detail">
                          <div>
                            <h4 className="admin-group-members-title">Participants ({live.length})</h4>
                            {live.length === 0 ? <p className="admin-state-message">No active participants.</p> : (
                              <ol className="admin-group-members">
                                {live.map((member) => (
                                  <li key={member.id}>
                                    <span className="admin-group-member-name">{member.fullName}</span>
                                    <span className="admin-group-member-meta">{member.category} · {member.registrationTier} · {formatGroupMoney(member.currency || group.currency, member.amount ?? 0)}</span>
                                  </li>
                                ))}
                              </ol>
                            )}
                            {members.length > live.length && (
                              <p className="admin-state-message">{members.length - live.length} withdrawn or cancelled, not listed.</p>
                            )}
                          </div>
                          <div>
                            <h4 className="admin-group-members-title">Price breakdown</h4>
                            <dl className="admin-group-figures">
                              <div><dt>Contact email</dt><dd>{group.contactEmail || "—"}</dd></div>
                              <div><dt>Subtotal</dt><dd>{formatGroupMoney(group.currency, group.subtotal)}</dd></div>
                              <div><dt>Group discount ({groupDiscountPercent()}%)</dt><dd>−{formatGroupMoney(group.currency, group.discount)}</dd></div>
                              <div className="admin-group-total"><dt>Total</dt><dd>{formatGroupMoney(group.currency, group.total)}</dd></div>
                              {group.mpesaTransactionCode && <div><dt>M-Pesa code</dt><dd>{group.mpesaTransactionCode}</dd></div>}
                              {group.paymentReceipt && <div><dt>Receipt</dt><dd>{group.paymentReceipt}</dd></div>}
                            </dl>
                            {/*
                              * The Paybill account number is shared, so a matching
                              * total is ambiguous. A PayPal group is matched by its
                              * own order, so the note is for M-Pesa groups only.
                              */}
                            {clash.length > 0 && (
                              <p className="admin-group-clash-note">Same total as {clash.join(", ")}. The Paybill account number is the same for every payer, so check the payer phone and the date before confirming.</p>
                            )}
                            {group.paymentReconciliationRequired && (
                              <p role="alert" className="admin-note">Needs reconciliation: {group.paymentReconciliationReason || "a payment arrived that could not be applied automatically."}</p>
                            )}
                          </div>
                          <div className="admin-group-detail-actions">
                            {live.length > 1 && live.map((member) => (
                              <button key={member.id} type="button" disabled={Boolean(busyGroupId)} onClick={() => void withdrawMember(member)} className="admin-quiet-button">
                                Withdraw {member.fullName}
                              </button>
                            ))}
                            {group.registrationStatus !== "cancelled" && (
                              <button type="button" disabled={busyGroupId === group.id} onClick={() => void cancelGroup(group)} className="admin-danger-button disabled:opacity-60">
                                Cancel whole group
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </>;
  };

  const renderRegistrationActions = (item: Registration) => (
    <DropdownMenu><DropdownMenuTrigger asChild><button type="button" aria-label={`Actions for ${item.fullName}`} className="inline-grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><MoreHorizontal className="h-4 w-4" aria-hidden="true" /></button></DropdownMenuTrigger><DropdownMenuContent align="end" className="min-w-[8rem] rounded-md border border-border bg-card p-1 text-foreground shadow-md"><DropdownMenuItem className={menuItemClass} onSelect={() => setSelectedParticipant(item)}>View details</DropdownMenuItem>{/* A group pays once, so no member is verified or cancelled on their own: the group actions do both together, and Withdraw is how one participant leaves. */}{item.groupId && item.registrationStatus !== "cancelled" && item.memberStatus !== "withdrawn" && <DropdownMenuItem disabled={Boolean(busyGroupId)} className={`${menuItemClass} text-destructive`} onSelect={() => void withdrawMember(item)}>{busyGroupId === item.groupId ? "Working…" : "Withdraw from group"}</DropdownMenuItem>}{!item.groupId && item.registrationStatus !== "cancelled" && item.paymentStatus === "pending" && <DropdownMenuItem disabled={Boolean(reconcilingPayment)} className={menuItemClass} onSelect={() => void verifyFromMenu(item)}>{reconcilingPayment === `admin:${item.id}` ? "Verifying…" : "Verify payment"}</DropdownMenuItem>}{/* A group pays once, so a member never opens the single-person payment window: this opens the group window, which confirms everyone together. */}{item.groupId && item.registrationStatus !== "cancelled" && item.memberStatus !== "withdrawn" && item.paymentStatus === "pending" && memberGroupConfirmable(item) && <DropdownMenuItem disabled={Boolean(busyGroupId)} className={menuItemClass} onSelect={() => openGroupConfirmForMember(item)}>Confirm group payment</DropdownMenuItem>}{item.registrationStatus !== "cancelled" && item.paymentStatus === "pending" && Boolean(item.paypalOrderId) && <DropdownMenuItem disabled={Boolean(reconcilingPayment)} className={menuItemClass} onSelect={() => void switchRegistrationToMpesa(item)}>{reconcilingPayment === `admin:${item.id}` ? "Switching…" : "Switch to M-Pesa"}</DropdownMenuItem>}{item.registrationStatus !== "cancelled" && item.paymentStatus === "verified" && (item.paymentMethod === "admin_confirmed" || item.paymentMethod === "school_sponsored") && <DropdownMenuItem disabled={Boolean(reconcilingPayment)} className={menuItemClass} onSelect={() => void markRegistrationUnpaid(item)}>{reconcilingPayment === `admin:${item.id}` ? "Saving…" : "Mark unpaid"}</DropdownMenuItem>}{!item.groupId && item.registrationStatus !== "cancelled" && <><DropdownMenuSeparator className="-mx-1 my-1 h-px bg-border" /><DropdownMenuItem disabled={Boolean(reconcilingPayment)} className={`${menuItemClass} text-destructive`} onSelect={() => void cancelRegistration(item)}>Cancel registration</DropdownMenuItem></>}</DropdownMenuContent></DropdownMenu>
  );
  const renderSponsorActions = (sponsor: Sponsor) => (
    <DropdownMenu><DropdownMenuTrigger asChild><button type="button" aria-label={`Actions for ${sponsor.companyName}`} className="inline-grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><MoreHorizontal className="h-4 w-4" aria-hidden="true" /></button></DropdownMenuTrigger><DropdownMenuContent align="end" className="min-w-[8rem] rounded-md border border-border bg-card p-1 text-foreground shadow-md"><DropdownMenuItem className={menuItemClass} onSelect={() => openSponsorEditor(sponsor)}>View/Edit</DropdownMenuItem>{sponsor.status === "Pledged" && <DropdownMenuItem disabled={isSavingSponsor} className={menuItemClass} onSelect={() => void verifySponsor(sponsor)}>Verify</DropdownMenuItem>}<DropdownMenuSeparator className="-mx-1 my-1 h-px bg-border" /><DropdownMenuItem disabled={isSavingSponsor} className={`${menuItemClass} text-destructive`} onSelect={() => void deleteSponsor(sponsor)}>Delete</DropdownMenuItem></DropdownMenuContent></DropdownMenu>
  );
  const formatGroupMoney = (currency: string, amount: number) => currency === "USD" ?
    `USD ${amount.toFixed(2)}` :
    `KES ${amount.toLocaleString("en-KE")}`;

  const formatCurrencyAmount = (currency: string, amount: number) => `${currency} ${amount.toLocaleString("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;

  /*
   * The export is always participant rows with their full details, in
   * both views. In the groups view it covers the participants of the
   * groups on screen, so what is exported matches what is filtered,
   * without reducing a group to a single summary line.
   */
  const exportRegistrations = registerView === "groups" ?
    (() => {
      const shown = new Set(visibleGroups.map((group) => group.id));
      return activeRegistrations.filter((item) => item.groupId && shown.has(item.groupId));
    })() :
    filteredData;

  const handleExportExcel = async () => {
    setExcelExportError("");
    const date = nairobiFilenameDate();
    const baseColumns: ExcelColumn[] = [
      {header: "Name", key: "name", width: 26},
      {header: "Email", key: "email", width: 32},
      {header: "Amount", key: "amount", width: 16, kind: "number"},
      {header: "Currency", key: "currency", width: 12},
      {header: "Status", key: "status", width: 16},
      {header: "Date (Nairobi)", key: "date", width: 22, kind: "date"},
    ];
    try {
      if (activeView === "registrations") {
        const columns: ExcelColumn[] = [
          ...baseColumns.slice(0, 2),
          {header: "Age", key: "age", width: 10, kind: "integer"},
          {header: "Gender", key: "gender", width: 12},
          {header: "Race Category", key: "category", width: 26},
          {header: "Registration Tier", key: "tier", width: 26},
          {header: "Fee", key: "amount", width: 14, kind: "number"},
          {header: "Currency", key: "currency", width: 12},
          {header: "Beneficiary School", key: "school", width: 32},
          {header: "School Representative", key: "representative", width: 26},
          {header: "Payment Method", key: "method", width: 18},
          {header: "Group Name", key: "groupName", width: 24},
          {header: "Group Reference", key: "groupReference", width: 18},
          {header: "Group Discount", key: "groupDiscount", width: 16, kind: "number"},
          {header: "PayPal Order", key: "paypalOrderId", width: 24},
          {header: "PayPal Capture", key: "paypalCaptureId", width: 24},
          {header: "Receipt", key: "receipt", width: 24},
          {header: "Status", key: "status", width: 16},
          {header: "Registered At (Nairobi)", key: "date", width: 24, kind: "date"},
        ];
        await downloadExcel({
          filename: `wahome-race-register-${date}.xlsx`, sheetName: "Race Register", title: "Race Register",
          columns,
          rows: exportRegistrations.map((item) => ({
            name: item.fullName, email: item.email, age: item.age, gender: item.gender || "", category: item.category,
            tier: formatRegistrationTier(item.registrationTier),
            // The amount stays a real number in its own currency column, so a
            // spreadsheet cannot be made to add shillings to dollars.
            amount: typeof item.amount === "number" ? item.amount : item.feeKes ?? "",
            currency: item.currency || (item.feeKes === null ? "" : "KES"),
            school: item.beneficiarySchoolName,
            representative: item.schoolRepresentativeName, method: paymentMethodLabel(item.paymentMethod),
            // The group's name and reference, and that group's discount in
            // its own currency, so no row has to invent a figure.
            groupName: groups.find((group) => group.id === item.groupId)?.groupName || "",
            groupReference: item.groupReference || "",
            groupDiscount: item.groupId ? (groups.find((group) => group.id === item.groupId)?.discount ?? "") : "",
            paypalOrderId: item.paypalOrderId || item.abandonedPaypalOrderId || "",
            paypalCaptureId: item.paypalCaptureId || "",
            receipt: item.paymentReceipt || "",
            status: item.paymentStatus, date: item.createdAt,
          })),
        });
      } else if (activeView === "sponsors") {
        await downloadExcel({
          filename: `wahome-sponsors-${date}.xlsx`, sheetName: "Sponsors", title: "Event Sponsors",
          columns: [
            {header: "Organization", key: "organization", width: 34},
            {header: "Contact Person", key: "contact", width: 26},
            {header: "Email", key: "email", width: 32},
            {header: "Amount", key: "amount", width: 16, kind: "number"},
            {header: "Currency", key: "currency", width: 12},
            {header: "Status", key: "status", width: 16},
            {header: "Logo Submitted", key: "logoSubmitted", width: 18},
          ],
          rows: sponsors.map((item) => ({
            organization: item.companyName, contact: item.contactPerson, email: item.email, amount: item.amount,
            currency: "KES", status: item.status, logoSubmitted: item.logoSubmitted ? "Yes" : "No",
          })),
        });
      } else if (activeView === "inquiries") {
        await downloadExcel({
          filename: `wahome-sponsor-enquiries-${date}.xlsx`, sheetName: "Sponsor Enquiries", title: "Sponsor Enquiries",
          columns: [
            {header: "Contact Name", key: "contact", width: 26},
            {header: "Organization", key: "organization", width: 34},
            {header: "Email", key: "email", width: 32},
            {header: "Phone", key: "phone", width: 20},
            {header: "Package", key: "package", width: 26},
            // A pledge, not a payment: the header says so, and no sheet in
            // this workbook adds it to anything.
            {header: "Pledged Amount", key: "pledged", width: 18, kind: "number"},
            {header: "Currency", key: "currency", width: 12},
            {header: "Commitment", key: "commitment", width: 16},
            {header: "Invoice Requested", key: "invoice", width: 18},
            {header: "Billing Organisation", key: "billingOrganization", width: 34},
            {header: "Billing Email", key: "billingEmail", width: 32},
            {header: "Support Message", key: "message", width: 60},
            {header: "Status", key: "status", width: 16},
            {header: "Submitted At (Nairobi)", key: "date", width: 24, kind: "date"},
          ],
          rows: filteredSponsorInquiries.map((item) => ({
            contact: item.contactName, organization: item.organization, email: item.contactEmail, phone: item.contactPhone,
            package: formatSponsorPackage(item),
            // Blank, never 0, for a package with no fixed amount and for an
            // enquiry filed before packages existed: a zero in a money column
            // would read as a pledge of nothing rather than no pledge yet.
            pledged: typeof item.pledgedAmountUsd === "number" ? item.pledgedAmountUsd : "",
            currency: typeof item.pledgedAmountUsd === "number" ? "USD" : "",
            commitment: item.packageId ? recurrenceLabel(item.recurrence) : "",
            invoice: item.needsInvoice ? "Yes" : "No",
            billingOrganization: item.billingOrganization, billingEmail: item.billingEmail,
            message: item.supportMessage, status: item.status, date: item.submittedAt,
          })),
        });
      } else if (activeView === "donations") {
        await downloadExcel({
          filename: `wahome-donations-${date}.xlsx`, sheetName: "General Donations", title: "General Donations",
          columns: [
            {header: "Donor Name", key: "name", width: 28},
            {header: "Email", key: "email", width: 32},
            {header: "Amount", key: "amount", width: 16, kind: "number"},
            {header: "Currency", key: "currency", width: 12},
            {header: "Payment Provider", key: "provider", width: 20},
            {header: "Receipt", key: "receipt", width: 24},
            {header: "Reference", key: "reference", width: 28},
            {header: "Status", key: "status", width: 16},
            {header: "Created At (Nairobi)", key: "date", width: 24, kind: "date"},
          ],
          rows: filteredDonations.map((item) => ({
            name: item.donorName, email: item.donorEmail, amount: item.amount, currency: item.currency,
            provider: item.paymentProvider, receipt: item.paymentReceipt, reference: item.paymentReference,
            status: item.paymentStatus, date: item.createdAt,
          })),
        });
      }
    } catch (cause) {
      setExcelExportError(cause instanceof Error ? cause.message : "Could not create the Excel workbook.");
    }
  };

  const openSettings = () => {
    if (activeView !== "settings") previousViewRef.current = activeView;
    setIsAddUserOpen(false);
    setActiveView("settings");
  };
  const returnFromSettings = () => setActiveView(previousViewRef.current === "settings" ? "registrations" : previousViewRef.current);
  // Escape closes the topmost dialog (donation, sponsor, participant). There is
  // no navigation drawer left to close: the sidebar is a permanent icon rail.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (selectedDonation) setSelectedDonation(null);
      else if (sponsorEditorOpen && !isSavingSponsor) setSponsorEditorOpen(false);
      else if (inquiryEditorOpen && !isSavingInquiry) setInquiryEditorOpen(false);
      else if (selectedParticipant) setSelectedParticipant(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedDonation, sponsorEditorOpen, isSavingSponsor, inquiryEditorOpen, isSavingInquiry, selectedParticipant]);

  const refreshCurrentView = () => {
    if (activeView === "donations") void loadDonations(showTestRecords);
    else if (activeView === "registrations") { void loadRegistrations(); void loadGroups(); }
    else if (activeView === "sponsors") void loadSponsors();
    else if (activeView === "inquiries") void loadSponsorInquiries();
  };
  const currentViewIsLoading = activeView === "donations" ? isLoadingDonations : activeView === "registrations" ? isLoadingRegistrations : activeView === "sponsors" ? isLoadingSponsors : isLoadingInquiries;

  const accountName = (auth?.currentUser?.displayName || "").trim() || auth?.currentUser?.email || "Admin";
  const accountInitials = accountInitialsFor(auth?.currentUser?.displayName, auth?.currentUser?.email);

  // Where Back goes: the view Settings was opened from. NAV_ITEMS already
  // names every destination, so the label is read from it rather than kept
  // in a second list that can drift out of step with the rail.
  const settingsReturnLabel = NAV_ITEMS.find((item) => item.view === previousViewRef.current)?.label ?? "Registrations";

  const pageTitle = activeView === "settings" ? "Settings"
    : activeView === "donations" ? "General donations"
    : activeView === "inquiries" ? "Sponsor enquiries"
    : activeView === "reports" ? "Reports"
    : activeView === "sponsors" ? "Sponsors"
    : "Registrations";

  // The counts the rail used to carry live here instead, where there is room to
  // say what they are. "N of M" whenever a search or filter is narrowing the
  // list, a plain total otherwise, and nothing at all while the list is still
  // loading or has failed, because a count of zero would then be a lie.
  const countLine = (filtered: number, total: number, noun: string, loading: boolean, failed: boolean) =>
    loading || failed ? "" : filtered === total ? `${total} ${noun}` : `${filtered} of ${total} ${noun}`;

  const pageSubtitle = activeView === "registrations"
      ? countLine(filteredData.length, activeRegistrations.length, "registrations", isLoadingRegistrations, Boolean(registrationLoadError))
    : activeView === "donations"
      ? countLine(filteredDonations.length, donations.length, "donations", isLoadingDonations, Boolean(donationLoadError))
    : activeView === "sponsors"
      ? countLine(filteredSponsors.length, sponsors.length, "sponsors", isLoadingSponsors, Boolean(sponsorLoadError))
    : activeView === "inquiries"
      ? countLine(filteredSponsorInquiries.length, sponsorInquiries.length, "enquiries", isLoadingInquiries, Boolean(inquiryLoadError))
    : "";

  return (
    <MotionConfig reducedMotion="user">
    <div className="flex min-h-screen bg-background text-foreground antialiased">
        <aside className="sticky top-0 flex h-screen w-16 shrink-0 flex-col bg-[var(--sidebar-bg)] px-2 pb-3 lg:w-60 lg:px-3">
          <a href="/" title="Wahome Foundation Admin, return to the website" aria-label="Wahome Foundation Admin, return to the website" className="mb-5 mt-5 flex shrink-0 flex-col items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring lg:items-start lg:px-3">
            <img src={mainLogo} alt="" className="h-9 w-9 object-cover object-left lg:hidden" />
            <img src={mainLogo} alt="" className="hidden h-auto w-[150px] lg:block" />
            <span className="mt-2 hidden font-heading text-base text-foreground lg:block">Admin</span>
          </a>
          <nav aria-label="Main" className="flex flex-1 flex-col gap-6 overflow-y-auto p-0.5">
            <ul className="space-y-1">
              {NAV_ITEMS.map((item) => {
                const active = activeView === item.view;
                return (
                  <li key={item.view}>
                    <button
                      type="button"
                      title={item.label}
                      aria-label={item.label}
                      aria-current={active ? "page" : undefined}
                      onClick={() => { setActiveView(item.view); if (item.view === "inquiries") void loadSponsorInquiries(); if (item.view === "donations") void loadDonations(showTestRecords); }}
                      className={`${SIDEBAR_ITEM_CLASS} ${active ? "font-semibold text-primary-foreground" : "text-[var(--sidebar-muted)] hover:bg-[var(--sidebar-hover)] hover:text-foreground"}`}
                    >
                      {active && (
                        <motion.span
                          layoutId="sidebar-active"
                          className="absolute inset-0 rounded-md bg-primary"
                          transition={{type: "spring", stiffness: 520, damping: 42}}
                        />
                      )}
                      <item.icon aria-hidden="true" className="relative h-[18px] w-[18px] shrink-0" />
                      <span className="relative hidden lg:inline">{item.label}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <ul className="space-y-1">
              <li>
                <a href="/admin/scholarships" title="Student Center" aria-label="Student Center" className={`${SIDEBAR_ITEM_CLASS} text-[var(--sidebar-muted)] hover:bg-[var(--sidebar-hover)] hover:text-foreground`}>
                  <GraduationCap aria-hidden="true" className="relative h-[18px] w-[18px] shrink-0" />
                  <span className="relative hidden lg:inline">Student Center</span>
                </a>
              </li>
              <li>
                <a href="/" title="Return to website" aria-label="Return to website" className={`${SIDEBAR_ITEM_CLASS} text-[var(--sidebar-muted)] hover:bg-[var(--sidebar-hover)] hover:text-foreground`}>
                  <ArrowLeft aria-hidden="true" className="relative h-[18px] w-[18px] shrink-0" />
                  <span className="relative hidden lg:inline">Return to website</span>
                </a>
              </li>
            </ul>
          </nav>
        </aside>
        <div className="flex min-h-screen min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-end border-b border-border bg-background/90 px-6 backdrop-blur lg:px-8">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label={`Account menu for ${accountName}`} className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"><span aria-hidden="true">{accountInitials}</span></button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60 rounded-md border border-border bg-card p-1 text-foreground shadow-md">
                  <DropdownMenuLabel className="px-2 py-1.5 font-normal">
                    <span className="block truncate text-sm font-medium">{accountName}</span>
                    <span className="block truncate text-xs text-muted-foreground">{auth?.currentUser?.email || "—"}</span>
                    <span className="mt-1.5 block text-xs text-muted-foreground">{isCheckingUserAccess ? "Checking…" : accountRole === "superadmin" ? "Superadmin" : accountRole === "staff" ? "Staff" : "—"}</span>
                  </DropdownMenuLabel>
                  <DropdownMenuSeparator className="-mx-1 my-1 h-px bg-border" />
                  <DropdownMenuItem onSelect={() => openSettings()} className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-muted"><SettingsIcon aria-hidden="true" className="h-4 w-4" />Settings</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => void handleSignOut()} className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-muted"><LogOut aria-hidden="true" className="h-4 w-4" />Sign out</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
          </header>
          <main className="flex-1 space-y-6 p-6 lg:p-8">
        {/*
         * Two headers, one shape. A section the rail points at gets the plain
         * title; a sub-page you reached from somewhere gets the way back,
         * a divider and a smaller title, so the route out is the first thing
         * in the reading order rather than a stray button below the fold.
         */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          {activeView === "settings" ? (
            <div className="flex items-center gap-2">
              <button type="button" onClick={returnFromSettings} className="admin-quiet-button -ml-3 flex items-center gap-2 text-muted-foreground">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />Back to {settingsReturnLabel}
              </button>
              <span aria-hidden="true" className="h-4 w-px bg-border" />
              <h1 className="text-2xl font-bold">{pageTitle}</h1>
            </div>
          ) : (
            <div>
              <h1 className="text-3xl font-bold">{pageTitle}</h1>
              {pageSubtitle && <p className="mt-0.5 text-sm text-muted-foreground">{pageSubtitle}</p>}
            </div>
          )}
        </div>
        {activeView === "settings" && <section aria-label="Settings" className="admin-list-view">
          <section aria-labelledby="settings-account-heading" className="admin-settings-section"><h3 id="settings-account-heading" className="admin-section-title">Manage account</h3><dl className="admin-detail-grid"><div><dt className="text-xs font-medium text-muted-foreground">Name</dt><dd className="mt-1 text-foreground">{auth?.currentUser?.displayName || "—"}</dd></div><div><dt className="text-xs font-medium text-muted-foreground">Email</dt><dd className="mt-1 break-all text-foreground">{auth?.currentUser?.email || "—"}</dd></div><div><dt className="text-xs font-medium text-muted-foreground">Role</dt><dd className="mt-1 text-foreground">{isCheckingUserAccess ? "Checking…" : accountRole === "superadmin" ? "Superadmin" : accountRole === "staff" ? "Staff" : "—"}</dd></div></dl>
            {!isChangePasswordOpen && <button type="button" onClick={() => { resetChangePasswordForm(); setPasswordMessage(""); setIsChangePasswordOpen(true); }} className="admin-primary-button mt-4">Change password</button>}
            {passwordMessage && <p role="status" className="mt-3 text-sm text-foreground">{passwordMessage}</p>}
            {isChangePasswordOpen && <form onSubmit={(event) => void handleChangePassword(event)} className="admin-form mt-4 grid grid-cols-1 items-end gap-3 md:grid-cols-4" aria-labelledby="change-password-heading">
              <h4 id="change-password-heading" className="sr-only">Change password</h4>
              <label>Current password<PasswordInput required autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></label>
              <label>New password<PasswordInput required minLength={8} autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
              <label>Confirm new password<PasswordInput required minLength={8} autoComplete="new-password" value={confirmNewPassword} onChange={(event) => setConfirmNewPassword(event.target.value)} /></label>
              <div className="flex gap-2"><button type="submit" disabled={isChangingPassword} className="admin-primary-button flex flex-1 items-center justify-center gap-2 disabled:opacity-60">{isChangingPassword ? "Saving…" : "Save password"}</button><button type="button" onClick={() => { resetChangePasswordForm(); setIsChangePasswordOpen(false); }} className="admin-quiet-button">Cancel</button></div>
            </form>}
            {isChangePasswordOpen && passwordError && <p role="alert" className="admin-state-message" >{passwordError}</p>}
          </section>
          <section aria-labelledby="settings-team-heading" className="admin-settings-section"><h3 id="settings-team-heading" className="admin-section-title">Team</h3>
            {isCheckingUserAccess ? <p role="status" className="admin-state-message">Checking permissions…</p> : canManageUsers ? <button ref={addUserToggleRef} type="button" onClick={() => { setAdminUserError(""); setAdminUserMessage(""); setIsAddUserOpen((open) => !open); }} aria-expanded={isAddUserOpen} aria-controls="add-admin-user-panel" className="admin-primary-button mt-3 flex items-center gap-2"><UserPlus className="h-3.5 w-3.5" />New user</button> : <p role="status" className="admin-note mt-3">You don't have permission to manage users.</p>}{canManageUsers && adminUserMessage && <p role="status" className="mt-3 text-sm text-foreground">{adminUserMessage}</p>}
            {isAddUserOpen && canManageUsers && <section id="add-admin-user-panel" aria-labelledby="add-admin-user-heading" className="admin-form admin-settings-section mt-4"><div className="mb-4 flex items-start justify-between gap-4"><div><h4 id="add-admin-user-heading" className="admin-section-title">Add an admin user</h4></div><button type="button" onClick={() => setIsAddUserOpen(false)} aria-label="Close the New user form" className="admin-icon-button"><X className="h-4 w-4" /></button></div>
              <form onSubmit={(event) => void handleCreateAdminUser(event)} className="grid grid-cols-1 items-end gap-3 md:grid-cols-4"><label>Name<input required minLength={2} maxLength={120} autoComplete="name" value={newAdminName} onChange={(event) => setNewAdminName(event.target.value)} /></label><label>Email<input required type="email" maxLength={254} autoComplete="email" value={newAdminEmail} onChange={(event) => setNewAdminEmail(event.target.value)} /></label><label>Role<select value={newAdminRole} onChange={(event) => setNewAdminRole(event.target.value as "staff" | "superadmin")}><option value="staff">Staff</option>{canCreateSuperadmin && <option value="superadmin">Superadmin</option>}</select></label><button type="submit" disabled={isCreatingAdminUser} className="admin-primary-button flex items-center justify-center gap-2 disabled:opacity-60"><UserPlus className="h-3.5 w-3.5" />{isCreatingAdminUser ? "Adding user…" : "Create account"}</button></form>
              {adminUserError && <p role="alert" className="admin-state-message" >{adminUserError}</p>}{pendingSetupEmail && <button type="button" onClick={() => void handleResendSetupEmail()} disabled={isResendingSetupEmail} className="admin-secondary-button mt-3 disabled:opacity-60">{isResendingSetupEmail ? "Sending…" : "Resend password setup email"}</button>}
            </section>}
            {canManageUsers && <div className="mt-4">{isLoadingTeam ? <p role="status" className="admin-state-message">Loading team…</p> : teamError ? <p role="alert" className="admin-state-message">{teamError}</p> : adminTeam.length === 0 ? <p className="admin-state-message">No team members found.</p> : <><div className="admin-data-table-wrap"><table className="admin-data-table"><thead><tr><th>Name</th><th>Email</th><th>Role</th><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{paginateRows(adminTeam, teamPage, pageSize).map((member) => <tr key={member.id}><td><span className="admin-cell-truncate font-medium text-foreground" title={teamMemberLabel(member)}>{teamMemberLabel(member)}{member.id === currentUid && <span className="font-normal text-muted-foreground"> (you)</span>}</span></td><td><span className="admin-cell-truncate" title={member.email}>{member.email || "—"}</span></td><td>{member.role === "superadmin" ? "Superadmin" : "Staff"}</td><td className="text-right">{canRemoveMember(member) ? <button type="button" onClick={() => { setRemoveError(""); setTeamMessage(""); setMemberToRemove(member); }} aria-label={`Remove ${teamMemberLabel(member)}`} className="admin-quiet-button inline-flex items-center gap-1.5"><UserMinus className="h-3.5 w-3.5" />Remove</button> : member.id === currentUid ? <span className="text-xs text-muted-foreground">You</span> : null}</td></tr>)}</tbody></table></div></>}
              {memberToRemove && <div role="group" aria-labelledby="remove-member-heading" className="admin-settings-section mt-4"><h4 id="remove-member-heading" className="text-sm font-semibold text-foreground">Remove {teamMemberLabel(memberToRemove)}?</h4><p className="mt-1 text-xs text-muted-foreground">{memberToRemove.email || teamMemberLabel(memberToRemove)} will lose access to the dashboard right away and their sign-in will be deleted. Records they confirmed keep their history. You can add them again later.</p><div className="mt-3 flex gap-2"><button type="button" onClick={() => void handleRemoveMember()} disabled={isRemovingMember} className="admin-primary-button admin-destructive-button disabled:opacity-60">{isRemovingMember ? "Removing…" : "Remove user"}</button><button type="button" onClick={() => { setMemberToRemove(null); setRemoveError(""); }} disabled={isRemovingMember} className="admin-quiet-button">Cancel</button></div>{removeError && <p role="alert" className="admin-state-message" >{removeError}</p>}</div>}
              {teamMessage && <p role="status" className="mt-3 text-sm text-foreground">{teamMessage}</p>}</div>}
          </section>
        </section>}
        {activeView === "settings" && canManageUsers && !isLoadingTeam && !teamError && adminTeam.length > 0 && <div className="admin-settings-section mt-4"><Pagination total={adminTeam.length} page={teamPage} pageSize={pageSize} onPageChange={setTeamPage} onPageSizeChange={setPageSize} /></div>}
        {activeView !== "settings" && signOutError && <p role="alert" className="admin-state-message" >{signOutError}</p>}
        {activeView !== "settings" && paymentRecoveryError && <p role="alert" className="admin-state-message" >{paymentRecoveryError}</p>}
        {excelExportError && <p role="alert" className="admin-state-message" >{excelExportError}</p>}
          {activeView === "sponsors" && <div className="admin-stat-strip admin-stat-strip-compact" aria-label="Sponsor summary">
              <div className="admin-stat"><p className="admin-stat-label">Confirmed</p><p className="admin-stat-value">{confirmedSponsors.length} confirmed · KES {formatKsh(confirmedSponsors.reduce((sum, sponsor) => sum + sponsor.amount, 0))}.00</p></div>
              <div className="admin-stat"><p className="admin-stat-label">Pledged</p><p className="admin-stat-value">{pledgedSponsors.length} pledged · KES {formatKsh(pledgedSponsors.reduce((sum, sponsor) => sum + sponsor.amount, 0))}.00</p></div>
          </div>}
                    {activeView === "donations" && <section className="admin-donation-summary" aria-label="Verified donations summary"><p className="admin-stat-label">Verified donations</p><div className="admin-currency-totals">{Object.entries(donationTotals).length === 0 ? <p className="admin-state-message">No verified donations match these filters.</p> : Object.entries(donationTotals).map(([currency, total]) => <div key={currency} className="admin-currency-total"><p className="admin-stat-value">{formatCurrencyAmount(currency, total.amount)} <span>· {total.count.toLocaleString("en-US")} {total.count === 1 ? "donation" : "donations"}</span></p></div>)}</div></section>}
          {activeView === "registrations" && <>
          <div className="flex justify-start"><SegmentedControl label="Registrations view" options={[{value: "list", label: "Registrations"}, {value: "summary", label: "Summary"}]} value={registrationsView} onChange={setRegistrationsView} /></div>
          {registrationsView === "summary" && <section aria-label="Registrations by category" className="admin-category-breakdown"><h3>Registrations by category</h3>{Object.keys(registrationsByCategory).length === 0 ? <p className="admin-state-message">No registrations to summarize.</p> : <div className="admin-data-table-wrap"><table className="admin-data-table"><thead><tr><th>Category</th><th className="numeric">Total</th><th className="numeric">Confirmed</th><th className="numeric">Pending</th></tr></thead><tbody>{Object.entries(registrationsByCategory).map(([category, count]) => <tr key={category}><td>{category}</td><td className="numeric">{count.total}</td><td className="numeric">{count.confirmed}</td><td className="numeric">{count.pending}</td></tr>)}</tbody><tfoot><tr><th scope="row">All categories</th><td className="numeric">{categoryTotals.total}</td><td className="numeric">{categoryTotals.confirmed}</td><td className="numeric">{categoryTotals.pending}</td></tr></tfoot></table></div>}
          {/*
            * Money received and money pending, each split into shillings and
            * dollars: four separate figures that are never added together.
            *
            * Summed over every registration the server returned, not over the
            * filtered or paginated view, so a search cannot change the money.
            * A group lands once because the figures come from each member's
            * own stored share and never from the group document.
            */}
          <h3 className="mt-5">Money</h3>
          {renderMoneyTiles()}
          <p className="admin-state-message">Shown in the currency each entry was paid in, and never converted or added across currencies. Money pending is not part of money received. Free beneficiary-school entries carry no amount and are not money. Figures for M-Pesa entries are the price asked for, not a reading of the statement.</p></section>}
          {registrationsView === "list" && <section className="admin-list-view" aria-label="Race registrations">
          {groupActionError && <p role="alert" className="admin-note">{groupActionError}</p>}
          <div className="admin-toolbar-stack"><div className="admin-tabs-row"><div className="flex flex-wrap gap-3 text-[11px]">{((registerView === 'groups' ? [['all', `All (${groupTabCounts.all})`], ['verified', `Confirmed (${groupTabCounts.verified})`], ['pending', `Pending (${groupTabCounts.pending})`]] : [['all', `All (${activeRegistrations.length})`], ['verified', `Confirmed (${verifiedCount})`], ['pending', `Pending (${pendingCount})`]]) as ReadonlyArray<readonly [typeof activeTab, string]>).map(([tab,label]) => <button key={tab} type="button" onClick={() => setActiveTab(tab)} aria-pressed={activeTab === tab} className="admin-tab">{label}</button>)}</div></div><div className="admin-view-tools"><SearchInput onSubmit={resetAdminPages} label={registerView === "groups" ? "Search groups" : "Search registrations"} placeholder={registerView === "groups" ? "Search group, reference or contact" : "Search name, phone, group or reference"} value={searchTerm} onChange={setSearchTerm} />{registerView === "participants" && <div className="admin-field"><span className="admin-field-label">Category</span><select aria-label="Filter by race category" value={selectedCategory} onChange={(event) => setSelectedCategory(event.target.value)} className="admin-filter-select"><option value="all">All categories</option><option value="Children's Fun Run">Children's Fun Run</option><option value="5KM Run/Walk">5KM Run/Walk</option><option value="10KM Run">10KM Run</option><option value="21KM Half Marathon">21KM Half Marathon</option></select></div>}<div className="admin-field"><span className="admin-field-label">Payment</span><select aria-label="Filter by payment method" value={paymentMethodFilter} onChange={(event) => setPaymentMethodFilter(event.target.value)} className="admin-filter-select"><option value="all">All methods</option><option value="M-Pesa">M-Pesa</option><option value="PayPal">PayPal</option><option value="School">School entry</option></select></div>{registerView === "participants" && <div className="admin-field"><span className="admin-field-label">Group</span><select aria-label="Filter registrations by group" value={groupFilter} onChange={(event) => { setGroupFilter(event.target.value); resetAdminPages(); }} className="admin-filter-select">{groupOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></div>}<div className="admin-toolbar-actions"><SegmentedControl label="Register view" options={[{value: "participants", label: "Participants"}, {value: "groups", label: groupTabCounts.pending > 0 ? `Groups (${groupTabCounts.pending} pending)` : "Groups"}]} value={registerView} onChange={(value) => { setRegisterView(value as "participants" | "groups"); setOpenGroupId(""); resetAdminPages(); try { window.localStorage.setItem("wahome.registerView", value); } catch { /* a blocked localStorage is not worth failing over */ } }} /><button type="button" onClick={refreshCurrentView} disabled={currentViewIsLoading} className="admin-quiet-button disabled:opacity-50">{currentViewIsLoading ? "Refreshing…" : "Refresh"}</button><button type="button" onClick={() => void handleExportExcel()} className="admin-secondary-button">Export Excel</button></div></div></div>
          {registerView === "groups" && renderGroupsTable()}
          {registerView === "participants" && (isLoadingRegistrations ? <p role="status" className="admin-state-message">Loading registrations…</p> : registrationLoadError ? <div role="alert" className="admin-state-message">{registrationLoadError}</div> : filteredData.length === 0 ? <p className="admin-state-message">No registration entries match these filters.</p> : <><div className="admin-data-table-wrap"><table className="admin-data-table"><thead><tr><th>Name</th><th className="admin-col-xl">Email / phone</th><th className="admin-col-2xl">Age / gender</th><th className="admin-col-md">Category / tier</th><th className="admin-col-2xl">Payment</th><th className="admin-col-md numeric">Fee</th><th className="admin-col-2xl">Receipt</th><th className="admin-col-status">Status</th><th className="admin-col-lg">Registered</th><th className="admin-col-actions">Actions</th></tr></thead><tbody>{pageRegistrations.map((item) => <tr key={item.id}><td><span className="admin-cell-truncate font-medium text-foreground" title={item.fullName}>{item.fullName}{item.memberStatus === "withdrawn" && <span className="admin-test-label">Withdrawn</span>}</span>{item.groupReference && <span className="admin-cell-truncate admin-cell-sub" title={`Group ${item.groupReference}`}><span className="admin-group-badge">Group</span> {item.groupReference}</span>}{item.beneficiarySchoolName && <span className="admin-cell-truncate admin-cell-sub" title={`${item.beneficiarySchoolName} · ${item.schoolRepresentativeName}`}>{item.beneficiarySchoolName} · {item.schoolRepresentativeName}</span>}<span className="admin-cell-sub admin-sub-md">{formatRegistrationAmount(item)} · {item.category}</span></td><td className="admin-col-xl"><span className="admin-cell-truncate" title={item.email}>{item.email}</span><span className="admin-cell-truncate admin-cell-sub" title={item.phone}>{item.phone}</span></td><td className="admin-col-2xl">{item.age}{item.gender ? ` · ${item.gender}` : ""}</td><td className="admin-col-md"><span className="admin-cell-truncate" title={item.category}>{item.category}</span><span className="admin-cell-truncate admin-cell-sub" title={formatRegistrationTier(item.registrationTier)}>{formatRegistrationTier(item.registrationTier)}</span></td><td className="admin-col-2xl">{paymentMethodLabel(item.paymentMethod)}</td><td className="admin-col-md numeric">{formatRegistrationAmount(item)}</td><td className="admin-col-2xl"><span className="admin-cell-truncate" title={item.paymentReceipt || item.paypalCaptureId ? `${paymentMethodLabel(item.paymentMethod) === "PayPal" ? "PayPal capture" : "Receipt"}: ${item.paymentReceipt || item.paypalCaptureId}` : "No receipt"}>{item.paymentReceipt || item.paypalCaptureId || "—"}</span></td><td className="admin-col-status"><span className="admin-status" data-status={item.registrationStatus === "cancelled" ? "cancelled" : item.paymentStatus}>{item.registrationStatus === "cancelled" ? "Cancelled" : item.paymentStatus === "verified" ? item.feeKes === 0 ? "School entry" : "Confirmed" : item.paymentStatus}</span>{item.paymentError && <span className="admin-cell-truncate admin-cell-sub text-destructive" role="status" title={item.paymentError}>{item.paymentError}</span>}</td><td className="admin-col-lg nowrap">{formatAdminDate(item.createdAt)}</td><td className="admin-col-actions">{renderRegistrationActions(item)}</td></tr>)}</tbody></table></div><Pagination total={filteredData.length} page={registrationPage} pageSize={pageSize} onPageChange={setRegistrationPage} onPageSizeChange={setPageSize} /></>)}
        </section>}</>}
        {activeView === "donations" && <section className="admin-list-view" aria-label="General donations"><div className="admin-view-heading admin-view-heading-bare"><div className="admin-view-tools"><SearchInput onSubmit={resetAdminPages} label="Search donations" placeholder="Search donor or email" value={searchTerm} onChange={setSearchTerm} /><div className="admin-field"><span className="admin-field-label">Currency</span><select aria-label="Filter donations by currency" value={donationCurrencyFilter} onChange={(event) => setDonationCurrencyFilter(event.target.value)} className="admin-filter-select"><option value="all">All currencies</option>{donationCurrencies.map((currency) => <option key={currency} value={currency}>{currency}</option>)}</select></div><label className="admin-toggle"><input type="checkbox" checked={showTestRecords} onChange={(event) => { setShowTestRecords(event.target.checked); void loadDonations(event.target.checked); }} />Show test records</label><div className="admin-toolbar-actions"><button type="button" onClick={refreshCurrentView} disabled={currentViewIsLoading} className="admin-quiet-button disabled:opacity-50">{currentViewIsLoading ? "Refreshing…" : "Refresh"}</button><button type="button" onClick={() => void handleExportExcel()} className="admin-secondary-button">Export Excel</button></div></div></div>{isLoadingDonations ? <p role="status" className="admin-state-message">Loading general donations…</p> : donationLoadError ? <div role="alert" className="admin-state-message">{donationLoadError}</div> : filteredDonations.length === 0 ? <p className="admin-state-message">{searchTerm || donationCurrencyFilter !== "all" ? "No donations match these filters." : "No donations found."}</p> : <>{donationActionError && <p role="alert" className="admin-state-message">{donationActionError}</p>}<div className="admin-data-table-wrap"><table className="admin-data-table"><thead><tr><th>Donor</th><th className="admin-col-lg">Email</th><th className="admin-col-md numeric">Amount</th><th className="admin-col-md">Currency</th><th className="admin-col-xl">Provider</th><th className="admin-col-2xl">Receipt / reference</th><th className="admin-col-status">Status</th><th className="admin-col-md">Created</th><th className="admin-col-actions">Actions</th></tr></thead><tbody>{pageDonations.map((donation) => <tr key={donation.id}><td><span className="admin-cell-truncate font-medium text-foreground" title={donation.donorName}>{donation.donorName}{donation.isTest === true && <span className="admin-test-label">Test</span>}</span><span className="admin-cell-sub admin-sub-md">{formatCurrencyAmount(donation.currency, donation.amount)}</span><span className="admin-cell-truncate admin-cell-sub admin-sub-lg" title={donation.donorEmail}>{donation.donorEmail || "—"}</span></td><td className="admin-col-lg"><span className="admin-cell-truncate" title={donation.donorEmail}>{donation.donorEmail || "—"}</span></td><td className="admin-col-md numeric">{(typeof donation.amount === "number" ? donation.amount : 0).toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2})}</td><td className="admin-col-md">{donation.currency}</td><td className="admin-col-xl">{paymentProviderLabel(donation.paymentProvider)}</td><td className="admin-col-2xl"><span className="admin-cell-truncate" title={donation.paymentReceipt || donation.paymentReference}>{donation.paymentReceipt || donation.paymentReference}</span></td><td className="admin-col-status"><span className="admin-status" data-status={donation.paymentStatus}>{donation.paymentStatus}</span></td><td className="admin-col-md nowrap">{formatAdminDate(donation.createdAt)}</td><td className="admin-col-actions"><DropdownMenu><DropdownMenuTrigger asChild><button type="button" aria-label={`Actions for ${donation.donorName}`} className="inline-grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><MoreHorizontal className="h-4 w-4" aria-hidden="true" /></button></DropdownMenuTrigger><DropdownMenuContent align="end" className="min-w-[8rem] rounded-md border border-border bg-card p-1 text-foreground shadow-md"><DropdownMenuItem className={menuItemClass} onSelect={() => setSelectedDonation(donation)}>View details</DropdownMenuItem>{!isPayPalDonation(donation) && donation.paymentStatus !== "verified" && <DropdownMenuItem disabled={Boolean(reconcilingPayment)} className={menuItemClass} onSelect={() => void changeDonationStatus(donation, "confirmGeneralDonation", {title: `Confirm ${formatCurrencyAmount(donation.currency, donation.amount)} from ${donation.donorName}?`, body: `Only do this once the ${paymentProviderLabel(donation.paymentProvider)} payment has been checked. It will count towards the verified totals.`, confirmLabel: "Confirm donation"})}>{reconcilingPayment === `donation:${donation.id}` ? "Verifying…" : "Verify payment"}</DropdownMenuItem>}{!isPayPalDonation(donation) && donation.paymentStatus === "verified" && donation.paymentMethod === "admin_confirmed" && <DropdownMenuItem disabled={Boolean(reconcilingPayment)} className={menuItemClass} onSelect={() => void changeDonationStatus(donation, "unconfirmGeneralDonation", {title: `Mark ${donation.donorName}'s donation as unpaid?`, body: "It comes out of the verified totals and goes back to pending.", confirmLabel: "Mark unpaid"})}>{reconcilingPayment === `donation:${donation.id}` ? "Saving…" : "Mark unpaid"}</DropdownMenuItem>}<DropdownMenuSeparator className="-mx-1 my-1 h-px bg-border" /><DropdownMenuItem disabled={Boolean(reconcilingPayment)} className={`${menuItemClass} text-destructive`} onSelect={() => void hideDonation(donation)}>{reconcilingPayment === `donation:${donation.id}` ? "Removing…" : "Remove from list"}</DropdownMenuItem></DropdownMenuContent></DropdownMenu></td></tr>)}</tbody></table></div><Pagination total={filteredDonations.length} page={donationPage} pageSize={pageSize} onPageChange={setDonationPage} onPageSizeChange={setPageSize} /></>}</section>}
        {activeView === "sponsors" && <section className="admin-list-view" aria-label="Sponsors"><div className="admin-view-heading admin-view-heading-bare"><div className="admin-view-tools"><SearchInput onSubmit={resetAdminPages} label="Search sponsors" placeholder="Search company or contact" value={searchTerm} onChange={setSearchTerm} /><div className="admin-toolbar-actions"><button type="button" onClick={refreshCurrentView} disabled={currentViewIsLoading} className="admin-quiet-button disabled:opacity-50">{currentViewIsLoading ? "Refreshing…" : "Refresh"}</button><button type="button" onClick={() => void handleExportExcel()} className="admin-secondary-button">Export Excel</button><button type="button" onClick={() => openSponsorEditor()} className="admin-primary-button">Add sponsor</button></div></div></div>{sponsorSaveError && <div role="alert" className="admin-note">{sponsorSaveError}</div>}{isLoadingSponsors ? <p role="status" className="admin-state-message">Loading sponsors…</p> : sponsorLoadError ? <div role="alert" className="admin-state-message">{sponsorLoadError}</div> : sponsors.length === 0 ? <p className="admin-state-message">No event sponsors yet. Add a sponsor to start the list.</p> : filteredSponsors.length === 0 ? <p className="admin-state-message">No sponsors match this search.</p> : <><div className="admin-data-table-wrap"><table className="admin-data-table"><thead><tr><th>Organization</th><th className="admin-col-md">Contact person</th><th className="admin-col-lg">Email</th><th className="admin-col-md numeric">Amount (KES)</th><th className="admin-col-xl">Other contribution (in kind)</th><th className="admin-col-status">Status</th><th className="admin-col-actions">Actions</th></tr></thead><tbody>{pageSponsors.map((sponsor) => <tr key={sponsor.id}><td><span className="admin-cell-truncate font-medium text-foreground" title={sponsor.companyName}>{sponsor.companyName}</span><span className="admin-cell-sub admin-sub-md">KES {formatKsh(sponsor.amount)}.00</span></td><td className="admin-col-md"><span className="admin-cell-truncate" title={sponsor.contactPerson}>{sponsor.contactPerson}</span></td><td className="admin-col-lg"><span className="admin-cell-truncate" title={sponsor.email}>{sponsor.email}</span></td><td className="admin-col-md numeric">{formatKsh(sponsor.amount)}.00</td><td className="admin-col-xl"><span className="admin-cell-truncate" title={sponsor.inKindContribution || undefined}>{sponsor.inKindContribution || "—"}</span></td><td className="admin-col-status"><span className="admin-status" data-status={sponsor.status.toLowerCase()}>{sponsor.status}</span></td><td className="admin-col-actions">{renderSponsorActions(sponsor)}</td></tr>)}</tbody></table></div><Pagination total={filteredSponsors.length} page={sponsorPage} pageSize={pageSize} onPageChange={setSponsorPage} onPageSizeChange={setPageSize} /></>}</section>}
        {activeView === "inquiries" && <section className="admin-list-view" aria-label="Sponsor enquiries"><div className="admin-view-heading admin-view-heading-bare"><div className="admin-view-tools"><SearchInput onSubmit={resetAdminPages} label="Search sponsor enquiries" placeholder="Search contact, organization, or message" value={searchTerm} onChange={setSearchTerm} /><div className="admin-field"><span className="admin-field-label">Package</span><select aria-label="Filter enquiries by sponsorship package" value={inquiryPackageFilter} onChange={(event) => { setInquiryPackageFilter(event.target.value); resetAdminPages(); }} className="admin-filter-select"><option value="all">All packages</option>{SPONSORSHIP_PACKAGES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}<option value="none">Not recorded</option></select></div><div className="admin-toolbar-actions"><button type="button" onClick={refreshCurrentView} disabled={currentViewIsLoading} className="admin-quiet-button disabled:opacity-50">{currentViewIsLoading ? "Refreshing…" : "Refresh"}</button><button type="button" onClick={() => void handleExportExcel()} className="admin-secondary-button">Export Excel</button></div></div></div>{inquiryActionError && <div role="alert" className="admin-note">{inquiryActionError}</div>}{isLoadingInquiries ? <p role="status" className="admin-state-message">Loading sponsor enquiries…</p> : inquiryLoadError ? <div role="alert" className="admin-state-message">{inquiryLoadError}</div> : filteredSponsorInquiries.length === 0 ? <p className="admin-state-message">{sponsorInquiries.length === 0 ? "No sponsor enquiries have been submitted yet." : "No enquiries match these filters."}</p> : <><div className="admin-data-table-wrap"><table className="admin-data-table"><thead><tr><th>Contact</th><th className="admin-col-lg">Organization</th><th className="admin-col-md">Email / phone</th><th className="admin-col-lg">Package</th><th className="admin-col-md numeric">Pledged (USD)</th><th className="admin-col-md">Invoice</th><th className="admin-col-xl">Support message</th><th className="admin-col-status">Status</th><th className="admin-col-lg">Submitted</th><th className="admin-col-2xl">Reference</th><th className="admin-col-actions">Actions</th></tr></thead><tbody>{pageInquiries.map((inquiry) => <tr key={inquiry.id}><td><span className="admin-cell-truncate font-medium text-foreground" title={inquiry.contactName}>{inquiry.contactName || "Unnamed contact"}</span><span className="admin-cell-truncate admin-cell-sub admin-sub-lg" title={inquiry.organization}>{inquiry.organization || "—"}</span></td><td className="admin-col-lg"><span className="admin-cell-truncate" title={inquiry.organization}>{inquiry.organization || "—"}</span></td><td className="admin-col-md"><span className="admin-cell-truncate" title={inquiry.contactEmail}>{inquiry.contactEmail || "—"}</span><span className="admin-cell-truncate admin-cell-sub" title={inquiry.contactPhone}>{inquiry.contactPhone}</span></td><td className="admin-col-lg"><span className="admin-cell-truncate" title={formatSponsorPackage(inquiry)}>{formatSponsorPackage(inquiry)}</span>{inquiry.packageId && <span className="admin-cell-sub">{recurrenceLabel(inquiry.recurrence)}</span>}</td><td className="admin-col-md numeric">{formatSponsorPledge(inquiry.pledgedAmountUsd)}</td><td className="admin-col-md">{inquiry.needsInvoice ? <span className="admin-cell-truncate" title={inquiry.billingOrganization || inquiry.billingEmail || "Invoice requested"}>Requested</span> : "—"}</td><td className="admin-col-xl"><span className="admin-cell-truncate max-w-[320px]" title={inquiry.supportMessage}>{inquiry.supportMessage || "—"}</span></td><td className="admin-col-status"><span className="admin-status" data-status={(inquiry.status || "new").toLowerCase()}>{inquiry.status || "new"}</span></td><td className="admin-col-lg nowrap">{formatAdminDate(inquiry.submittedAt)}</td><td className="admin-col-2xl"><span className="admin-cell-truncate" title={inquiry.id}>{inquiry.id}</span></td><td className="admin-col-actions"><DropdownMenu><DropdownMenuTrigger asChild><button type="button" aria-label={`Actions for ${inquiry.contactName || "this enquiry"}`} className="inline-grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"><MoreHorizontal className="h-4 w-4" aria-hidden="true" /></button></DropdownMenuTrigger><DropdownMenuContent align="end" className="min-w-[8rem] rounded-md border border-border bg-card p-1 text-foreground shadow-md"><DropdownMenuItem className={menuItemClass} onSelect={() => openInquiryEditor(inquiry)}>Edit</DropdownMenuItem><DropdownMenuSeparator className="-mx-1 my-1 h-px bg-border" /><DropdownMenuItem disabled={isSavingInquiry} className={`${menuItemClass} text-destructive`} onSelect={() => void deleteInquiry(inquiry)}>Delete</DropdownMenuItem></DropdownMenuContent></DropdownMenu></td></tr>)}</tbody></table></div><Pagination total={filteredSponsorInquiries.length} page={inquiryPage} pageSize={pageSize} onPageChange={setInquiryPage} onPageSizeChange={setPageSize} /></>}</section>}
        {activeView === "reports" && <AdminReportsPage />}
        {selectedDonation && (
          <div className="admin-modal-overlay">
            <div role="dialog" aria-modal="true" aria-labelledby="donation-dialog-title" className="admin-form admin-modal-surface max-w-md w-full">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-border">
                <h2 id="donation-dialog-title" className="text-base font-semibold text-foreground">Donation details</h2>
                <button type="button" onClick={() => setSelectedDonation(null)} className="admin-icon-button" aria-label="Close donation details">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <dl className="grid grid-cols-[140px_1fr] gap-x-4 gap-y-2 py-5 text-xs text-foreground">
                <dt className="text-muted-foreground">Donor</dt><dd className="break-all">{selectedDonation.donorName}</dd>
                <dt className="text-muted-foreground">Email</dt><dd className="break-all">{selectedDonation.donorEmail || "—"}</dd>
                <dt className="text-muted-foreground">Amount</dt><dd>{formatCurrencyAmount(selectedDonation.currency, selectedDonation.amount)}</dd>
                <dt className="text-muted-foreground">Provider</dt><dd>{selectedDonation.paymentProvider || "—"}</dd>
                <dt className="text-muted-foreground">Status</dt><dd>{selectedDonation.paymentStatus}</dd>
                <dt className="text-muted-foreground">Confirmed by</dt><dd>{selectedDonation.paymentMethod === "admin_confirmed" ? "Administrator" : "—"}</dd>
                <dt className="text-muted-foreground">Receipt</dt><dd className="break-all">{selectedDonation.paymentReceipt || "—"}</dd>
                <dt className="text-muted-foreground">Reference</dt><dd className="break-all">{selectedDonation.paymentReference || "—"}</dd>
                <dt className="text-muted-foreground">Created</dt><dd>{formatAdminDate(selectedDonation.createdAt)}</dd>
              </dl>
              <div className="flex justify-end pt-4 border-t border-border">
                <button type="button" onClick={() => setSelectedDonation(null)} className="admin-secondary-button">Close</button>
              </div>
            </div>
          </div>
        )}
        {sponsorEditorOpen && (
          <div className="admin-modal-overlay">
            <form onSubmit={(event) => void saveSponsor(event)} role="dialog" aria-modal="true" aria-labelledby="sponsor-dialog-title" className="admin-form admin-modal-surface max-w-xl max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-border">
                <div>
                  <h2 id="sponsor-dialog-title" className="text-base font-semibold text-foreground">{editingSponsor ? "Edit sponsor" : "Add sponsor"}</h2>
                  <p className="mt-1 text-xs text-muted-foreground">Changes are saved to the event sponsor list.</p>
                </div>
                <button type="button" onClick={() => setSponsorEditorOpen(false)} className="admin-icon-button" aria-label="Close sponsor editor">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-5">
                <label className="text-xs font-semibold text-muted-foreground sm:col-span-2">
                  Company or organization
                  <input required maxLength={150} value={sponsorForm.companyName} onChange={(event) => setSponsorForm({...sponsorForm, companyName: event.target.value})} className="mt-1 w-full" />
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Contact person
                  <input required maxLength={150} value={sponsorForm.contactPerson} onChange={(event) => setSponsorForm({...sponsorForm, contactPerson: event.target.value})} className="mt-1 w-full" />
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Contact email
                  <input required type="email" maxLength={254} value={sponsorForm.email} onChange={(event) => setSponsorForm({...sponsorForm, email: event.target.value})} className="mt-1 w-full" />
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Amount (KES)
                  <input required type="text" inputMode="numeric" placeholder="Enter any amount" value={sponsorForm.amount} onChange={(event) => setSponsorForm({...sponsorForm, amount: formatKshInput(event.target.value)})} className="mt-1 w-full" />
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Status
                  <select value={sponsorForm.status} onChange={(event) => setSponsorForm({...sponsorForm, status: event.target.value as Sponsor["status"]})} className="mt-1 w-full">
                    <option value="Pledged">Pledged</option>
                    <option value="Confirmed">Confirmed</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-muted-foreground sm:col-span-2">
                  Other contribution (in kind)
                  <textarea maxLength={300} rows={2} placeholder="e.g. 10 laptops, marquee tent for prize-giving" value={sponsorForm.inKindContribution} onChange={(event) => setSponsorForm({...sponsorForm, inKindContribution: event.target.value})} className="mt-1 w-full" />
                  <span className="mt-1 block text-[11px] font-normal text-muted-foreground">Optional. Items or services given instead of, or in addition to, money.</span>
                </label>
              </div>

              {sponsorSaveError && <p role="alert" className="admin-state-message mb-4">{sponsorSaveError}</p>}
              <div className="flex justify-end gap-3 pt-4 border-t border-border">
                <button type="button" onClick={() => setSponsorEditorOpen(false)} className="admin-secondary-button">Cancel</button>
                <button type="submit" disabled={isSavingSponsor} className="admin-primary-button disabled:opacity-50">{isSavingSponsor ? "Saving…" : editingSponsor ? "Save changes" : "Add sponsor"}</button>
              </div>
            </form>
          </div>
        )}

        {inquiryEditorOpen && editingInquiry && (
          <div className="admin-modal-overlay">
            <form onSubmit={(event) => void saveInquiry(event)} role="dialog" aria-modal="true" aria-labelledby="inquiry-dialog-title" className="admin-form admin-modal-surface max-w-xl max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-border">
                <div>
                  <h2 id="inquiry-dialog-title" className="text-base font-semibold text-foreground">Edit sponsor enquiry</h2>
                  <p className="mt-1 text-xs text-muted-foreground">Submitted {formatAdminDate(editingInquiry.submittedAt)}. Corrections are saved to the enquiry record.</p>
                  <p className="mt-1 text-xs text-muted-foreground">{formatSponsorPackage(editingInquiry)}{editingInquiry.packageId ? ` \u00b7 ${recurrenceLabel(editingInquiry.recurrence)}` : ""}{typeof editingInquiry.pledgedAmountUsd === "number" ? ` \u00b7 pledged ${formatSponsorshipUsd(editingInquiry.pledgedAmountUsd)}` : ""}{editingInquiry.packageChangedAt ? ` \u00b7 package changed ${formatAdminDate(editingInquiry.packageChangedAt)}` : ""}</p>
                </div>
                <button type="button" onClick={() => setInquiryEditorOpen(false)} className="admin-icon-button" aria-label="Close enquiry editor">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-5">
                <label className="text-xs font-semibold text-muted-foreground">
                  Contact name
                  <input required maxLength={150} value={inquiryForm.contactName} onChange={(event) => setInquiryForm((form) => ({...form, contactName: event.target.value}))} className="mt-1 w-full" />
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Organization
                  <input maxLength={150} value={inquiryForm.organization} onChange={(event) => setInquiryForm((form) => ({...form, organization: event.target.value}))} className="mt-1 w-full" />
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Email
                  <input required type="email" maxLength={200} value={inquiryForm.contactEmail} onChange={(event) => setInquiryForm((form) => ({...form, contactEmail: event.target.value}))} className="mt-1 w-full" />
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Phone
                  <input maxLength={40} value={inquiryForm.contactPhone} onChange={(event) => setInquiryForm((form) => ({...form, contactPhone: event.target.value}))} className="mt-1 w-full" />
                </label>
                {/*
                  * A package, never an amount. The figure is set server-side
                  * from the shared package list, so staff cannot type a
                  * pledge of their own, and the change is stamped with who
                  * made it and when.
                  */}
                <label className="text-xs font-semibold text-muted-foreground">
                  Package
                  <select value={inquiryForm.sponsorshipPackage} onChange={(event) => setInquiryForm((form) => ({...form, sponsorshipPackage: event.target.value}))} className="mt-1 w-full">
                    <option value="">Not recorded</option>
                    {SPONSORSHIP_PACKAGES.map((item) => <option key={item.id} value={item.id}>{item.name} \u2014 {formatSponsorshipUsd(item.amountUsd)}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Commitment
                  <select value={inquiryForm.recurrence} onChange={(event) => setInquiryForm((form) => ({...form, recurrence: event.target.value}))} disabled={!getSponsorshipPackage(inquiryForm.sponsorshipPackage)?.recurrenceApplies} className="mt-1 w-full disabled:opacity-50">
                    <option value="one_time">One-time</option>
                    <option value="every_year">Every year</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-muted-foreground">
                  Status
                  <select value={inquiryForm.status} onChange={(event) => setInquiryForm((form) => ({...form, status: event.target.value}))} className="mt-1 w-full">
                    <option value="new">new</option>
                    <option value="in_progress">in_progress</option>
                    <option value="closed">closed</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-muted-foreground sm:col-span-2">
                  Support message
                  <textarea rows={4} maxLength={2000} value={inquiryForm.supportMessage} onChange={(event) => setInquiryForm((form) => ({...form, supportMessage: event.target.value}))} className="mt-1 w-full" />
                </label>
                <label className="flex items-center gap-2 text-xs font-semibold text-muted-foreground sm:col-span-2">
                  <input type="checkbox" checked={inquiryForm.needsInvoice} onChange={(event) => setInquiryForm((form) => ({...form, needsInvoice: event.target.checked}))} />
                  Invoice requested
                </label>
                {inquiryForm.needsInvoice && <>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Billing organisation
                    <input maxLength={150} value={inquiryForm.billingOrganization} onChange={(event) => setInquiryForm((form) => ({...form, billingOrganization: event.target.value}))} className="mt-1 w-full" />
                  </label>
                  <label className="text-xs font-semibold text-muted-foreground">
                    Billing email
                    <input type="email" maxLength={254} value={inquiryForm.billingEmail} onChange={(event) => setInquiryForm((form) => ({...form, billingEmail: event.target.value}))} className="mt-1 w-full" />
                  </label>
                </>}
              </div>

              {inquiryActionError && <p role="alert" className="admin-state-message mb-4">{inquiryActionError}</p>}
              <div className="flex justify-end gap-3 pt-4 border-t border-border">
                <button type="button" onClick={() => setInquiryEditorOpen(false)} className="admin-secondary-button">Cancel</button>
                <button type="submit" disabled={isSavingInquiry} className="admin-primary-button disabled:opacity-50">{isSavingInquiry ? "Saving…" : "Save changes"}</button>
              </div>
            </form>
          </div>
        )}

        {/*
          * Confirming a group: one window for one payment. It shows the
          * group, who paid, every participant still in it and what is owed,
          * so the figure on the statement can be checked against the group
          * before anything is marked paid.
          */}
        {groupToConfirm && (() => {
          const group = groupToConfirm;
          const isMpesa = group.paymentMethod !== "paypal";
          const clash = sharedTotals.get(group.id) ?? [];
          const members = registrations.filter((item) =>
            item.groupId === group.id &&
            item.memberStatus !== "withdrawn" &&
            item.registrationStatus !== "cancelled");
          const busy = busyGroupId === group.id;
          return (
            <div className="admin-modal-overlay">
              <div role="dialog" aria-modal="true" aria-labelledby="group-confirm-title" className="admin-modal-surface relative max-w-lg max-h-[90vh] overflow-y-auto">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-4 border-b border-border">
                  <h3 id="group-confirm-title" className="text-base font-semibold text-foreground">Confirm group payment</h3>
                  <span className="admin-status" data-status={group.paymentStatus}>{paymentStatusLabel(group.paymentStatus)}</span>
                </div>

                <dl className="admin-group-figures my-5">
                  <div><dt>Group</dt><dd>{group.groupReference}{group.groupName ? ` — ${group.groupName}` : ""}</dd></div>
                  <div><dt>Contact</dt><dd>{group.contactName}</dd></div>
                  <div><dt>Email</dt><dd>{group.contactEmail || "—"}</dd></div>
                  <div><dt>Phone</dt><dd>{group.contactPhone || "—"}</dd></div>
                  <div><dt>Method</dt><dd>{isMpesa ? "M-Pesa" : "PayPal"}</dd></div>
                  <div><dt>Subtotal</dt><dd>{formatGroupMoney(group.currency, group.subtotal)}</dd></div>
                  <div><dt>Group discount ({groupDiscountPercent()}%)</dt><dd>−{formatGroupMoney(group.currency, group.discount)}</dd></div>
                  <div className="admin-group-total"><dt>Total to confirm</dt><dd>{formatGroupMoney(group.currency, group.total)}</dd></div>
                </dl>

                <h4 className="admin-group-members-title">Participants to confirm ({members.length})</h4>
                {members.length === 0 ? (
                  <p className="admin-state-message">No active participants were loaded for this group. Refresh and try again.</p>
                ) : (
                  <ol className="admin-group-members">
                    {members.map((member) => (
                      <li key={member.id}>
                        <span className="admin-group-member-name">{member.fullName}</span>
                        <span className="admin-group-member-meta">{member.category} · {member.registrationTier}</span>
                      </li>
                    ))}
                  </ol>
                )}
                {group.withdrawnCount > 0 && (
                  <p className="admin-state-message">{group.withdrawnCount} withdrawn {group.withdrawnCount === 1 ? "member is" : "members are"} not confirmed.</p>
                )}

                {clash.length > 0 && (
                  <p role="alert" className="admin-note">
                    Same total as {clash.join(", ")}. The Paybill account number is the same for every payer, so check the payer phone and the date before confirming this one.
                  </p>
                )}

                {isMpesa ? (
                  <label className="admin-field-block">
                    <span className="admin-field-label">M-Pesa confirmation code</span>
                    <input
                      type="text"
                      value={groupConfirmCode}
                      onChange={(event) => { setGroupConfirmCode(event.target.value); setGroupConfirmError(""); }}
                      maxLength={10}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="e.g. QRT4HG9PLZ"
                      aria-describedby="group-confirm-code-help"
                      className="admin-text-input uppercase"
                    />
                    <span id="group-confirm-code-help" className="admin-field-help">The 10-character code from the M-Pesa statement. It is stored with the group and cannot confirm another one.</span>
                  </label>
                ) : (
                  <p className="admin-state-message">This group chose PayPal. Only confirm it here if the payment has been checked in PayPal and no order is still open.</p>
                )}

                {groupConfirmError && <p role="alert" className="admin-state-message">{groupConfirmError}</p>}

                <div className="flex justify-end gap-3 pt-4 border-t border-border">
                  <button type="button" onClick={() => { setGroupToConfirm(null); setGroupConfirmCode(""); setGroupConfirmError(""); }} className="admin-secondary-button">Cancel</button>
                  <button type="button" onClick={() => void submitGroupConfirm()} disabled={busy || members.length === 0} className="admin-primary-button disabled:opacity-60">
                    {busy ? "Confirming…" : `Confirm ${members.length} ${members.length === 1 ? "participant" : "participants"}`}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Modal View */}
        {selectedParticipant && (
          <div className="admin-modal-overlay">
            <div role="dialog" aria-modal="true" aria-labelledby="participant-dialog-title" className="admin-modal-surface relative max-w-lg max-h-[90vh] overflow-y-auto">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pb-4 border-b border-border">
                <h3 id="participant-dialog-title" className="text-base font-semibold text-foreground">{selectedParticipant.fullName}</h3>
                <span className="admin-status" data-status={selectedParticipant.paymentStatus}>{paymentStatusLabel(selectedParticipant.paymentStatus)}</span>
              </div>

              <div className="grid grid-cols-2 gap-x-6 gap-y-4 my-5 text-xs">
                <div className="admin-detail-cell">
                  <span className="text-muted-foreground block mb-1">Category</span>
                  <span className="text-foreground font-semibold">{selectedParticipant.category}</span>
                </div>
                <div className="admin-detail-cell">
                  <span className="text-muted-foreground block mb-1">Registration package</span>
                  <span className="text-foreground font-semibold">{describePackage(selectedParticipant.registrationTier, selectedParticipant)}</span>
                </div>
                {selectedParticipant.beneficiarySchoolName && <div className="admin-detail-cell col-span-2">
                  <span className="text-muted-foreground block mb-1">Beneficiary school</span>
                  <span className="text-foreground font-semibold">{selectedParticipant.beneficiarySchoolName}</span>
                  <span className="mt-1 block text-muted-foreground">Submitted by {selectedParticipant.schoolRepresentativeName} · {selectedParticipant.schoolRepresentativeEmail} · {selectedParticipant.schoolRepresentativePhone}</span>
                </div>}
                <div className="admin-detail-cell">
                  <span className="text-muted-foreground block mb-1">Age</span>
                  <span className="text-foreground font-semibold">{selectedParticipant.age > 0 ? `${selectedParticipant.age} years` : "Not recorded"}</span>
                </div>
                <div className="admin-detail-cell">
                  <span className="text-muted-foreground block mb-1">Phone</span>
                  <span className="text-foreground font-semibold">{selectedParticipant.phone}</span>
                </div>
                <div className="admin-detail-cell col-span-2">
                  <span className="text-muted-foreground block mb-1">Email</span>
                  <span className="text-foreground font-semibold break-all">{selectedParticipant.email}</span>
                </div>
                <div className="admin-detail-cell col-span-2">
                  <span className="text-muted-foreground block mb-1">Payment receipt or reference</span>
                  <span className="text-foreground font-semibold">{selectedParticipant.paymentReceipt || (selectedParticipant.paymentStatus === "verified" ? "Receipt not recorded" : "Not yet paid")}</span>
                </div>
              </div>

              {selectedParticipant.paymentStatus === "pending" && selectedParticipant.paymentMethod === "paypal" && (
                <section aria-labelledby="payment-verification-heading" className="border-t border-border pt-4">
                  <h4 id="payment-verification-heading" className="text-sm font-semibold text-foreground">Payment verification</h4>
                  <p className="mt-1 text-xs text-muted-foreground">Check PayPal for this registration. Use the capture ID from the PayPal receipt if the automatic checks cannot find the payment.</p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => selectedParticipant.paypalOrderId && void reconcilePayPalPayment(selectedParticipant.id, selectedParticipant.paypalOrderId)} disabled={Boolean(reconcilingPayment) || !selectedParticipant.paypalOrderId} className="admin-secondary-button">{reconcilingPayment === `registration:${selectedParticipant.id}` ? "Checking…" : "Verify PayPal"}</button>
                    <button type="button" onClick={() => void reconcileByCaptureId(selectedParticipant.id, true)} disabled={Boolean(reconcilingPayment)} className="admin-secondary-button">Auto verify</button>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <label className="flex min-w-0 flex-1 flex-col gap-1 text-xs font-semibold text-muted-foreground">PayPal capture ID
                      <input value={paypalCaptureIds[`registration:${selectedParticipant.id}`] ?? ""} onChange={(event) => setPaypalCaptureIds((current) => ({...current, [`registration:${selectedParticipant.id}`]: event.target.value.toUpperCase()}))} placeholder="Capture ID" className="w-full" />
                    </label>
                    <button type="button" onClick={() => void reconcileByCaptureId(selectedParticipant.id)} disabled={Boolean(reconcilingPayment)} className="admin-secondary-button self-end">Verify capture</button>
                  </div>
                </section>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-border">
                <span className="flex min-w-0 flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>Reference</span>
                  <code className="break-all text-foreground">{selectedParticipant.id}</code>
                  <button type="button" onClick={() => void navigator.clipboard?.writeText(selectedParticipant.id)} className="admin-quiet-button">Copy</button>
                </span>
                <div className="flex items-center gap-2">
                  {selectedParticipant.paymentStatus === "pending" && selectedParticipant.paymentMethod !== "paypal" && !selectedParticipant.groupId && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (await confirmRegistration(selectedParticipant)) setSelectedParticipant(null);
                      }}
                      disabled={Boolean(reconcilingPayment)}
                      className="admin-primary-button"
                    >
                      {reconcilingPayment === `admin:${selectedParticipant.id}` ? "Verifying…" : "Verify payment"}
                    </button>
                  )}
                  {/*
                    * A group pays as one unit, so this member's window offers
                    * the group's own confirmation rather than a single-person
                    * one the server would refuse anyway.
                    */}
                  {selectedParticipant.groupId && selectedParticipant.registrationStatus !== "cancelled" && selectedParticipant.memberStatus !== "withdrawn" && selectedParticipant.paymentStatus === "pending" && memberGroupConfirmable(selectedParticipant) && (
                    <button
                      type="button"
                      onClick={() => openGroupConfirmForMember(selectedParticipant)}
                      disabled={Boolean(busyGroupId)}
                      className="admin-primary-button disabled:opacity-60"
                    >
                      Confirm group payment
                    </button>
                  )}
                  <button type="button" onClick={() => setSelectedParticipant(null)} className="admin-secondary-button">
                    Close
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

          </main>
        </div>
    </div>
    {/* Outside the layout: a question that stops everything else. */}
    {confirmDialog}
    </MotionConfig>
  );
}
