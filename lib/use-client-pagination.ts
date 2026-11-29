import { useEffect, useMemo, useState } from "react";

export function useClientPagination<T>(
  items: readonly T[],
  options?: { pageSize?: number; resetKey?: string },
) {
  const initialPageSize = options?.pageSize ?? 25;
  const resetKey = options?.resetKey ?? "";

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);

  useEffect(() => {
    const id = requestAnimationFrame(() => setPage(1));
    return () => cancelAnimationFrame(id);
  }, [resetKey]);

  const totalCount = items.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  useEffect(() => {
    const id = requestAnimationFrame(() => setPage((p) => Math.min(p, totalPages)));
    return () => cancelAnimationFrame(id);
  }, [totalCount, pageSize, totalPages]);

  const safePage = Math.min(page, totalPages);

  const slice = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize) as T[];
  }, [items, safePage, pageSize]);

  const rangeStart = totalCount === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeEnd = (safePage - 1) * pageSize + slice.length;

  return {
    page: safePage,
    setPage,
    pageSize,
    setPageSize,
    slice,
    totalPages,
    totalCount,
    rangeStart,
    rangeEnd,
  };
}
