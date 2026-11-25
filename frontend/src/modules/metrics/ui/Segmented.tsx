import { useId } from 'react'

export function Segmented<T extends string>({
  legend,
  options,
  value,
  onChange,
}: {
  legend: string
  options: { value: T; label: string }[]
  value: T
  onChange: (value: T) => void
}) {
  const name = useId()
  return (
    <fieldset>
      <legend className="field-label">{legend}</legend>
      <div className="inline-flex rounded-md border border-slate-300 bg-white p-0.5 shadow-xs">
        {options.map((o) => (
          <label key={o.value} className="relative">
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
              className="peer absolute inset-0 cursor-pointer opacity-0"
            />
            <span className="flex min-h-7 items-center rounded px-3 text-sm font-medium text-slate-600 peer-checked:bg-sky-700 peer-checked:text-white peer-hover:text-slate-900 peer-checked:peer-hover:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-sky-600">
              {o.label}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
