import { Plus, X } from "lucide-react";
import { RACE_GROUP_CONFIG, tierPriceShort } from "../../lib/racePricing";
import type { Category } from "../RegistrationForm";

export type GroupGender = "male" | "female" | "";
export type GroupTier = "Regular" | "VIP" | "VVIP";

/** One participant row as the form holds it, all fields as typed text. */
export interface GroupParticipantRow {
  fullName: string;
  age: string;
  gender: GroupGender;
  category: Category;
  tier: GroupTier;
  email: string;
  phone: string;
}

/** A fault the server reported, keyed to a row and a field. */
export interface GroupFieldError {
  index: number | null;
  field: string;
  message: string;
}

/** Builds an empty participant row. */
export function emptyParticipantRow(category: Category, tier: GroupTier): GroupParticipantRow {
  return { fullName: "", age: "", gender: "", category, tier, email: "", phone: "" };
}

const CATEGORY_OPTIONS: Category[] = [
  "Children's Fun Run",
  "5KM Run/Walk",
  "10KM Run",
  "21KM Half Marathon",
];

const TIER_OPTIONS: GroupTier[] = ["Regular", "VIP", "VVIP"];

/*
 * A row's fields line up in a grid on a wide screen and stack into a card on
 * a phone. Deliberately not a <table>: a table of five columns cannot be made
 * to reflow, and at 375px it would have to scroll sideways, which is the one
 * thing a participant list must not do.
 */
const FIELD_CLASS =
  "w-full rounded-xl border-2 border-slate-300 bg-white/80 px-3 py-2 text-base text-slate-900 outline-none transition-colors placeholder:text-slate-400 focus:border-slate-900 focus:bg-white md:text-sm";
const FIELD_ERROR_CLASS = "border-red-500 bg-red-50/60 focus:border-red-600";
const LABEL_CLASS =
  "mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600";

