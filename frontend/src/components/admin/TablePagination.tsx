import React, { useEffect, useState } from 'react';

type TablePaginationHook<T> = {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  paginatedItems: T[];
  setPage: (page: number) => void;
  setPageSize: (pageSize: number) => void;
};

export function useTablePagination<T>(
  items: T[],
  defaultPageSize = 10,
  resetKey?: string | number | boolean
): TablePaginationHook<T> {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(defaultPageSize);

  useEffect(() => {
    setPage(1);
  }, [resetKey]);

  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIndex = (safePage - 1) * pageSize;

  return {
    page: safePage,
    pageSize,
    totalItems,
    totalPages,
    paginatedItems: items.slice(startIndex, startIndex + pageSize),
    setPage,
    setPageSize: (nextPageSize) => {
      setPageSizeState(nextPageSize);
      setPage(1);
    }
  };
}

interface TablePaginationProps {
  totalItems: number;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
  extraActions?: React.ReactNode;
}

type PageToken = number | `ellipsis-${number}`;

function getPageTokens(currentPage: number, totalPages: number): PageToken[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);

  const pages = new Set([1, totalPages, currentPage - 1, currentPage, currentPage + 1]);
  const sortedPages = [...pages].filter((page) => page >= 1 && page <= totalPages).sort((a, b) => a - b);
  const tokens: PageToken[] = [];

  sortedPages.forEach((page, index) => {
    if (index > 0) {
      const previousPage = sortedPages[index - 1];
      const gap = page - previousPage;
      if (gap === 2) tokens.push(previousPage + 1);
      else if (gap > 2) tokens.push(`ellipsis-${page}`);
    }
    tokens.push(page);
  });

  return tokens;
}

export const TablePagination: React.FC<TablePaginationProps> = ({
  totalItems,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50],
  itemLabel = 'bản ghi',
  extraActions
}) => {
  if (totalItems === 0) return null;

  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(currentPage, 1), totalPages);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(safePage * pageSize, totalItems);
  const pageTokens = getPageTokens(safePage, totalPages);

  return (
    <nav className="ad-pagination" aria-label="Phân trang bảng">
      <span className="ad-pagination-info">
        Hiển thị {start.toLocaleString('vi-VN')}–{end.toLocaleString('vi-VN')} trên tổng{' '}
        {totalItems.toLocaleString('vi-VN')} {itemLabel}
      </span>
      <div className="ad-pagination-controls">
        {onPageSizeChange && (
          <label className="ad-page-size">
            <span>Hiển thị</span>
            <select value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))}>
              {pageSizeOptions.map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
        )}
        {extraActions}
        <button
          type="button"
          className="ad-page-btn"
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          aria-label="Trang trước"
        >
          Trước
        </button>
        {pageTokens.map((token) => typeof token === 'number' ? (
          <button
            key={token}
            type="button"
            className={`ad-page-btn ${token === safePage ? 'active' : ''}`}
            onClick={() => onPageChange(token)}
            aria-current={token === safePage ? 'page' : undefined}
            aria-label={`Trang ${token}`}
          >
            {token}
          </button>
        ) : (
          <span key={token} className="ad-page-ellipsis" aria-hidden="true">…</span>
        ))}
        <button
          type="button"
          className="ad-page-btn"
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= totalPages}
          aria-label="Trang tiếp theo"
        >
          Sau
        </button>
      </div>
    </nav>
  );
};
