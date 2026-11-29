export type AdminPage = {
  page: number;
  pageSize: number;
  skip: number;
};

function positiveInteger(value: string | null, fallback: number): number {
  const parsed = Math.trunc(Number(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function parseAdminPage(
  searchParams: URLSearchParams,
  options: {
    pageParam?: string;
    pageSizeParam?: string;
    defaultPageSize?: number;
    maxPageSize?: number;
  } = {},
): AdminPage {
  const pageParam = options.pageParam ?? "page";
  const pageSizeParam = options.pageSizeParam ?? "pageSize";
  const defaultPageSize = options.defaultPageSize ?? 25;
  const maxPageSize = options.maxPageSize ?? 100;
  const page = positiveInteger(searchParams.get(pageParam), 1);
  const pageSize = Math.min(maxPageSize, positiveInteger(searchParams.get(pageSizeParam), defaultPageSize));
  return { page, pageSize, skip: (page - 1) * pageSize };
}

export function adminPageMeta(total: number, requested: AdminPage) {
  const totalPages = Math.max(1, Math.ceil(total / requested.pageSize));
  const page = Math.min(requested.page, totalPages);
  return {
    page,
    pageSize: requested.pageSize,
    total,
    totalPages,
    rangeStart: total > 0 ? (page - 1) * requested.pageSize + 1 : 0,
    rangeEnd: total > 0 ? Math.min(page * requested.pageSize, total) : 0,
  };
}
