import {useCallback, useEffect, useMemo, useState} from "react";
import {httpsCallable} from "firebase/functions";
import {Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis} from "recharts";
import {CalendarDays} from "lucide-react";
import {SearchInput} from "./components/admin/SearchInput";
import {SegmentedControl} from "./components/admin/SegmentedControl";
import {functions} from "../lib/firebase";
import {Calendar} from "./components/ui/calendar";
import {Pagination, paginateRows, type AdminPageSize} from "./components/admin/Pagination";
import {downloadExcel, type ExcelColumn} from "../lib/excelExport";
import "./AdminReportsView.css";

const TIMEZONE = "Africa/Nairobi";
const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
type Preset = "this-month" | "last-month" | "this-year" | "last-year" | "custom";
type ReportRange = {startDate: string; endDate: string};
type ReportPage = "received" | "status" | "records";
type DateSide = "from" | "to";
type RecordSortKey = "donorName" | "donorEmail" | "amount" | "status" | "date" | "receipt";

type ReportResponse = {
  range: ReportRange & {timezone: string};
  totalsByCurrency: Record<string, {receivedAmount: number; receivedCount: number; averageDonation: number}>;
  byMonth: Array<{month: string; currency: string; receivedAmount: number; receivedCount: number}>;
  byStatus: Array<{status: string; currency: string; count: number; amount: number}>;
  recent: Array<{id: string; donorName: string; donorEmail: string; amount: number; currency: string; status: string; date: string; receipt: string; reference: string}>;
  warnings: Array<{id: string; status: string; message: string}>;
  generatedAt: string;
};

function datePartsInNairobi(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit"}).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {year: Number(values.year), month: Number(values.month), day: Number(values.day)};
}
function dateString(year: number, month: number, day: number) {
  return String(year).padStart(4, "0") + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
}
/*
 * A report date reads the way every other date in the admin reads —
 * "Dec 1, 2026" — rather than the "Dec,01-2026" this used to write.
 */
export function formatReportDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return value;
  return MONTH_LABELS[Number(match[2]) - 1] + " " + Number(match[3]) + ", " + match[1];
}
/*
 * These date fields are typed into, so the parser stays deliberately wider
 * than the formatter: the new "Dec 1, 2026", and the old "Dec,01-2026" that
 * anyone who learned this screen already has in their fingers.
 */
