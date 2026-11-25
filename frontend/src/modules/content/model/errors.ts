import { ApiError } from '../../../shared/api'

/** Exact backend messages (English) and their neutral Spanish text. */
const EXACT: Record<string, string> = {
  'A published variant requires a publication date.': 'Una publicación publicada requiere fecha de publicación.',
  'A scheduled variant requires a scheduled date.': 'Una publicación programada requiere fecha de programación.',
  'The topic must belong to the same project.': 'El tema debe pertenecer al mismo proyecto.',
  'The account must belong to the same project as the piece.': 'La cuenta debe pertenecer al mismo proyecto que la pieza.',
  'A converted idea cannot be converted.': 'Una idea convertida no se puede convertir.',
  'A discarded idea cannot be converted.': 'Una idea descartada no se puede convertir.',
  'This field is required.': 'Este campo es obligatorio.',
  'This field may not be blank.': 'Este campo no puede estar vacío.',
  'This field may not be null.': 'Este campo es obligatorio.',
  'Enter a valid URL.': 'Ingrese una URL válida.',
  'A valid integer is required.': 'Ingrese un número entero válido.',
  'Ensure this value is greater than or equal to 0.': 'El valor no puede ser negativo.',
  'content project with this name already exists.': 'Ya existe un proyecto con ese nombre.',
  'Metrics are only allowed for published content.': 'Solo se pueden cargar métricas en una publicación ya publicada.',
  'The piece must exist and belong to the project.': 'La pieza elegida no existe o no pertenece al proyecto.',
  'Must be a piece id or an object with the new piece.': 'La pieza indicada no es válida.',
}

const PATTERNS: [RegExp, (match: RegExpMatchArray) => string][] = [
  [/^The fields? .+ must make a unique set\.$/, () => 'Ya existe un registro con esos mismos datos.'],
  [/^Ensure this field has no more than (\d+) characters\.$/, (m) => `Máximo ${m[1]} caracteres.`],
  [/^Ensure this value is less than or equal to \d+\.$/, () => 'El valor es demasiado grande.'],
  [/^Date has wrong format\./, () => 'La fecha no tiene un formato válido.'],
  [/^Datetime has wrong format\./, () => 'La fecha y hora no tienen un formato válido.'],
  [/^Invalid pk ".*" - object does not exist\.$/, () => 'La opción elegida ya no existe.'],
  [/^Must be an integer id\.$/, () => 'Debe ser un identificador numérico.'],
]

/** Spanish text for a backend validation message; unknown messages are kept as they are. */
export function localizeMessage(message: string): string {
  if (EXACT[message]) return EXACT[message]
  for (const [pattern, build] of PATTERNS) {
    const match = message.match(pattern)
    if (match) return build(match)
  }
  return message
}

const GENERAL_KEYS = new Set(['detail', 'non_field_errors'])

const asText = (value: unknown): string[] => (Array.isArray(value) ? value.map(String) : [String(value)])

export interface LocalizedErrors {
  /** Per-field message, to render next to each control. */
  fields: Record<string, string>
  /** Errors that belong to no single field (unique sets, `detail`, network). */
  general: string[]
}

/** A failed save, split into field and general errors, all in Spanish. */
export function localizeErrors(error: unknown): LocalizedErrors {
  if (!error) return { fields: {}, general: [] }
  const body = error instanceof ApiError ? error.body : null
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { fields: {}, general: error instanceof Error && error.message ? [localizeMessage(error.message)] : [] }
  }
  const fields: Record<string, string> = {}
  const general: string[] = []
  for (const [key, value] of Object.entries(body as Record<string, unknown>)) {
    const messages = asText(value).map(localizeMessage)
    if (GENERAL_KEYS.has(key)) general.push(...messages)
    else fields[key] = messages.join(' ')
  }
  return { fields, general }
}
