export function SortHeader({ label, field, ordering, onSort }: { label: string; field: string; ordering: string; onSort: (field: string) => void }) {
  const active = ordering === field ? 'ascending' : ordering === `-${field}` ? 'descending' : 'none'
  return (
    <th aria-sort={active}>
      <button type="button" className="inline-flex cursor-pointer items-center gap-1 hover:text-ink" onClick={() => onSort(field)}>
        {label}
        <span aria-hidden="true" className="text-slate-400">
          {active === 'ascending' ? '▲' : active === 'descending' ? '▼' : '↕'}
        </span>
      </button>
    </th>
  )
}