export default function GroupParticipantRows({
  rows,
  errors,
  disabled,
  onChange,
  onAdd,
  onRemove,
  onApplyToAll,
}: {
  rows: GroupParticipantRow[];
  errors: GroupFieldError[];
  disabled: boolean;
  onChange: (index: number, patch: Partial<GroupParticipantRow>) => void;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onApplyToAll: (field: "category" | "tier") => void;
}) {
  const { minParticipants, maxParticipants } = RACE_GROUP_CONFIG;
  const canRemove = rows.length > minParticipants;
  const canAdd = rows.length < maxParticipants;

  const errorFor = (index: number, field: string): string =>
    errors.find((fault) => fault.index === index && fault.field === field)?.message ?? "";

  const fieldClass = (index: number, field: string): string =>
    `${FIELD_CLASS} ${errorFor(index, field) ? FIELD_ERROR_CLASS : ""}`;

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
          Participants ({rows.length})
        </span>
        {/*
          * max-sm:hidden is the site's own mobile breakpoint: these two go
          * away below 640px and nothing about them changes above it. They are
          * display:none rather than merely invisible, so they leave no gap in
          * the heading row; the gap-2 on that row only applies between items
          * it still has, and justify-between with one item leaves the heading
          * where it would sit anyway. Each row keeps its own category and
          * type selects, so nothing is unreachable on a phone, it just takes
          * the taps it always did.
          */}
        <div className="flex flex-wrap gap-2 max-sm:hidden">
          {/*
            * Copies row one's choice down the list. A group from one school
            * usually runs the same distance on the same ticket, and setting
            * forty selects by hand is the slowest part of this form.
            */}
          <button
            type="button"
            disabled={disabled}
            onClick={() => onApplyToAll("category")}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            Apply category to all
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => onApplyToAll("tier")}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            Apply type to all
          </button>
        </div>
      </div>

      <ol className="space-y-2.5">
        {rows.map((row, index) => {
          const rowFaults = errors.filter((fault) => fault.index === index);
          return (
            <li
              key={index}
              className="rounded-2xl border border-slate-200 bg-slate-50/60 p-3 md:bg-transparent md:p-0 md:pt-2 md:border-0 md:border-t md:rounded-none"
            >
              <div className="mb-2 flex items-center justify-between md:mb-1">
                <span className="text-xs font-bold text-slate-500">
                  Participant {index + 1}
                </span>
                {canRemove && (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => onRemove(index)}
                    aria-label={`Remove participant ${index + 1}`}
                    className="inline-grid h-7 w-7 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700 disabled:opacity-50"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-x-3 gap-y-2 md:grid-cols-12">
                <div className="md:col-span-4">
                  <label className={`${LABEL_CLASS} md:sr-only`} htmlFor={`group-name-${index}`}>
                    Full name <span className="text-emerald-600">*</span>
                  </label>
                  <input
                    id={`group-name-${index}`}
                    type="text"
                    required
                    maxLength={150}
                    disabled={disabled}
                    value={row.fullName}
                    onChange={(event) => onChange(index, { fullName: event.target.value })}
                    aria-invalid={Boolean(errorFor(index, "participantName"))}
                    className={fieldClass(index, "participantName")}
                    placeholder="Full name *"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className={`${LABEL_CLASS} md:sr-only`} htmlFor={`group-age-${index}`}>
                    Age <span className="text-emerald-600">*</span>
                  </label>
                  <input
                    id={`group-age-${index}`}
                    type="number"
                    required
                    min="0"
                    max="120"
                    disabled={disabled}
                    value={row.age}
                    onChange={(event) => onChange(index, { age: event.target.value })}
                    aria-invalid={Boolean(errorFor(index, "participantAge"))}
                    className={fieldClass(index, "participantAge")}
                    placeholder="Age *"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className={`${LABEL_CLASS} md:sr-only`} htmlFor={`group-gender-${index}`}>
                    Gender <span className="text-emerald-600">*</span>
                  </label>
                  <select
                    id={`group-gender-${index}`}
                    required
                    disabled={disabled}
                    value={row.gender}
                    onChange={(event) => onChange(index, { gender: event.target.value as GroupGender })}
                    aria-invalid={Boolean(errorFor(index, "gender"))}
                    className={`${fieldClass(index, "gender")} cursor-pointer`}
                  >
                    <option value="" disabled>Gender *</option>
                    <option value="female">Female</option>
                    <option value="male">Male</option>
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className={`${LABEL_CLASS} md:sr-only`} htmlFor={`group-category-${index}`}>
                    Category <span className="text-emerald-600">*</span>
                  </label>
                  <select
                    id={`group-category-${index}`}
                    disabled={disabled}
                    value={row.category}
                    onChange={(event) => onChange(index, { category: event.target.value as Category })}
                    aria-invalid={Boolean(errorFor(index, "raceCategory"))}
                    className={`${fieldClass(index, "raceCategory")} cursor-pointer`}
                  >
                    {CATEGORY_OPTIONS.map((category) => (
                      <option key={category} value={category}>{category}</option>
                    ))}
                  </select>
                </div>

                <div className="md:col-span-2">
                  <label className={`${LABEL_CLASS} md:sr-only`} htmlFor={`group-tier-${index}`}>
                    Type <span className="text-emerald-600">*</span>
                  </label>
                  <select
                    id={`group-tier-${index}`}
                    disabled={disabled}
                    value={row.tier}
                    onChange={(event) => onChange(index, { tier: event.target.value as GroupTier })}
                    aria-invalid={Boolean(errorFor(index, "registrationTier"))}
                    className={`${fieldClass(index, "registrationTier")} cursor-pointer`}
                  >
                    {TIER_OPTIONS.map((tier) => (
                      <option key={tier} value={tier}>{tier} · {tierPriceShort(tier)}</option>
                    ))}
                  </select>
                </div>

                {/* Optional per-person contact details. The group contact's own
                    details stand in for anyone who leaves these empty. */}
                <div className="md:col-span-6">
                  <label className={`${LABEL_CLASS} md:sr-only`} htmlFor={`group-email-${index}`}>
                    Email (optional)
                  </label>
                  <input
                    id={`group-email-${index}`}
                    type="email"
                    disabled={disabled}
                    value={row.email}
                    onChange={(event) => onChange(index, { email: event.target.value })}
                    aria-invalid={Boolean(errorFor(index, "contactEmail"))}
                    className={fieldClass(index, "contactEmail")}
                    placeholder="Email (optional)"
                  />
                </div>
                <div className="md:col-span-6">
                  <label className={`${LABEL_CLASS} md:sr-only`} htmlFor={`group-phone-${index}`}>
                    Phone (optional)
                  </label>
                  <input
                    id={`group-phone-${index}`}
                    type="tel"
                    disabled={disabled}
                    value={row.phone}
                    onChange={(event) => onChange(index, { phone: event.target.value })}
                    aria-invalid={Boolean(errorFor(index, "contactPhone"))}
                    className={fieldClass(index, "contactPhone")}
                    placeholder="Phone (optional) — +44 … from abroad"
                  />
                </div>
              </div>

              {rowFaults.length > 0 && (
                <ul role="alert" className="mt-1.5 space-y-0.5">
                  {rowFaults.map((fault) => (
                    <li key={`${fault.field}-${fault.message}`} className="text-xs font-medium text-red-700">
                      {fault.message}
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ol>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={disabled || !canAdd}
          onClick={onAdd}
          className="inline-flex items-center gap-1.5 rounded-xl border-2 border-dashed border-slate-300 px-3 py-2 text-sm font-semibold text-slate-700 transition-colors hover:border-slate-400 hover:bg-slate-50 disabled:opacity-50"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Add participant
        </button>
        <span className="text-xs text-slate-500">
          {canAdd ?
            `${minParticipants}–${maxParticipants} participants per group.` :
            `A group can have at most ${maxParticipants} participants.`}
        </span>
      </div>
    </div>
  );
}
