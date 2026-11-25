/**
 * Experience highlights are stored by the backend as one text field, one achievement per
 * line (`Experience.highlights`); the API derives `highlight_list` the same way.
 */
export function parseHighlights(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
}

export function serializeHighlights(items: readonly string[]): string {
  return items
    .map((item) => item.trim())
    .filter(Boolean)
    .join('\n')
}
