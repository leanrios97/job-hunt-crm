import { useContentT } from '../../i18n'
import type { PieceFormat } from '../../model/types'

const TONES: Record<PieceFormat, string> = {
  reel: 'bg-violet-100 text-violet-800',
  photo: 'bg-s-offer/15 text-s-offer',
}

/** A small pill with the content format of a piece: the text is the format, never colour alone. */
export function FormatBadge({ format }: { format: PieceFormat }) {
  const t = useContentT()
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${TONES[format]}`}>{t(`formats.${format}`)}</span>
}
