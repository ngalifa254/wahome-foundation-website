import {Search, X} from "lucide-react";

/**
 * The one search field used across the admin dashboard and Reports.
 *
 * Student Center's shape exactly: a single bordered input, with the magnifier
 * sitting on top of it rather than beside it. The icon and the clear button are
 * absolutely positioned and the input is padded out of their way, so there is
 * one field and one border - not a bordered row containing a bordered input,
 * which is what this used to render.
 *
 * Results filter as you type. Enter calls onSubmit (use it to reset the table
 * to page 1).
 */
export function SearchInput({
  label,
  placeholder,
  value,
  onChange,
  onSubmit,
  visibleLabel = "Search",
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
  visibleLabel?: string;
}) {
  return (
    <div className="admin-field admin-search-wrap">
      <span className="admin-field-label">{visibleLabel}</span>
      <form
        role="search"
        className="admin-search-box"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit?.(value);
        }}
      >
        <Search className="admin-search-icon" size={16} aria-hidden="true" />
        <input
          type="search"
          className="admin-search-input"
          aria-label={label}
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
        {value && (
          <button
            type="button"
            className="admin-search-clear"
            aria-label={`Clear ${label.toLowerCase()}`}
            onClick={() => {
              onChange("");
              onSubmit?.("");
            }}
          >
            <X size={14} aria-hidden="true" />
          </button>
        )}
      </form>
    </div>
  );
}
