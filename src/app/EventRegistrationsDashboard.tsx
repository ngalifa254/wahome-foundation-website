import React, { useCallback, useEffect, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../lib/firebase";
import { 
  Users, 
  Search, 
  Download, 
  CheckCircle2, 
  Clock, 
  Filter, 
  ShieldCheck,
  ArrowLeft,
  Handshake,
  Heart,
  Building,
  Mail,
  Target,
  Plus,
  Pencil,
  Trash2,
  Eye,
  X,
  PieChart,
  LogOut,
  RefreshCw
} from "lucide-react";

export interface Registration {
  id: string;
  fullName: string;
  age: number;
  gender?: "male" | "female" | "";
  category: "Children's Fun Run" | "5KM Run/Walk" | "10KM Run" | "21KM Half Marathon";
  registrationTier: string;
  feeKes: number;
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
  createdAt: string;
}

interface ListRegistrationsResponse {
  registrations: Registration[];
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
}

const DONATION_STALE_AFTER_MS = 24 * 60 * 60 * 1000;
const isStaleDonation = (donation: GeneralDonation) => donation.paymentStatus === "pending" &&
  Boolean(donation.createdAt) && Date.now() - Date.parse(donation.createdAt) >= DONATION_STALE_AFTER_MS;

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

interface ListDonationAttemptsResponse {
  attempts: GeneralDonation[];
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

function getRegistrationFee(tier: string, fee: unknown): number {
  if (typeof fee === "number" && Number.isFinite(fee)) return fee;
  if (tier === "Beneficiary school student") return 0;
  if (tier === "Regular") return 500;
  if (tier === "VIP") return 1000;
  if (tier === "VVIP") return 1500;
  return 1000;
}

export interface Sponsor {
  id: string;
  companyName: string;
  contactPerson: string;
  email: string;
  amount: number;
  status: "Confirmed" | "Pledged";
  logoSubmitted: boolean;
}

export default function EventRegistrationsDashboard({ onSignOut }: { onSignOut: () => Promise<void> }) {
  const [activeView, setActiveView] = useState<"registrations" | "donations" | "sponsors" | "inquiries">("registrations");
  const [signOutError, setSignOutError] = useState("");
  
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [isLoadingRegistrations, setIsLoadingRegistrations] = useState(true);
  const [registrationLoadError, setRegistrationLoadError] = useState("");

  const [donations, setDonations] = useState<GeneralDonation[]>([]);
  const [isLoadingDonations, setIsLoadingDonations] = useState(false);
  const [donationLoadError, setDonationLoadError] = useState("");
  const [donationAttempts, setDonationAttempts] = useState<GeneralDonation[]>([]);
  const [isLoadingDonationAttempts, setIsLoadingDonationAttempts] = useState(false);
  const [donationAttemptsLoadError, setDonationAttemptsLoadError] = useState("");

  const [sponsors, setSponsors] = useState<Sponsor[]>([]);
  const [isLoadingSponsors, setIsLoadingSponsors] = useState(true);
  const [sponsorLoadError, setSponsorLoadError] = useState("");
  const [sponsorSaveError, setSponsorSaveError] = useState("");
  const [sponsorEditorOpen, setSponsorEditorOpen] = useState(false);
  const [isSavingSponsor, setIsSavingSponsor] = useState(false);
  const [editingSponsor, setEditingSponsor] = useState<Sponsor | null>(null);
  const [sponsorForm, setSponsorForm] = useState({
    companyName: "",
    contactPerson: "",
    email: "",
    amount: "",
    status: "Pledged" as Sponsor["status"],
    logoSubmitted: false,
  });

  const [sponsorInquiries, setSponsorInquiries] = useState<SponsorInquiry[]>([]);
  const [isLoadingInquiries, setIsLoadingInquiries] = useState(false);
  const [inquiryLoadError, setInquiryLoadError] = useState("");

  const [activeTab, setActiveTab] = useState<"all" | "verified" | "pending">("all");
  const [donationListMode, setDonationListMode] = useState<"donations" | "attempts">("donations");
  const [activeDonationTab, setActiveDonationTab] = useState<"all" | "pending" | "failed" | "stale">("all");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedParticipant, setSelectedParticipant] = useState<Registration | null>(null);
  const [reconcilingPayment, setReconcilingPayment] = useState("");
  const [paymentRecoveryError, setPaymentRecoveryError] = useState("");
  const [paypalCaptureIds, setPaypalCaptureIds] = useState<Record<string, string>>({});

  const loadRegistrations = useCallback(async () => {
    if (!functions) {
      setRegistrationLoadError("Registration service is not configured.");
      setIsLoadingRegistrations(false);
      return;
    }

    setIsLoadingRegistrations(true);
    setRegistrationLoadError("");
    try {
      const listRegistrations = httpsCallable<unknown, ListRegistrationsResponse>(functions, "listEventRegistrations");
      const response = await listRegistrations();
      setRegistrations(response.data.registrations.map((item) => ({
        ...item,
        feeKes: getRegistrationFee(item.registrationTier, item.feeKes),
      })));
    } catch (cause) {
      setRegistrationLoadError(cause instanceof Error ? cause.message : "Could not load event registrations.");
    } finally {
      setIsLoadingRegistrations(false);
    }
  }, []);

  const confirmRegistration = async (item: Registration) => {
    if (!functions || !window.confirm(item.registrationTier === "Beneficiary school student" ?
      `Confirm ${item.fullName}'s free beneficiary-school entry?` :
      `Confirm payment for ${item.fullName} (${item.registrationTier}, KSh ${formatKsh(item.feeKes)})?`)) return;
    setReconcilingPayment(`admin:${item.id}`);
    setPaymentRecoveryError("");
    try {
      const confirm = httpsCallable<{registrationId: string}, {paymentStatus: "verified"}>(functions, "confirmRaceRegistration");
      await confirm({registrationId: item.id});
      await loadRegistrations();
    } catch (cause) {
      setPaymentRecoveryError(cause instanceof Error ? cause.message : "Could not confirm this registration.");
    } finally {
      setReconcilingPayment("");
    }
  };

  const loadSponsors = useCallback(async () => {
    if (!functions) {
      setSponsorLoadError("Sponsor service is not configured.");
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
      setSponsorLoadError(cause instanceof Error ? cause.message : "Could not load event sponsors.");
    } finally {
      setIsLoadingSponsors(false);
    }
  }, []);

  const loadSponsorInquiries = useCallback(async () => {
    if (!functions) {
      setInquiryLoadError("Sponsor enquiry service is not configured.");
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
      setInquiryLoadError(cause instanceof Error ? cause.message : "Could not load sponsor enquiries.");
    } finally {
      setIsLoadingInquiries(false);
    }
  }, []);

  const loadDonations = useCallback(async () => {
    if (!functions) {
      setDonationLoadError("Donation service is not configured.");
      setIsLoadingDonations(false);
      return;
    }

    setIsLoadingDonations(true);
    setDonationLoadError("");
    try {
      const listDonations = httpsCallable<unknown, ListGeneralDonationsResponse>(functions, "listGeneralDonations");
      const response = await listDonations();
      const normalizedDonations = response.data.donations.map((donation) => ({
        ...donation,
        amount: typeof donation.amount === "number" && Number.isFinite(donation.amount) ? donation.amount : 0,
        donorName: typeof donation.donorName === "string" ? donation.donorName : "Anonymous donor",
        donorEmail: typeof donation.donorEmail === "string" ? donation.donorEmail : "",
        paymentReceipt: typeof donation.paymentReceipt === "string" ? donation.paymentReceipt : "",
        paymentReference: typeof donation.paymentReference === "string" ? donation.paymentReference : donation.id,
      }));
      setDonations(removeDuplicateVerifiedDonations(normalizedDonations));
    } catch (cause) {
      setDonationLoadError(cause instanceof Error ? cause.message : "Could not load general donations.");
    } finally {
      setIsLoadingDonations(false);
    }
  }, []);

  const loadDonationAttempts = useCallback(async () => {
    if (!functions) {
      setDonationAttemptsLoadError("Donation service is not configured.");
      setIsLoadingDonationAttempts(false);
      return;
    }
    setIsLoadingDonationAttempts(true);
    setDonationAttemptsLoadError("");
    try {
      const listAttempts = httpsCallable<unknown, ListDonationAttemptsResponse>(functions, "listDonationAttempts");
      const response = await listAttempts();
      setDonationAttempts(response.data.attempts.map((attempt) => ({
        ...attempt,
        amount: typeof attempt.amount === "number" && Number.isFinite(attempt.amount) ? attempt.amount : 0,
        donorName: typeof attempt.donorName === "string" ? attempt.donorName : "Anonymous donor",
        donorEmail: typeof attempt.donorEmail === "string" ? attempt.donorEmail : "",
        paymentReceipt: typeof attempt.paymentReceipt === "string" ? attempt.paymentReceipt : "",
        paymentReference: typeof attempt.paymentReference === "string" ? attempt.paymentReference : attempt.id,
      })));
    } catch (cause) {
      setDonationAttemptsLoadError(cause instanceof Error ? cause.message : "Could not load incomplete checkout attempts.");
    } finally {
      setIsLoadingDonationAttempts(false);
    }
  }, []);

  const reconcilePayPalPayment = async (
    kind: "donation" | "registration",
    id: string,
    orderId: string,
  ) => {
    if (!functions) return;
    const recoveryKey = `${kind}:${id}`;
    setReconcilingPayment(recoveryKey);
    setPaymentRecoveryError("");
    try {
      if (kind === "donation") {
        const capture = httpsCallable<
          {attemptId: string; orderId: string},
          {paymentStatus: "verified"; receipt: string}
        >(functions, "captureDonationPayPalOrder");
        await capture({attemptId: id, orderId});
        await loadDonations();
        await loadDonationAttempts();
      } else {
        const capture = httpsCallable<
          {registrationId: string; orderId: string},
          {paymentStatus: "verified"; paymentReceipt: string}
        >(functions, "captureRacePayPalOrder");
        await capture({registrationId: id, orderId});
        await loadRegistrations();
      }
    } catch (cause) {
      setPaymentRecoveryError(cause instanceof Error ? cause.message : "Could not verify this PayPal payment.");
    } finally {
      setReconcilingPayment("");
    }
  };

  const reconcileByCaptureId = async (
    kind: "donation" | "registration",
    id: string,
    automatic = false,
  ) => {
    if (!functions) return;
    const captureKey = `${kind}:${id}`;
    const captureId = automatic ? "" : paypalCaptureIds[captureKey]?.trim() ?? "";
    if (!automatic && !/^[A-Z0-9]{10,24}$/i.test(captureId)) {
      setPaymentRecoveryError("Enter the Merchant Transaction ID from the PayPal receipt.");
      return;
    }
    const recoveryKey = `${automatic ? "auto" : "capture"}:${captureKey}`;
    setReconcilingPayment(recoveryKey);
    setPaymentRecoveryError("");
    try {
      if (kind === "donation") {
        const reconcile = httpsCallable<
          {attemptId: string; captureId: string},
          {paymentStatus: "verified"; receipt: string}
        >(functions, "reconcileDonationPayPalCapture");
        await reconcile({attemptId: id, captureId});
        await loadDonations();
        await loadDonationAttempts();
      } else {
        const reconcile = httpsCallable<
          {registrationId: string; captureId: string},
          {paymentStatus: "verified"; paymentReceipt: string}
        >(functions, "reconcileRacePayPalCapture");
        await reconcile({registrationId: id, captureId});
        await loadRegistrations();
      }
      setPaypalCaptureIds((current) => ({...current, [captureKey]: ""}));
    } catch (cause) {
      setPaymentRecoveryError(cause instanceof Error ? cause.message : "Could not verify this PayPal capture.");
    } finally {
      setReconcilingPayment("");
    }
  };

  useEffect(() => {
    void loadRegistrations();
    void loadSponsors();
    void loadSponsorInquiries();
    if (functions) {
      const configurePayPal = httpsCallable(functions, "ensurePayPalWebhook");
      void configurePayPal().catch((cause) => {
        setPaymentRecoveryError(cause instanceof Error ? cause.message : "Automatic PayPal verification could not be configured.");
      });
    }
  }, [loadRegistrations, loadSponsors, loadSponsorInquiries]);

  useEffect(() => {
    const refreshActivePayments = () => {
      if (activeView === "donations") {
        void loadDonations();
        void loadDonationAttempts();
      }
      if (activeView === "registrations") void loadRegistrations();
    };
    const timer = window.setInterval(refreshActivePayments, 20000);
    return () => window.clearInterval(timer);
  }, [activeView, loadDonationAttempts, loadDonations, loadRegistrations]);

  const EVENT_CAPACITY = 500;
  const verifiedCount = registrations.filter(r => r.paymentStatus === 'verified').length;
  const pendingCount = registrations.filter(r => r.paymentStatus === 'pending').length;
  const ticketRevenue = registrations.reduce((total, item) => total + (item.paymentStatus === "verified" ? item.feeKes : 0), 0);
  const sponsorshipTotal = sponsors.reduce((acc, s) => acc + (s.status === "Confirmed" ? s.amount : 0), 0);
  const totalFunds = ticketRevenue + sponsorshipTotal;

  const handleSignOut = async () => {
    setSignOutError("");
    try {
      await onSignOut();
    } catch {
      setSignOutError("Could not sign out. Please try again.");
    }
  };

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
    } : {
      companyName: "",
      contactPerson: "",
      email: "",
      amount: "",
      status: "Pledged",
      logoSubmitted: false,
    });
    setSponsorEditorOpen(true);
  };

  const saveSponsor = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!functions) {
      setSponsorSaveError("Sponsor service is not configured.");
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

  const deleteSponsor = async (sponsor: Sponsor) => {
    if (!functions || !window.confirm(`Delete ${sponsor.companyName} from the sponsor list?`)) return;
    setSponsorSaveError("");
    try {
      const remove = httpsCallable<{id: string}, {deleted: true}>(functions, "deleteEventSponsor");
      await remove({id: sponsor.id});
      await loadSponsors();
    } catch (cause) {
      setSponsorSaveError(cause instanceof Error ? cause.message : "Could not delete this sponsor.");
    }
  };

  const filteredData = registrations.filter((item) => {
    const matchesSearch =
      item.fullName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.phone?.includes(searchTerm) ||
      item.paymentReceipt?.toLowerCase().includes(searchTerm.toLowerCase());

    const matchesTab =
      activeTab === "all" ? true : item.paymentStatus === activeTab;

    const matchesCategory =
      selectedCategory === "all" ? true : item.category === selectedCategory;

    return matchesSearch && matchesTab && matchesCategory;
  });

  const filteredDonations = donations.filter((item) => {
    const matchesSearch =
      item.donorName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.donorEmail.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.paymentReceipt.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.paymentReference.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesSearch;
  });
  const filteredDonationAttempts = donationAttempts.filter((item) => {
    const matchesSearch =
      item.donorName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.donorEmail.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.paymentReceipt.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.paymentReference.toLowerCase().includes(searchTerm.toLowerCase()) ||
      item.paypalOrderId.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesTab = activeDonationTab === "all" || (activeDonationTab === "stale" ? isStaleDonation(item) :
      activeDonationTab === "pending" ? item.paymentStatus === "pending" && !isStaleDonation(item) : item.paymentStatus === activeDonationTab);
    return matchesSearch && matchesTab;
  });
  const filteredSponsorInquiries = sponsorInquiries.filter((item) => {
    const query = searchTerm.toLowerCase();
    return [item.contactName, item.organization, item.contactEmail, item.contactPhone, item.supportMessage, item.status]
      .some((value) => value.toLowerCase().includes(query));
  });
  const verifiedDonationCount = donations.length;
  const donationAttemptCount = donationAttempts.length;
  const pendingDonationCount = donationAttempts.filter((donation) => donation.paymentStatus === "pending" && !isStaleDonation(donation)).length;
  const staleDonationCount = donationAttempts.filter(isStaleDonation).length;
  const visibleDonationRows = donationListMode === "donations" ? filteredDonations : filteredDonationAttempts;
  const isLoadingDonationList = donationListMode === "donations" ? isLoadingDonations : isLoadingDonationAttempts;
  const donationListError = donationListMode === "donations" ? donationLoadError : donationAttemptsLoadError;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 p-4 md:p-8 font-sans antialiased">
      <div className="max-w-7xl mx-auto">
        
        {/* Top Header */}
        <div className="flex flex-col md:flex-row md:items-start justify-between pb-6 border-b border-slate-200 gap-4">
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <a 
                href="/" 
                className="p-2 bg-white border border-slate-200 hover:bg-slate-100 rounded-xl text-slate-600 transition shadow-xs"
                title="Return to website"
              >
                <ArrowLeft className="w-4 h-4" />
              </a>
              <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
                Wahome Foundation Admin
              </h1>
              <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-semibold px-3 py-1 rounded-full">
                {activeView === "donations" ? "General Donations" : activeView === "inquiries" ? "Sponsor Enquiries" : "Miles for Minds 2027"}
              </span>
            </div>
            <p className="text-sm text-slate-500 mt-1 pl-11">
              {activeView === "donations" ? "General donor contributions and PayPal payment ledger." : activeView === "inquiries" ? "Incoming sponsorship requests from the event website." : "Event registration portal and PayPal payment ledger."}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <div className="bg-white p-1 rounded-xl border border-slate-200 shadow-xs flex items-center gap-1">
                <button
                  onClick={() => setActiveView("registrations")}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                    activeView === "registrations"
                      ? "bg-slate-900 text-white font-semibold"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  Attendees
                </button>
                <button
                  onClick={() => setActiveView("sponsors")}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                    activeView === "sponsors"
                      ? "bg-slate-900 text-white font-semibold"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <Handshake className="w-3.5 h-3.5" />
                  Sponsors ({sponsors.length})
                </button>
                <button
                  onClick={() => {
                    setActiveView("inquiries");
                    void loadSponsorInquiries();
                  }}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                    activeView === "inquiries"
                      ? "bg-slate-900 text-white font-semibold"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <Mail className="w-3.5 h-3.5" />
                  Sponsor Enquiries ({sponsorInquiries.length})
                </button>
                <button
                  onClick={() => {
                    setActiveView("donations");
                    void loadDonations();
                    void loadDonationAttempts();
                  }}
                  className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-medium transition ${
                    activeView === "donations"
                      ? "bg-slate-900 text-white font-semibold"
                      : "text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <Heart className="w-3.5 h-3.5" />
                  General Donations ({donations.length})
                </button>
              </div>

              <button
                onClick={() => {
                  const donationExport = activeView === "donations";
                  const attemptExport = donationExport && donationListMode === "attempts";
                  const inquiryExport = activeView === "inquiries";
                  const headers = inquiryExport
                    ? ["Contact Name", "Organization", "Email", "Phone", "Support Message", "Status", "Submitted At"]
                    : donationExport
                      ? ["Donor Name", "Email", "Amount", "Currency", "Payment Provider", "Receipt", "Reference", "Status", "Created At"]
                      : ["Name", "Age", "Gender", "Email", "Phone", "Race Category", "Registration Tier", "Fee KES", "Beneficiary School", "School Representative", "Payment Method", "Receipt", "Status"];
                  const rows = inquiryExport
                    ? sponsorInquiries.map((inquiry) => [inquiry.contactName, inquiry.organization, inquiry.contactEmail, inquiry.contactPhone, inquiry.supportMessage, inquiry.status, inquiry.submittedAt])
                    : donationExport
                      ? (attemptExport ? donationAttempts : donations).map((donation) => [donation.donorName, donation.donorEmail, (typeof donation.amount === "number" ? donation.amount : 0).toFixed(2), donation.currency, donation.paymentProvider, donation.paymentReceipt, donation.paymentReference, donation.paymentStatus, donation.createdAt])
                      : registrations.map((registration) => [registration.fullName, registration.age, registration.gender || "", registration.email, registration.phone, registration.category, registration.registrationTier, registration.feeKes, registration.beneficiarySchoolName, registration.schoolRepresentativeName, registration.paymentMethod || "", registration.paymentReceipt || "", registration.paymentStatus]);
                  const escapeCsv = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
                  const csvContent = "data:text/csv;charset=utf-8," + [headers, ...rows].map((row) => row.map(escapeCsv).join(",")).join("\r\n");
                  const encodedUri = encodeURI(csvContent);
                  const link = document.createElement("a");
                  link.setAttribute("href", encodedUri);
                  link.setAttribute("download", inquiryExport ? "sponsor_enquiries.csv" : donationExport ? attemptExport ? "donation_checkout_attempts.csv" : "general_donations.csv" : "miles_for_minds_ledger.csv");
                  document.body.appendChild(link);
                  link.click();
                  link.remove();
                }}
                className="flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold px-4 py-2 rounded-xl text-xs transition shadow-xs"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeView === "donations") {
                    void loadDonations();
                    void loadDonationAttempts();
                  } else if (activeView === "registrations") void loadRegistrations();
                  else if (activeView === "sponsors") void loadSponsors();
                  else void loadSponsorInquiries();
                }}
                disabled={activeView === "donations" ? isLoadingDonations || isLoadingDonationAttempts : activeView === "registrations" ? isLoadingRegistrations : activeView === "sponsors" ? isLoadingSponsors : isLoadingInquiries}
                className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-50"
                title={activeView === "donations" ? "Refresh general donations" : activeView === "registrations" ? "Refresh participant registrations" : activeView === "sponsors" ? "Refresh event sponsors" : "Refresh sponsor enquiries"}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${(activeView === "donations" ? isLoadingDonations || isLoadingDonationAttempts : activeView === "registrations" ? isLoadingRegistrations : activeView === "sponsors" ? isLoadingSponsors : isLoadingInquiries) ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>
          </div>

          <div className="flex items-center self-end md:self-auto">
            <button
              type="button"
              onClick={handleSignOut}
              className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>
        {signOutError && <p role="alert" className="mt-3 text-right text-sm text-red-600">{signOutError}</p>}
        {paymentRecoveryError && <p role="alert" className="mt-3 text-right text-sm text-red-600">{paymentRecoveryError}</p>}
        {/* Seamless Horizontal Divider Stat Banner (Replaces AI Boxes) */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 mt-6 shadow-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 gap-4 sm:gap-0">
            
            <div className="sm:px-6 first:pl-0">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-1">
                <Target className="w-4 h-4 text-emerald-600" /> Attendance Capacity
              </div>
              <div className="text-2xl font-bold text-slate-900 tracking-tight">
                {registrations.length} <span className="text-xs font-normal text-slate-400">/ {EVENT_CAPACITY} Limit</span>
              </div>
              <div className="w-full bg-slate-100 rounded-full h-1.5 mt-2.5 overflow-hidden">
                <div 
                  className="bg-emerald-600 h-1.5 rounded-full" 
                  style={{ width: `${(registrations.length / EVENT_CAPACITY) * 100}%` }}
                ></div>
              </div>
            </div>

            <div className="sm:px-6 pt-4 sm:pt-0">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-1">
                <ShieldCheck className="w-4 h-4 text-emerald-600" /> Ticket Revenue
              </div>
              <div className="text-2xl font-bold text-slate-900 tracking-tight">
                KSh {ticketRevenue.toLocaleString()}
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                {verifiedCount} confirmed registrations
              </p>
            </div>

            <div className="sm:px-6 pt-4 sm:pt-0">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-1">
                <Building className="w-4 h-4 text-blue-600" /> Sponsorship Raised
              </div>
              <div className="text-2xl font-bold text-slate-900 tracking-tight">
                KSh {sponsorshipTotal.toLocaleString()}
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                {sponsors.filter(s => s.status === 'Confirmed').length} corporate partners
              </p>
            </div>

            <div className="sm:px-6 pt-4 sm:pt-0">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-1">
                <PieChart className="w-4 h-4 text-amber-600" /> Total Funds
              </div>
              <div className="text-2xl font-bold text-slate-900 tracking-tight">
                KSh {totalFunds.toLocaleString()}
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                Combined ticket & sponsor capital
              </p>
            </div>

          </div>
        </div>

        {/* Dynamic Section Content */}
        {activeView === "registrations" ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 mt-6 shadow-xs">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-100">
              <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-xl">
                <button
                  onClick={() => setActiveTab("all")}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    activeTab === "all"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  All ({registrations.length})
                </button>
                <button
                  onClick={() => setActiveTab("verified")}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    activeTab === "verified"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Confirmed ({verifiedCount})
                </button>
                <button
                  onClick={() => setActiveTab("pending")}
                  className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition ${
                    activeTab === "pending"
                      ? "bg-white text-slate-900 shadow-xs"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  Pending ({pendingCount})
                </button>
              </div>

              <div className="flex items-center gap-3 w-full md:w-auto">
                <div className="relative w-full md:w-72">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search name, phone, PayPal receipt..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder-slate-400 focus:outline-none focus:border-emerald-600 focus:bg-white transition"
                  />
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <Filter className="w-4 h-4 text-slate-400" />
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="bg-slate-50 border border-slate-200 text-slate-700 text-xs rounded-xl px-3 py-2 focus:outline-none focus:border-emerald-600"
                  >
                    <option value="all">All Categories</option>
                    <option value="Children's Fun Run">Children's Fun Run</option>
                    <option value="5KM Run/Walk">5KM Run/Walk</option>
                    <option value="10KM Run">10KM Run</option>
                    <option value="21KM Half Marathon">21KM Half Marathon</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-3">
              {isLoadingRegistrations ? (
                <div className="py-16 text-center text-slate-500">Loading registrations…</div>
              ) : registrationLoadError ? (
                <div role="alert" className="py-10 text-center text-red-700 bg-red-50 rounded-xl border border-red-100">
                  <p>{registrationLoadError}</p>
                  <p className="mt-1 text-xs text-red-600">Check that this signed-in account has a staff or superadmin record.</p>
                </div>
              ) : filteredData.length === 0 ? (
                <div className="py-16 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  No registration entries found for this event.
                </div>
              ) : (
                filteredData.map((item) => (
                  <div
                    key={item.id}
                    className="bg-slate-50 hover:bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 transition shadow-xs"
                  >
                    <div className="flex items-start gap-3.5">
                      <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-100 flex items-center justify-center font-bold text-sm shrink-0">
                        <Users className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-semibold text-slate-900">
                            {item.fullName}
                          </h3>
                          <span className="bg-slate-200 text-slate-700 text-[10px] font-medium px-2 py-0.5 rounded">
                            {item.category}
                          </span>
                          <span className="bg-blue-100 text-blue-800 text-[10px] font-medium px-2 py-0.5 rounded">{item.registrationTier}</span>
                          <span className="text-[11px] font-semibold text-slate-600">{item.feeKes === 0 ? "Free" : `KSh ${formatKsh(item.feeKes)}`}</span>
                          <span className="text-[11px] text-slate-400">Age: {item.age}</span>
                          {item.gender && <span className="text-[11px] text-slate-400">Gender: {item.gender === "male" ? "Male" : "Female"}</span>}
                        </div>
                        <div className="flex items-center gap-3 text-xs text-slate-500 mt-1 flex-wrap">
                          <span>{item.email}</span>
                          <span>•</span>
                          <span>{item.phone}</span>
                          {item.beneficiarySchoolName && <span className="text-blue-700">School: {item.beneficiarySchoolName} · Rep: {item.schoolRepresentativeName}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between md:justify-end gap-6 pt-3 md:pt-0 border-t md:border-t-0 border-slate-200">
                      <div className="text-right">
                        <div className="text-xs text-slate-400 mb-0.5">
                          {item.paymentMethod ? `${item.paymentMethod === "paypal" ? "PayPal" : item.paymentMethod === "school_sponsored" ? "School sponsored" : item.paymentMethod === "admin_confirmed" ? "Admin confirmed" : item.paymentMethod}: ` : "Payment: "}<span className="font-mono text-slate-800 font-medium">{item.paymentReceipt || "—"}</span>
                        </div>
                        {item.paymentStatus === "verified" ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                            <CheckCircle2 className="w-3 h-3" /> {item.feeKes === 0 ? "School entry confirmed" : "Payment confirmed"}
                          </span>
                        ) : item.paymentStatus === "failed" ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 bg-red-50 border border-red-200 px-2.5 py-0.5 rounded-full">
                            Payment failed
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-0.5 rounded-full">
                            <Clock className="w-3 h-3" /> Pending
                          </span>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-2 sm:flex-row sm:items-center">
                        {item.paymentStatus === "pending" && (
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {item.paymentMethod !== "paypal" && <button type="button" onClick={() => void confirmRegistration(item)} disabled={Boolean(reconcilingPayment)} className="rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                              {reconcilingPayment === `admin:${item.id}` ? "Confirming…" : item.feeKes === 0 ? "Confirm school entry" : "Confirm payment"}
                            </button>}
                            {item.paymentMethod === "paypal" && <>
                            {item.paymentMethod === "paypal" && item.paypalOrderId && (
                              <button
                                type="button"
                                onClick={() => void reconcilePayPalPayment("registration", item.id, item.paypalOrderId!)}
                                disabled={Boolean(reconcilingPayment)}
                                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                                title="Check the existing PayPal order and update this registration if payment completed"
                              >
                                {reconcilingPayment === `registration:${item.id}` ? "Checking…" : "Verify PayPal"}
                              </button>
                            )}
                            <input
                              aria-label={`PayPal capture ID for ${item.fullName}`}
                              value={paypalCaptureIds[`registration:${item.id}`] ?? ""}
                              onChange={(event) => setPaypalCaptureIds((current) => ({...current, [`registration:${item.id}`]: event.target.value.toUpperCase()}))}
                              placeholder="Capture / transaction ID"
                              className="w-44 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-mono text-slate-700 placeholder:font-sans placeholder:text-slate-400"
                              title="Use this if the PayPal payment completed but this registration is still pending"
                            />
                            <button
                              type="button"
                              onClick={() => void reconcileByCaptureId("registration", item.id)}
                              disabled={Boolean(reconcilingPayment)}
                              className="rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                            >
                            {reconcilingPayment === `capture:registration:${item.id}` ? "Checking…" : "Verify capture"}
                            </button>
                          <button
                            type="button"
                            onClick={() => void reconcileByCaptureId("registration", item.id, true)}
                            disabled={Boolean(reconcilingPayment)}
                            className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                            title="Find the completed PayPal capture automatically from this saved order"
                          >
                            {reconcilingPayment === `auto:registration:${item.id}` ? "Searching…" : "Auto verify"}
                          </button>
                            </>}
                          </div>
                        )}
                        <button
                          onClick={() => setSelectedParticipant(item)}
                          className="p-2 text-slate-400 hover:text-slate-800 hover:bg-white rounded-lg transition border border-transparent hover:border-slate-200"
                          title="View Details"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : activeView === "donations" ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 mt-6 shadow-xs">
            <div className="flex flex-col gap-4 pb-6 border-b border-slate-100">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">General Donations</h2>
                  <p className="text-xs text-slate-500 mt-0.5">Only PayPal-confirmed payments count as donations. Unfinished checkouts are tracked separately.</p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-slate-500">Confirmed donations</p>
                  <p className="text-lg font-bold text-slate-900">{verifiedDonationCount}</p>
                  <p className="text-[11px] text-slate-400">Incomplete checkouts: {donationAttemptCount}</p>
                </div>
              </div>

              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl w-fit">
                  {(["donations", "attempts"] as const).map((mode) => (
                    <button
                      key={mode}
                      onClick={() => setDonationListMode(mode)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition ${
                        donationListMode === mode ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {mode === "donations" ? `Verified donations (${verifiedDonationCount})` : `Checkout attempts (${donationAttemptCount})`}
                    </button>
                  ))}
                </div>
                <div className="relative w-full md:w-72">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Search donor, email, or receipt..."
                    value={searchTerm}
                    onChange={(event) => setSearchTerm(event.target.value)}
                    className="w-full pl-9 pr-4 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl text-slate-800 placeholder-slate-400 focus:outline-none focus:border-emerald-600 focus:bg-white transition"
                  />
                </div>
              </div>
              {donationListMode === "attempts" && (
                <div className="flex flex-wrap items-center gap-1 bg-slate-100 p-1 rounded-xl w-fit">
                  {(["all", "pending", "stale", "failed"] as const).map((status) => (
                    <button
                      key={status}
                      onClick={() => setActiveDonationTab(status)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize transition ${
                        activeDonationTab === status ? "bg-white text-slate-900 shadow-xs" : "text-slate-600 hover:text-slate-900"
                      }`}
                    >
                      {status === "all" ? `All (${donationAttemptCount})` : status === "stale" ? `Stale (${staleDonationCount})` :
                        `${status} (${donationAttempts.filter((attempt) => attempt.paymentStatus === status && (status !== "pending" || !isStaleDonation(attempt))).length})`}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-col gap-3">
              {isLoadingDonationList ? (
                <div className="py-16 text-center text-slate-500">Loading general donations…</div>
              ) : donationListError ? (
                <div role="alert" className="py-10 text-center text-red-700 bg-red-50 rounded-xl border border-red-100">
                  <p>{donationListError}</p>
                  <p className="mt-1 text-xs text-red-600">Check that this signed-in account has a staff or superadmin record.</p>
                </div>
              ) : visibleDonationRows.length === 0 ? (
                <div className="py-16 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  {donationListMode === "donations" ? "No verified donations found." : "No incomplete checkout attempts found for this filter."}
                </div>
              ) : (
                visibleDonationRows.map((donation) => (
                  <div key={donation.id} className="bg-slate-50 hover:bg-white border border-slate-200 hover:border-slate-300 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 transition shadow-xs">
                    <div className="flex items-start gap-3.5">
                      <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-700 border border-rose-100 flex items-center justify-center shrink-0">
                        <Heart className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <h3 className="text-sm font-semibold text-slate-900">{donation.donorName}</h3>
                          <span className="bg-slate-200 text-slate-700 text-[10px] font-medium px-2 py-0.5 rounded">{donationListMode === "donations" ? "General donation" : "Checkout attempt"}</span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">{donation.donorEmail || "Email not provided"}</p>
                        <p className="text-[11px] text-slate-400 mt-1">{donation.createdAt ? new Date(donation.createdAt).toLocaleString() : "Date unavailable"}</p>
                      </div>
                    </div>

                    <div className="flex min-w-0 flex-col gap-3 pt-3 md:pt-0 border-t md:border-t-0 border-slate-200 md:w-[min(100%,34rem)]">
                      <div className="flex items-center justify-between gap-3 md:justify-end md:gap-6">
                        <div className="min-w-0 md:text-right">
                          <p className="text-base font-bold text-slate-900">{donation.currency} {(typeof donation.amount === "number" ? donation.amount : 0).toFixed(2)}</p>
                          <p className="truncate text-[11px] text-slate-500">{donation.paymentProvider ? `${donation.paymentProvider === "paypal" ? "PayPal" : donation.paymentProvider} · ` : ""}{donation.paymentReceipt || donation.paymentReference}</p>
                        </div>
                        <span className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full w-fit ${
                          donation.paymentStatus === "verified" ? "text-emerald-700 bg-emerald-50 border border-emerald-200" :
                            donation.paymentStatus === "failed" ? "text-red-700 bg-red-50 border border-red-200" :
                              "text-amber-700 bg-amber-50 border border-amber-200"
                        }`}>
                          {donation.paymentStatus === "verified" ? <CheckCircle2 className="w-3 h-3" /> : donation.paymentStatus === "pending" ? <Clock className="w-3 h-3" /> : null}
                          {donation.paymentStatus === "verified" ? "Verified" : donation.paymentStatus === "failed" ? "Failed" :
                            isStaleDonation(donation) ? "Stale pending" : "Pending"}
                        </span>
                      </div>
                      {donationListMode === "attempts" && donation.paymentStatus === "pending" && donation.paypalOrderId && (
                        <div className="flex w-full flex-wrap items-center justify-end gap-2">
                          <input
                            aria-label={`PayPal capture ID for ${donation.donorName}`}
                            value={paypalCaptureIds[`donation:${donation.id}`] ?? ""}
                            onChange={(event) => setPaypalCaptureIds((current) => ({...current, [`donation:${donation.id}`]: event.target.value.toUpperCase()}))}
                            placeholder="Capture / transaction ID"
                            className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-mono text-slate-700 placeholder:font-sans placeholder:text-slate-400"
                          />
                          <button
                            type="button"
                            onClick={() => void reconcileByCaptureId("donation", donation.id)}
                            disabled={Boolean(reconcilingPayment)}
                            className="shrink-0 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                          >
                            {reconcilingPayment === `capture:donation:${donation.id}` ? "Checking…" : "Verify capture"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void reconcileByCaptureId("donation", donation.id, true)}
                            disabled={Boolean(reconcilingPayment)}
                            className="shrink-0 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
                            title="Find the completed PayPal capture automatically from this saved order"
                          >
                            {reconcilingPayment === `auto:donation:${donation.id}` ? "Searching…" : "Auto verify"}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ) : activeView === "sponsors" ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 mt-6 shadow-xs">
            <div className="flex items-center justify-between pb-6 border-b border-slate-100">
              <div>
                <h2 className="text-base font-bold text-slate-900">Event Partners & Corporate Sponsors</h2>
                <p className="text-xs text-slate-500 mt-0.5">Track pledged funds and partner logo uploads.</p>
              </div>
              <button
                type="button"
                onClick={() => openSponsorEditor()}
                className="flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 rounded-xl text-xs font-semibold transition"
              >
                <Plus className="w-4 h-4" />
                Add Sponsor
              </button>
            </div>

            {sponsorSaveError && <p role="alert" className="mt-4 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">{sponsorSaveError}</p>}

            <div className="mt-6 flex flex-col gap-3">
              {isLoadingSponsors ? (
                <div className="py-16 text-center text-slate-500">Loading sponsors…</div>
              ) : sponsorLoadError ? (
                <div role="alert" className="py-10 text-center text-red-700 bg-red-50 rounded-xl border border-red-100">
                  <p>{sponsorLoadError}</p>
                  <p className="mt-1 text-xs text-red-600">Check that this signed-in account has a staff or superadmin record.</p>
                </div>
              ) : sponsors.length === 0 ? (
                <div className="py-16 text-center text-slate-400 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                  No event sponsors yet. Add a sponsor to start the list.
                </div>
              ) : sponsors.map((sponsor) => (
                <div
                  key={sponsor.id}
                  className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 transition"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 border border-blue-100 flex items-center justify-center font-bold text-sm shrink-0">
                      <Building className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h3 className="text-sm font-semibold text-slate-900">
                          {sponsor.companyName}
                        </h3>
                      </div>
                      <div className="flex items-center gap-3 text-xs text-slate-500 mt-1 flex-wrap">
                        <span>Contact: {sponsor.contactPerson}</span>
                        <span>•</span>
                        <span>{sponsor.email}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between md:justify-end gap-4 pt-3 md:pt-0 border-t md:border-t-0 border-slate-200">
                    <div className="text-right">
                      <div className="text-sm font-bold text-slate-900 mb-0.5">
                        KSh {formatKsh(sponsor.amount)}
                      </div>
                      <div className="flex items-center justify-end gap-2 text-xs">
                        {sponsor.logoSubmitted ? (
                          <span className="text-emerald-700 text-[10px] font-medium">Logo Uploaded</span>
                        ) : (
                          <span className="text-amber-700 text-[10px] font-medium">Logo Pending</span>
                        )}
                        <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          sponsor.status === "Confirmed" ? "bg-emerald-50 text-emerald-700 border border-emerald-200" : "bg-amber-50 text-amber-700 border border-amber-200"
                        }`}>
                          {sponsor.status}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openSponsorEditor(sponsor)}
                        className="p-2 text-slate-500 hover:text-slate-900 hover:bg-white rounded-lg border border-transparent hover:border-slate-200"
                        title={`Edit ${sponsor.companyName}`}
                        aria-label={`Edit ${sponsor.companyName}`}
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteSponsor(sponsor)}
                        className="p-2 text-slate-500 hover:text-red-700 hover:bg-white rounded-lg border border-transparent hover:border-red-200"
                        title={`Delete ${sponsor.companyName}`}
                        aria-label={`Delete ${sponsor.companyName}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 mt-6 shadow-xs">
            <div className="flex flex-col gap-4 pb-6 border-b border-slate-100 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900">Sponsor Enquiries</h2>
                <p className="mt-0.5 text-xs text-slate-500">Incoming requests submitted through the Miles for Minds sponsor form.</p>
              </div>
              <span className="w-fit rounded-full border border-blue-100 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800">{sponsorInquiries.length} total</span>
            </div>

            <div className="relative mt-5 w-full md:w-80">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                placeholder="Search contact, organization, or message..."
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-4 text-xs text-slate-800 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="mt-5 flex flex-col gap-3">
              {isLoadingInquiries ? (
                <div className="py-16 text-center text-slate-500">Loading sponsor enquiries…</div>
              ) : inquiryLoadError ? (
                <div role="alert" className="rounded-xl border border-red-100 bg-red-50 py-10 text-center text-red-700">
                  <p>{inquiryLoadError}</p>
                  <p className="mt-1 text-xs text-red-600">Check that this signed-in account has a staff or superadmin record.</p>
                </div>
              ) : filteredSponsorInquiries.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 py-16 text-center text-slate-400">
                  {sponsorInquiries.length === 0 ? "No sponsor enquiries have been submitted yet." : "No enquiries match this search."}
                </div>
              ) : filteredSponsorInquiries.map((inquiry) => (
                <article key={inquiry.id} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-blue-100 bg-blue-50 text-blue-700">
                        <Mail className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-semibold text-slate-900">{inquiry.contactName || "Unnamed contact"}</h3>
                        {inquiry.organization && <p className="mt-0.5 text-xs font-medium text-slate-600">{inquiry.organization}</p>}
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                          {inquiry.contactEmail && <a className="hover:text-blue-700 hover:underline" href={`mailto:${inquiry.contactEmail}`}>{inquiry.contactEmail}</a>}
                          {inquiry.contactPhone && <a className="hover:text-blue-700 hover:underline" href={`tel:${inquiry.contactPhone}`}>{inquiry.contactPhone}</a>}
                        </div>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 sm:flex-col sm:items-end">
                      <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-amber-800">{inquiry.status || "new"}</span>
                      <time className="text-[11px] text-slate-400" dateTime={inquiry.submittedAt || undefined}>{inquiry.submittedAt ? new Date(inquiry.submittedAt).toLocaleString() : "Date unavailable"}</time>
                    </div>
                  </div>
                  <div className="mt-4 rounded-lg border border-slate-200 bg-white p-3 text-sm leading-relaxed text-slate-700 whitespace-pre-wrap">{inquiry.supportMessage || "No message provided."}</div>
                  <p className="mt-2 text-[10px] text-slate-400">Reference: {inquiry.id}</p>
                </article>
              ))}
            </div>
          </div>
        )}

        {sponsorEditorOpen && (
          <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
            <form onSubmit={(event) => void saveSponsor(event)} className="bg-white border border-slate-200 rounded-2xl w-full max-w-xl p-6 shadow-xl max-h-[90vh] overflow-y-auto">
              <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-100">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">{editingSponsor ? "Edit sponsor" : "Add sponsor"}</h2>
                  <p className="text-xs text-slate-500 mt-1">Changes are saved to the event sponsor list.</p>
                </div>
                <button type="button" onClick={() => setSponsorEditorOpen(false)} className="p-2 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded-lg" aria-label="Close sponsor editor">
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-5">
                <label className="text-xs font-semibold text-slate-700 sm:col-span-2">
                  Company or organization
                  <input required maxLength={150} value={sponsorForm.companyName} onChange={(event) => setSponsorForm({...sponsorForm, companyName: event.target.value})} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-900 focus:outline-none focus:border-emerald-600" />
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  Contact person
                  <input required maxLength={150} value={sponsorForm.contactPerson} onChange={(event) => setSponsorForm({...sponsorForm, contactPerson: event.target.value})} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-900 focus:outline-none focus:border-emerald-600" />
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  Contact email
                  <input required type="email" maxLength={254} value={sponsorForm.email} onChange={(event) => setSponsorForm({...sponsorForm, email: event.target.value})} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-900 focus:outline-none focus:border-emerald-600" />
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  Amount (KSh)
                  <input required type="text" inputMode="numeric" placeholder="Enter any amount" value={sponsorForm.amount} onChange={(event) => setSponsorForm({...sponsorForm, amount: formatKshInput(event.target.value)})} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-900 focus:outline-none focus:border-emerald-600" />
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  Status
                  <select value={sponsorForm.status} onChange={(event) => setSponsorForm({...sponsorForm, status: event.target.value as Sponsor["status"]})} className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal text-slate-900 focus:outline-none focus:border-emerald-600">
                    <option value="Pledged">Pledged</option>
                    <option value="Confirmed">Confirmed</option>
                  </select>
                </label>
                <label className="flex items-center gap-2 self-end pb-2 text-xs font-medium text-slate-700">
                  <input type="checkbox" checked={sponsorForm.logoSubmitted} onChange={(event) => setSponsorForm({...sponsorForm, logoSubmitted: event.target.checked})} className="h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600" />
                  Sponsor logo received
                </label>
              </div>

              {sponsorSaveError && <p role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">{sponsorSaveError}</p>}
              <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                <button type="button" onClick={() => setSponsorEditorOpen(false)} className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50">Cancel</button>
                <button type="submit" disabled={isSavingSponsor} className="px-4 py-2 rounded-xl bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50">{isSavingSponsor ? "Saving…" : editingSponsor ? "Save changes" : "Add sponsor"}</button>
              </div>
            </form>
          </div>
        )}

        {/* Modal View */}
        {selectedParticipant && (
          <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4">
            <div className="bg-white border border-slate-200 rounded-2xl w-full max-w-lg p-6 relative text-slate-800 shadow-xl">
              <button 
                onClick={() => setSelectedParticipant(null)}
                className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-slate-800 rounded-lg hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-100 flex items-center justify-center font-bold">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">{selectedParticipant.fullName}</h3>
                  <span className="text-xs text-slate-400">ID: {selectedParticipant.id}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 my-6 text-xs">
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <span className="text-slate-400 block mb-1">Category</span>
                  <span className="text-slate-900 font-semibold">{selectedParticipant.category}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <span className="text-slate-400 block mb-1">Registration package</span>
                  <span className="text-slate-900 font-semibold">{selectedParticipant.registrationTier} · {selectedParticipant.feeKes === 0 ? "Free" : `KSh ${formatKsh(selectedParticipant.feeKes)}`}</span>
                </div>
                {selectedParticipant.beneficiarySchoolName && <div className="bg-blue-50 p-3 rounded-xl border border-blue-100 col-span-2">
                  <span className="text-slate-400 block mb-1">Beneficiary school</span>
                  <span className="text-slate-900 font-semibold">{selectedParticipant.beneficiarySchoolName}</span>
                  <span className="mt-1 block text-slate-600">Submitted by {selectedParticipant.schoolRepresentativeName} · {selectedParticipant.schoolRepresentativeEmail} · {selectedParticipant.schoolRepresentativePhone}</span>
                </div>}
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <span className="text-slate-400 block mb-1">Age</span>
                  <span className="text-slate-900 font-semibold">{selectedParticipant.age} years</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <span className="text-slate-400 block mb-1">Phone</span>
                  <span className="text-slate-900 font-semibold">{selectedParticipant.phone}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100">
                  <span className="text-slate-400 block mb-1">Email</span>
                  <span className="text-slate-900 font-semibold truncate block">{selectedParticipant.email}</span>
                </div>
                <div className="bg-slate-50 p-3 rounded-xl border border-slate-100 col-span-2">
                  <span className="text-slate-400 block mb-1">Payment receipt or reference</span>
                  <span className="text-emerald-700 font-mono font-bold text-sm">{selectedParticipant.paymentReceipt || "Pending Payment"}</span>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                <button
                  onClick={() => setSelectedParticipant(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl text-xs font-semibold transition"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
