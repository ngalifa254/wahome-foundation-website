import {useEffect} from "react";
import "./Pagination.css";

export type AdminPageSize = 10 | 25 | 50;

export function paginateRows<T>(rows: readonly T[], page: number, pageSize: AdminPageSize): T[] {
  const start = Math.max(0, page - 1) * pageSize;
  return rows.slice(start, start + pageSize);
}

export function Pagination({
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
}: {
  total: number;
  page: number;
  pageSize: AdminPageSize;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: AdminPageSize) => void;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), pageCount);
  const first = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const last = Math.min(safePage * pageSize, total);

  useEffect(() => {
    if (page !== safePage) onPageChange(safePage);
  }, [page, safePage, onPageChange]);

  return <nav className="admin-pagination" aria-label="Table pagination">
    <span className="admin-pagination-range" aria-live="polite">Showing {first.toLocaleString("en-US")}-{last.toLocaleString("en-US")} of {total.toLocaleString("en-US")}</span>
    <div className="admin-pagination-controls">
      <label className="admin-pagination-label">Rows per page
        <select aria-label="Rows per page" value={pageSize} onChange={(event) => { onPageSizeChange(Number(event.target.value) as AdminPageSize); onPageChange(1); }}>
          <option value={10}>10</option><option value={25}>25</option><option value={50}>50</option>
        </select>
      </label>
      <button type="button" className="admin-pagination-button" onClick={() => onPageChange(safePage - 1)} disabled={safePage <= 1} aria-label="Previous page">Previous</button>
      <button type="button" className="admin-pagination-button" onClick={() => onPageChange(safePage + 1)} disabled={safePage >= pageCount} aria-label="Next page">Next</button>
    </div>
  </nav>;
}
