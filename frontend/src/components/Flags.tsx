// Inline SVG flags: Windows does not render regional-indicator emoji as flags.

interface FlagProps {
  className?: string
}

export function ArgentinaFlag({ className = 'h-3.5 w-5' }: FlagProps) {
  return (
    <svg viewBox="0 0 30 20" className={className} aria-hidden="true" focusable="false">
      <rect width="30" height="20" fill="#74acdf" />
      <rect y="6.667" width="30" height="6.667" fill="#ffffff" />
      <circle cx="15" cy="10" r="2.2" fill="#f6b40e" stroke="#85340a" strokeWidth="0.3" />
    </svg>
  )
}

export function UsaFlag({ className = 'h-3.5 w-5' }: FlagProps) {
  const stripes = Array.from({ length: 7 }, (_, i) => i * 2)
  return (
    <svg viewBox="0 0 30 20" className={className} aria-hidden="true" focusable="false">
      <rect width="30" height="20" fill="#ffffff" />
      {stripes.map((i) => (
        <rect key={i} y={(i * 20) / 13} width="30" height={20 / 13} fill="#b22234" />
      ))}
      <rect width="12" height={(20 / 13) * 7} fill="#3c3b6e" />
      {[2, 5, 8].map((y) =>
        [2, 6, 10].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="0.7" fill="#ffffff" />),
      )}
    </svg>
  )
}