function parseDisplayDate(value: string): string | null {
  const match = /^([A-Za-z]{3})[\s,]+(\d{1,2})[,\s-]\s*(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const month = MONTH_LABELS.findIndex((label) => label.toLowerCase() === match[1].toLowerCase()) + 1;
  const day = Number(match[2]);
  const year = Number(match[3]);
  if (!month) return null;
  const check = new Date(0);
  check.setUTCFullYear(year, month - 1, day);
  check.setUTCHours(0, 0, 0, 0);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return dateString(year, month, day);
}
function dateWithinFiveYears(startDate: string, endDate: string): boolean {
  const [year, month, day] = startDate.split("-").map(Number);
  const anniversary = new Date(0);
  anniversary.setUTCFullYear(year + 5, month - 1, day);
  anniversary.setUTCHours(0, 0, 0, 0);
  if (anniversary.getUTCMonth() !== month - 1) anniversary.setUTCDate(0);
  return endDate <= dateString(anniversary.getUTCFullYear(), anniversary.getUTCMonth() + 1, anniversary.getUTCDate());
}
function localDateFromIso(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return undefined;
  const date = new Date(0);
  date.setFullYear(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  date.setHours(12, 0, 0, 0);
  return date;
}
function isoFromLocalDate(value: Date): string {
  return dateString(value.getFullYear(), value.getMonth() + 1, value.getDate());
}
function dateRangeForPreset(preset: Exclude<Preset, "custom">, now = new Date()): ReportRange {
  const {year, month} = datePartsInNairobi(now);
  if (preset === "this-month") return {startDate: dateString(year, month, 1), endDate: dateString(year, month, new Date(Date.UTC(year, month, 0)).getUTCDate())};
  if (preset === "last-month") {
    const last = new Date(Date.UTC(year, month - 2, 1));
    return {startDate: dateString(last.getUTCFullYear(), last.getUTCMonth() + 1, 1), endDate: dateString(last.getUTCFullYear(), last.getUTCMonth() + 1, new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1, 0)).getUTCDate())};
  }
  return preset === "this-year" ? {startDate: dateString(year, 1, 1), endDate: dateString(year, 12, 31)} : {startDate: dateString(year - 1, 1, 1), endDate: dateString(year - 1, 12, 31)};
}
function amountLabel(currency: string, amount: number) {
  return currency + " " + new Intl.NumberFormat("en-US", {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(amount);
}
function formatNairobiDate(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-CA", {timeZone: TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit"}).formatToParts(parsed);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return formatReportDate(values.year + "-" + values.month + "-" + values.day);
}
function rangeLabel(range: ReportRange) {
  return formatReportDate(range.startDate) + " to " + formatReportDate(range.endDate);
}
function formatMonthKey(value: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(value);
  return match ? MONTH_LABELS[Number(match[2]) - 1] + " " + match[1] : value;
}
function MonthlyChart({rows, currency}: {rows: Array<{month: string; receivedAmount: number}>; currency: string}) {
  return <div className="report-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={rows} margin={{top: 8, right: 12, left: 8, bottom: 8}}><CartesianGrid stroke="var(--border)" vertical={false} /><XAxis dataKey="month" tickFormatter={formatMonthKey} tick={{fontSize: 11, fill: "var(--muted-foreground)"}} tickLine={false} axisLine={{stroke: "var(--border)"}} /><YAxis tick={{fontSize: 11, fill: "var(--muted-foreground)"}} tickLine={false} axisLine={false} width={72} tickFormatter={(value: number) => value.toLocaleString("en-US")} label={{value: currency, angle: -90, position: "insideLeft", fill: "var(--muted-foreground)", fontSize: 11}} /><Tooltip labelFormatter={(label) => formatMonthKey(String(label))} formatter={(value: number) => [amountLabel(currency, value), "Received"]} /><Bar dataKey="receivedAmount" name="Received" fill="var(--primary)" /></BarChart></ResponsiveContainer></div>;
}
// One bar per month for each of the given currencies, read from the server's per-currency monthly rows.
function monthRowsFor(byMonth: Array<{month: string; currency: string; receivedAmount: number}>, currencies: string[]) {
  const months = Array.from(new Set(byMonth.map((row) => row.month))).sort();
  return months.map((month) => {
    const point: Record<string, string | number> = {month};
    for (const currency of currencies) {
      point[currency] = byMonth.find((row) => row.month === month && row.currency === currency)?.receivedAmount ?? 0;
    }
    return point;
  });
}
// Two currencies on one chart, each on its own axis, so amounts are never added together.
function DualCurrencyChart({rows, left, right}: {rows: Array<Record<string, string | number>>; left: string; right: string}) {
  const tick = {fontSize: 11, fill: "var(--muted-foreground)"};
  return <div className="report-chart"><ResponsiveContainer width="100%" height="100%"><BarChart data={rows} margin={{top: 8, right: 12, left: 8, bottom: 8}}><CartesianGrid stroke="var(--border)" vertical={false} /><XAxis dataKey="month" tickFormatter={formatMonthKey} tick={tick} tickLine={false} axisLine={{stroke: "var(--border)"}} /><YAxis yAxisId={left} orientation="left" tick={tick} tickLine={false} axisLine={false} width={72} tickFormatter={(value: number) => value.toLocaleString("en-US")} label={{value: left, angle: -90, position: "insideLeft", fill: "var(--muted-foreground)", fontSize: 11}} /><YAxis yAxisId={right} orientation="right" tick={tick} tickLine={false} axisLine={false} width={72} tickFormatter={(value: number) => value.toLocaleString("en-US")} label={{value: right, angle: 90, position: "insideRight", fill: "var(--muted-foreground)", fontSize: 11}} /><Tooltip labelFormatter={(label) => formatMonthKey(String(label))} formatter={(value: number, name) => [amountLabel(String(name), value), String(name)]} /><Legend /><Bar yAxisId={left} dataKey={left} name={left} fill="var(--primary)" /><Bar yAxisId={right} dataKey={right} name={right} fill="var(--sky)" /></BarChart></ResponsiveContainer></div>;
}
function FactList({items}: {items: Array<{label: string; value: string}>}) {
  return <dl className="report-facts">{items.map((item) => <div key={item.label} className="report-fact"><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl>;
}
function plural(count: number, noun: string) {
  return count.toLocaleString("en-US") + " " + noun + (count === 1 ? "" : "s");
}
function reportPageFromUrl(): ReportPage | null {
  const value = new URLSearchParams(window.location.search).get("report");
  return value === "received" || value === "status" || value === "records" ? value : null;
}
function friendlyError(error: unknown) {
  const cause = error as {code?: string; message?: string};
  if (cause?.code === "functions/permission-denied" || cause?.code === "permission-denied") return "You do not have permission to view reports. Ask a Wahome Foundation administrator to grant staff or superadmin access.";
  if (cause?.code === "functions/unauthenticated" || cause?.code === "unauthenticated") return "Your admin session has expired. Sign in again to view reports.";
  return cause?.message || "The donations report could not be loaded. Please try again.";
}

export default function AdminReportsPage() {
  const initialRange = useMemo(() => dateRangeForPreset("this-month"), []);
  const reportPage = reportPageFromUrl() ?? "received";
  const [preset, setPreset] = useState<Preset>("this-month");
  const [startDate, setStartDate] = useState(initialRange.startDate);
  const [endDate, setEndDate] = useState(initialRange.endDate);
  const [startText, setStartText] = useState(formatReportDate(initialRange.startDate));
  const [endText, setEndText] = useState(formatReportDate(initialRange.endDate));
  const [report, setReport] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [chartCurrency, setChartCurrency] = useState("both");
  const [pickerOpen, setPickerOpen] = useState<DateSide | null>(null);
  const [pickerMonth, setPickerMonth] = useState<Date>(() => localDateFromIso(initialRange.startDate) || new Date());
  const [recordSearch, setRecordSearch] = useState("");
  const [recordSort, setRecordSort] = useState<RecordSortKey>("date");
  const [recordSortAscending, setRecordSortAscending] = useState(false);
  const [tablePage, setTablePage] = useState(1);
  const [tablePageSize, setTablePageSize] = useState<AdminPageSize>(25);
  const [exportError, setExportError] = useState("");
  const [reportView, setReportView] = useState<"summary" | "charts">("charts");

  const loadReport = useCallback(async (range: ReportRange) => {
    if (!functions) {
      setReport(null);
      setError("Reports are unavailable right now. Please try again later.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    setReport(null);
    try {
      const callable = httpsCallable<{reportType: string; startDate: string; endDate: string}, ReportResponse>(functions, "getAdminReport");
      const result = await callable({reportType: "donations", startDate: range.startDate, endDate: range.endDate});
      setReport(result.data);
      setChartCurrency((current) => current === "both" || current in result.data.totalsByCurrency ? current : Object.keys(result.data.totalsByCurrency)[0] || "USD");
    } catch (cause) {
      setReport(null);
      setError(friendlyError(cause));
      console.error("Could not load admin donations report", (cause as {code?: string})?.code || "", cause);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReport({startDate, endDate});
  }, [reportPage, startDate, endDate, loadReport]);


  const setRange = (range: ReportRange, nextPreset: Preset) => {
    setPreset(nextPreset);
    setStartDate(range.startDate);
    setEndDate(range.endDate);
    setStartText(formatReportDate(range.startDate));
    setEndText(formatReportDate(range.endDate));
  };
  const selectPreset = (nextPreset: Preset) => {
    setPreset(nextPreset);
    if (nextPreset !== "custom") setRange(dateRangeForPreset(nextPreset), nextPreset);
  };

  const parsedStart = parseDisplayDate(startText);
  const parsedEnd = parseDisplayDate(endText);
  const startError = !startText.trim() ? "From date is required." : !parsedStart ? "Use format Dec,02-2026." : "";
  let endError = !endText.trim() ? "To date is required." : !parsedEnd ? "Use format Dec,02-2026." : "";
  if (!startError && !endError && parsedStart && parsedEnd) {
    if (parsedStart > parsedEnd) endError = "To must be on or after From.";
    else if (!dateWithinFiveYears(parsedStart, parsedEnd)) endError = "Date range cannot exceed 5 years.";
  }
  const updateDateText = (side: DateSide, value: string) => {
    setPreset("custom");
    if (side === "from") setStartText(value);
    else setEndText(value);
    const nextStart = parseDisplayDate(side === "from" ? value : startText);
    const nextEnd = parseDisplayDate(side === "to" ? value : endText);
    if (nextStart && nextEnd && nextStart <= nextEnd && dateWithinFiveYears(nextStart, nextEnd)) {
      setStartDate(nextStart);
      setEndDate(nextEnd);
    }
  };
  const selectCalendarDate = (side: DateSide, value: Date | undefined) => {
    if (!value) return;
    const iso = isoFromLocalDate(value);
    setPreset("custom");
    if (side === "from") setStartText(formatReportDate(iso));
    else setEndText(formatReportDate(iso));
    setPickerOpen(null);
    const nextStart = side === "from" ? iso : parsedStart;
    const nextEnd = side === "to" ? iso : parsedEnd;
    if (nextStart && nextEnd && nextStart <= nextEnd && dateWithinFiveYears(nextStart, nextEnd)) {
      setStartDate(nextStart);
      setEndDate(nextEnd);
      setStartText(formatReportDate(nextStart));
      setEndText(formatReportDate(nextEnd));
    }
  };

  const totals = report?.totalsByCurrency || {};
  const currencies = Object.keys(totals).sort();
  // The drop-down always offers All, USD and KES, plus any other currency the report contains.
  const currencyOptions = Array.from(new Set(["USD", "KES", ...currencies])).sort((a, b) => Number(b === "USD") - Number(a === "USD") || a.localeCompare(b));
  const allSelected = chartCurrency === "both";
  const selectedCurrency = currencyOptions.includes(chartCurrency) ? chartCurrency : "USD";
  const currencyChoice = allSelected ? "both" : selectedCurrency;
  const totalLine = (currency: string) => (totals[currency]?.receivedCount ? amountLabel(currency, totals[currency].receivedAmount) + " from " + plural(totals[currency].receivedCount, "donation") : "No donations in this period.");
  const otherCurrencies = currencies.filter((currency) => currency !== "USD" && currency !== "KES");
  // Summary figures always use one currency; "both" only changes the charts.
  const monthlyRows = (report?.byMonth || []).filter((row) => row.currency === selectedCurrency);
  const monthsWithDonations = monthlyRows.filter((row) => row.receivedCount > 0);
  const largestMonth = monthsWithDonations.reduce<(typeof monthlyRows)[number] | null>((best, row) => (!best || row.receivedAmount > best.receivedAmount ? row : best), null);
  const busiestMonth = monthsWithDonations.reduce<(typeof monthlyRows)[number] | null>((best, row) => (!best || row.receivedCount > best.receivedCount ? row : best), null);
  const latestRow = monthlyRows[monthlyRows.length - 1];
  const priorRow = monthlyRows[monthlyRows.length - 2];
  const latestChange = latestRow && priorRow && priorRow.receivedAmount > 0 ? ((latestRow.receivedAmount - priorRow.receivedAmount) / priorRow.receivedAmount) * 100 : null;
  const emptyMonths = monthlyRows.filter((row) => row.receivedCount === 0).length;
  const totalReceivedCount = Object.values(totals).reduce((sum, item) => sum + item.receivedCount, 0);
  const statusCount = (report?.byStatus || []).reduce((sum, item) => sum + item.count, 0);
  const activeRange = report?.range || {startDate, endDate};
  const pageName = reportPage === "received" ? "Donations received" : reportPage === "status" ? "Donations by status" : "Donation records";
  const dateField = reportPage === "received" ? "Payment confirmation date (verified donations), Nairobi time" : reportPage === "status" ? "Payment or attempt date, Nairobi time" : "Payment confirmation date (verified) or attempt date (pending and failed), Nairobi time";

  const visibleRecords = useMemo(() => {
    const needle = recordSearch.trim().toLocaleLowerCase();
    const rows = (report?.recent || []).filter((row) => !needle || [row.donorName, row.donorEmail, row.currency, row.status, row.receipt, row.reference].some((value) => value.toLocaleLowerCase().includes(needle)));
    return [...rows].sort((left, right) => {
      const a = left[recordSort];
      const b = right[recordSort];
      const result = recordSort === "amount" ? left.amount - right.amount : String(a).localeCompare(String(b), undefined, {numeric: true});
      return recordSortAscending ? result : -result;
    });
  }, [report?.recent, recordSearch, recordSort, recordSortAscending]);

  useEffect(() => {
    setTablePage(1);
  }, [reportPage, startDate, endDate, recordSearch, selectedCurrency]);

  const pageMonthlyRows = paginateRows(monthlyRows, tablePage, tablePageSize);
  const pageStatusRows = paginateRows(report?.byStatus || [], tablePage, tablePageSize);
  const pageRecentRows = paginateRows(visibleRecords, tablePage, tablePageSize);

  const toggleSort = (key: RecordSortKey) => {
    if (recordSort === key) setRecordSortAscending((value) => !value);
    else {
      setRecordSort(key);
      setRecordSortAscending(key !== "date");
    }
  };

  const exportReport = async () => {
    if (!report) return;
    setExportError("");
    const today = datePartsInNairobi();
    const fileDate = dateString(today.year, today.month, today.day);
    let columns: ExcelColumn[];
    let rows: Array<Record<string, unknown>>;
    if (reportPage === "received") {
      columns = [{header: "Month", key: "month", width: 16}, {header: "Donation count", key: "count", width: 18, kind: "integer"}, {header: "Amount received", key: "amount", width: 20, kind: "number"}, {header: "Currency", key: "currency", width: 12}];
      rows = report.byMonth.map((item) => ({month: item.month, count: item.receivedCount, amount: item.receivedAmount, currency: item.currency}));
    } else if (reportPage === "status") {
      columns = [{header: "Status", key: "status", width: 18}, {header: "Count", key: "count", width: 14, kind: "integer"}, {header: "Amount", key: "amount", width: 18, kind: "number"}, {header: "Currency", key: "currency", width: 12}];
      rows = report.byStatus.map((item) => ({status: item.status, count: item.count, amount: item.amount, currency: item.currency}));
    } else {
      columns = [{header: "Donor", key: "donor", width: 28}, {header: "Email", key: "email", width: 32}, {header: "Amount", key: "amount", width: 16, kind: "number"}, {header: "Currency", key: "currency", width: 12}, {header: "Status", key: "status", width: 16}, {header: "Date (Nairobi)", key: "date", width: 20, kind: "date"}, {header: "Receipt", key: "receipt", width: 28}];
      rows = visibleRecords.map((item) => ({donor: item.donorName, email: item.donorEmail, amount: item.amount, currency: item.currency, status: item.status, date: item.date, receipt: item.receipt || item.reference}));
    }
    try {
      await downloadExcel({
        filename: "wahome-" + (reportPage === "received" ? "donations-received" : reportPage === "status" ? "donations-by-status" : "donation-records") + "-" + fileDate + ".xlsx",
        sheetName: pageName,
        title: pageName,
        metadata: [
          {label: "Report name", value: pageName},
          {label: "Date range", value: rangeLabel(report.range) + " (" + report.range.timezone + ")"},
          {label: "From", value: new Date(report.range.startDate + "T12:00:00.000Z")},
          {label: "To", value: new Date(report.range.endDate + "T12:00:00.000Z")},
          {label: "Date field", value: dateField},
          {label: "Generated at", value: new Date(report.generatedAt), format: "dateTime"},
        ],
        columns,
        rows,
      });
    } catch (cause) {
      setExportError(cause instanceof Error ? cause.message : "Could not create the Excel workbook.");
    }
  };

  const warningNote = report && report.warnings.length > 0 ? <WarningNote count={report.warnings.length} /> : null;
  const sortHeaders: Array<[RecordSortKey, string]> = [["donorName", "Donor"], ["donorEmail", "Email"], ["amount", "Amount"], ["status", "Status"], ["date", "Date"], ["receipt", "Receipt"]];

  return (
    <section className="admin-report-view" aria-label="Donation reports">
      <>
          <div className="report-filter-panel">
            <div className="report-heading"><h2>{pageName}</h2></div>
            <div className="report-filter-grid">
              <label className="report-filter-field"><span className="admin-field-label">Date range</span><select value={preset} onChange={(event) => selectPreset(event.target.value as Preset)}><option value="this-month">This month</option><option value="last-month">Last month</option><option value="this-year">This year</option><option value="last-year">Last year</option><option value="custom">Custom range</option></select></label>
              {(["from", "to"] as const).map((side) => {
                const fromSide = side === "from";
                const value = fromSide ? startText : endText;
                const errorText = fromSide ? startError : endError;
                const iso = fromSide ? parsedStart : parsedEnd;
                const inputId = "report-" + side + "-date";
                const errorId = inputId + "-error";
                return <div key={side} className="report-filter-field relative">
                  <label className="admin-field-label" htmlFor={inputId}>{fromSide ? "From" : "To"}</label>
                  <div className="report-date-input"><input id={inputId} type="text" autoComplete="off" value={value} aria-invalid={Boolean(errorText)} aria-describedby={errorText ? errorId : undefined} className="report-date-text" onChange={(event) => updateDateText(side, event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") setPickerOpen(null); }} /><button type="button" aria-label={"Choose " + (fromSide ? "From" : "To") + " date"} aria-haspopup="dialog" aria-expanded={pickerOpen === side} aria-controls={inputId + "-calendar"} onMouseDown={(event) => event.preventDefault()} onClick={() => { setPickerMonth(localDateFromIso(iso || (fromSide ? startDate : endDate)) || new Date()); setPickerOpen(pickerOpen === side ? null : side); }} className="report-calendar-button"><CalendarDays aria-hidden="true" className="h-4 w-4" /></button></div>
                  {errorText && <p id={errorId} className="report-field-error" role="alert">{errorText}</p>}
                  {pickerOpen === side && <div id={inputId + "-calendar"} role="dialog" aria-label={"Choose " + (fromSide ? "From" : "To") + " date"} className="report-calendar-popup absolute left-0 top-full z-30 mt-2 bg-white text-slate-900" onKeyDown={(event) => { if (event.key === "Escape") setPickerOpen(null); }}><Calendar mode="single" selected={localDateFromIso(iso || (fromSide ? startDate : endDate))} month={pickerMonth} onMonthChange={setPickerMonth} onSelect={(date) => selectCalendarDate(side, date)} initialFocus aria-label={(fromSide ? "From" : "To") + " date calendar"} /></div>}
                </div>;
              })}
              <div className="report-filter-actions"><button type="button" onClick={() => void exportReport()} disabled={!report || loading} className="admin-secondary-button">Export Excel</button></div>
            </div>
          </div>
          {exportError && <p role="alert" className="report-error-note">{exportError}</p>}
          {loading && <div role="status" className="report-plain-message">Loading {pageName.toLocaleLowerCase()}…</div>}
          {!loading && error && <div role="alert" className="report-error-note"><strong>Report unavailable</strong><p>{error}</p></div>}
          {!loading && !error && report && (
            <>
              {reportPage === "received" && <div className="report-page-content">
                <SegmentedControl label="Report view" options={[{value: "charts", label: "Charts"}, {value: "summary", label: "Summary"}]} value={reportView} onChange={setReportView} />
                {reportView === "summary" && <div className="report-answer">
                  {totalReceivedCount ? <div className="report-table-wrap"><table className="report-table report-summary-table"><thead><tr><th>Currency</th><th className="numeric">Donations</th><th className="numeric">Received</th><th className="numeric">Average</th></tr></thead><tbody>{currencies.filter((currency) => totals[currency].receivedCount > 0).map((currency) => <tr key={currency}><td>{currency}</td><td className="numeric">{totals[currency].receivedCount.toLocaleString("en-US")}</td><td className="numeric">{amountLabel(currency, totals[currency].receivedAmount)}</td><td className="numeric">{amountLabel(currency, totals[currency].averageDonation)}</td></tr>)}</tbody></table></div> : <div className="report-plain-message">No donations received in this period.</div>}
                  <p className="report-date-basis">{rangeLabel(activeRange)} · By payment confirmation date, Nairobi time</p>
                  {warningNote}
                </div>}
                {totalReceivedCount > 0 && reportView === "summary" && <>
                  <div className="report-section">
                    <FactList items={[
                      {label: "Largest month", value: largestMonth ? formatMonthKey(largestMonth.month) + " · " + amountLabel(selectedCurrency, largestMonth.receivedAmount) : "No donations"},
                      {label: "Busiest month", value: busiestMonth ? formatMonthKey(busiestMonth.month) + " · " + plural(busiestMonth.receivedCount, "donation") : "No donations"},
                      {label: "Latest month vs month before", value: latestChange === null ? "Not enough data" : (latestChange >= 0 ? "+" : "−") + Math.abs(Math.round(latestChange)) + "%"},
                      {label: "Months with no donations", value: emptyMonths.toLocaleString("en-US")},
                    ]} />
                  </div>
                </>}
                {totalReceivedCount > 0 && reportView === "charts" && <div className="report-section">
                    <div className="report-section-heading"><div><h3>Total</h3></div>{currencies.length > 0 && <label className="report-currency-select">Currency<select value={currencyChoice} onChange={(event) => setChartCurrency(event.target.value)}><option value="both">All</option>{currencyOptions.map((currency) => <option key={currency} value={currency}>{currency}</option>)}</select></label>}</div>
                    {allSelected ? <>
                      <div className="report-chart-block"><p className="report-chart-total">{totalLine("USD")}</p><p className="report-chart-total">{totalLine("KES")}</p><DualCurrencyChart rows={monthRowsFor(report.byMonth, ["USD", "KES"])} left="USD" right="KES" /></div>
                      {otherCurrencies.map((currency) => <div key={currency} className="report-chart-block"><p className="report-chart-total">{totalLine(currency)}</p><MonthlyChart rows={report.byMonth.filter((row) => row.currency === currency)} currency={currency} /></div>)}
                    </> : <div className="report-chart-block"><p className="report-chart-total">{totalLine(selectedCurrency)}</p><MonthlyChart rows={report.byMonth.filter((row) => row.currency === selectedCurrency)} currency={selectedCurrency} /></div>}
                </div>}
                {totalReceivedCount > 0 && reportView === "summary" && <div className="report-section">
                    <div className="report-table-wrap"><table className="report-table"><thead><tr><th>Month</th><th className="numeric">Donation count</th><th className="numeric">Amount received</th></tr></thead><tbody>{pageMonthlyRows.map((item) => <tr key={item.month + "-" + item.currency}><td>{formatMonthKey(item.month)}</td><td className="numeric">{item.receivedCount.toLocaleString("en-US")}</td><td className="numeric">{amountLabel(item.currency, item.receivedAmount)}</td></tr>)}</tbody></table></div><Pagination total={monthlyRows.length} page={tablePage} pageSize={tablePageSize} onPageChange={setTablePage} onPageSizeChange={setTablePageSize} />
                  </div>}
              </div>}
              {reportPage === "status" && <div className="report-page-content">
                <div className="report-answer"><p className="report-count">{plural(statusCount, "payment record")}</p><p className="report-date-basis">{rangeLabel(activeRange)} · By payment or attempt date, Nairobi time</p>{warningNote}</div>
                {statusCount === 0 ? <div className="report-plain-message">No payment status records in this period.</div> : <><div className="report-table-wrap"><table className="report-table"><thead><tr><th>Status</th><th className="numeric">Count</th><th className="numeric">Amount</th><th>Currency</th></tr></thead><tbody>{pageStatusRows.map((item) => <tr key={item.currency + "-" + item.status}><td className={"report-status report-status-" + item.status.toLowerCase()}>{item.status}</td><td className="numeric">{item.count.toLocaleString("en-US")}</td><td className="numeric">{amountLabel(item.currency, item.amount)}</td><td>{item.currency}</td></tr>)}</tbody></table></div><Pagination total={report.byStatus.length} page={tablePage} pageSize={tablePageSize} onPageChange={setTablePage} onPageSizeChange={setTablePageSize} /></>}
              </div>}
              {reportPage === "records" && <div className="report-page-content">
                <div className="report-answer"><p className="report-count">{plural(report.recent.length, "donation record")}</p><p className="report-date-basis">{rangeLabel(activeRange)} · By payment or attempt date, Nairobi time</p>{warningNote}</div>
                {report.recent.length === 0 ? <div className="report-plain-message">No donation records in this period.</div> : <>
                  <div className="admin-toolbar"><SearchInput onSubmit={() => setTablePage(1)} label="Search donation records" placeholder="Search donor, email, status, receipt…" value={recordSearch} onChange={setRecordSearch} /></div>
                  {visibleRecords.length === 0 ? <div className="report-plain-message">No records match this search.</div> : <><div className="report-table-wrap"><table className="report-table report-recent-table"><thead><tr>{sortHeaders.map(([key, label]) => <th key={key} className={key === "amount" ? "numeric" : undefined}><button type="button" onClick={() => toggleSort(key)} aria-label={"Sort by " + label}>{label}{recordSort === key ? (recordSortAscending ? " ↑" : " ↓") : ""}</button></th>)}</tr></thead><tbody>{pageRecentRows.map((item) => <tr key={item.id}><td>{item.donorName}</td><td>{item.donorEmail || "—"}</td><td className="numeric">{amountLabel(item.currency, item.amount)}</td><td className={"report-status report-status-" + item.status.toLowerCase()}>{item.status}</td><td className="whitespace-nowrap">{formatNairobiDate(item.date)}</td><td>{item.receipt || item.reference || "—"}</td></tr>)}</tbody></table></div><Pagination total={visibleRecords.length} page={tablePage} pageSize={tablePageSize} onPageChange={setTablePage} onPageSizeChange={setTablePageSize} /></>}
                </>}
              </div>}
            </>
          )}
      </>
    </section>
  );
}

function WarningNote({count}: {count: number}) {
  return <p className="report-warning-inline">{plural(count, "donation")} {count === 1 ? "is" : "are"} left out of these totals because {count === 1 ? "its" : "their"} payment date is missing.</p>;
}
