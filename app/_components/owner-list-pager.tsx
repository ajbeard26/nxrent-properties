"use client";

const PAGE_SIZES = [10, 25, 50, 100] as const;

type OwnerListPagerProps = {
  page: number;
  setPage: React.Dispatch<React.SetStateAction<number>>;
  pageSize: number;
  setPageSize: (n: number) => void;
  totalCount: number;
  totalPages: number;
  rangeStart: number;
  rangeEnd: number;
  /** Omit pager when list is this small and only one page (default 12). Ignored when `alwaysShow` is true. */
  minVisible?: number;
  /** When true, show controls whenever `totalCount > 0` (still hides when empty). */
  alwaysShow?: boolean;
  /** Hide per-page size selector (server-fixed page sizes). */
  hidePageSize?: boolean;
  /** Stack controls for narrow sidebars (e.g. dashboard renter rail). */
  compact?: boolean;
  idPrefix: string;
};

export function OwnerListPager({
  page,
  setPage,
  pageSize,
  setPageSize,
  totalCount,
  totalPages,
  rangeStart,
  rangeEnd,
  minVisible = 12,
  alwaysShow = false,
  hidePageSize = false,
  compact = false,
  idPrefix,
}: OwnerListPagerProps) {
  if (totalCount === 0) return null;
  if (!alwaysShow && totalCount < minVisible && totalPages <= 1) return null;

  const selectId = `${idPrefix}-pagesize`;

  return (
    <div className={`cc-invoice-history-pager${compact ? " cc-invoice-history-pager--compact" : ""}`}>
      <div className="cc-invoice-history-pager-left">
        {hidePageSize ? null : (
        <label className="cc-invoice-history-pager-size" htmlFor={selectId}>
          <span className="cc-invoice-history-pager-sizelab">Per page</span>
          <select
            id={selectId}
            className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-sm text-slate-700 outline-none focus:border-slate-400 cc-invoice-history-pageselect"
            value={pageSize}
            onChange={(e) => {
              setPageSize(Number(e.target.value));
              setPage(1);
            }}
            aria-label="Items per page"
          >
            {PAGE_SIZES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        )}
      </div>
      <nav className="cc-invoice-history-pager-nav" aria-label="Pagination">
        <button type="button" className="cc-invoice-history-pagebtn" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
          Prev
        </button>
        <span className="cc-invoice-history-pager-status" aria-live="polite">
          <span className="cc-invoice-history-pager-status-in">
            <>
              {rangeStart}–{rangeEnd} of {totalCount}
            </>
          </span>
        </span>
        <button
          type="button"
          className="cc-invoice-history-pagebtn"
          disabled={page >= totalPages}
          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
        >
          Next
        </button>
      </nav>
    </div>
  );
}
