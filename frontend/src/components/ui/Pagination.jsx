const Pagination = ({ page, pageSize, total, onPageChange, onPageSizeChange }) => {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const first = total ? (page - 1) * pageSize + 1 : 0;
  const last = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-col gap-3 border-t border-slate-200 px-4 py-3 text-sm dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
      <span className="text-slate-500">Showing {first}–{last} of {total}</span>
      <div className="flex items-center gap-2">
        <label className="text-slate-500">Rows
          <select value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))} className="ml-2 rounded-lg border border-slate-200 bg-white px-2 py-1 dark:border-slate-700 dark:bg-slate-900">
            {[10, 25, 50].map((size) => <option key={size} value={size}>{size}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => onPageChange(Math.max(1, page - 1))} disabled={page <= 1} className="rounded-lg border border-slate-200 px-3 py-1 disabled:opacity-40 dark:border-slate-700">Previous</button>
        <span className="min-w-16 text-center">{page} / {pageCount}</span>
        <button type="button" onClick={() => onPageChange(Math.min(pageCount, page + 1))} disabled={page >= pageCount} className="rounded-lg border border-slate-200 px-3 py-1 disabled:opacity-40 dark:border-slate-700">Next</button>
      </div>
    </div>
  );
};

export default Pagination;
