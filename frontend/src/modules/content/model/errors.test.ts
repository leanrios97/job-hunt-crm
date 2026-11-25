import { describe, expect, it } from 'vitest'
import { ApiError } from '../../../shared/api'
import { localizeErrors, localizeMessage } from './errors'

describe('localizeMessage', () => {
  it('translates the backend validation messages the module can trigger', () => {
    expect(localizeMessage('A published variant requires a publication date.')).toBe('Una publicación publicada requiere fecha de publicación.')
    expect(localizeMessage('A scheduled variant requires a scheduled date.')).toBe('Una publicación programada requiere fecha de programación.')
    expect(localizeMessage('The topic must belong to the same project.')).toBe('El tema debe pertenecer al mismo proyecto.')
    expect(localizeMessage('The account must belong to the same project as the piece.')).toBe('La cuenta debe pertenecer al mismo proyecto que la pieza.')
    expect(localizeMessage('A converted idea cannot be converted.')).toBe('Una idea convertida no se puede convertir.')
    expect(localizeMessage('A discarded idea cannot be converted.')).toBe('Una idea descartada no se puede convertir.')
    expect(localizeMessage('This field is required.')).toBe('Este campo es obligatorio.')
    expect(localizeMessage('This field may not be blank.')).toBe('Este campo no puede estar vacío.')
    expect(localizeMessage('Enter a valid URL.')).toBe('Ingrese una URL válida.')
  })

  it('translates unique-set errors and length limits', () => {
    expect(localizeMessage('The fields piece, account must make a unique set.')).toBe('Ya existe un registro con esos mismos datos.')
    expect(localizeMessage('Ensure this field has no more than 200 characters.')).toBe('Máximo 200 caracteres.')
  })

  it('translates the publication endpoint messages', () => {
    expect(localizeMessage('Metrics are only allowed for published content.')).toBe('Solo se pueden cargar métricas en una publicación ya publicada.')
    expect(localizeMessage('The piece must exist and belong to the project.')).toBe('La pieza elegida no existe o no pertenece al proyecto.')
    expect(localizeMessage('Must be a piece id or an object with the new piece.')).toBe('La pieza indicada no es válida.')
    expect(localizeMessage('Ensure this value is less than or equal to 2147483647.')).toBe('El valor es demasiado grande.')
  })

  it('keeps messages it does not know', () => {
    expect(localizeMessage('Something odd.')).toBe('Something odd.')
  })
})

describe('localizeErrors', () => {
  it('splits field errors from general ones, both in Spanish', () => {
    const error = new ApiError(400, {
      published_at: ['A published variant requires a publication date.'],
      non_field_errors: ['The fields piece, account must make a unique set.'],
    })
    expect(localizeErrors(error)).toEqual({
      fields: { published_at: 'Una publicación publicada requiere fecha de publicación.' },
      general: ['Ya existe un registro con esos mismos datos.'],
    })
  })

  it('reports a detail string as a general error and other errors by message', () => {
    expect(localizeErrors(new ApiError(400, { detail: 'A converted idea cannot be converted.' })).general).toEqual(['Una idea convertida no se puede convertir.'])
    expect(localizeErrors(new Error('boom'))).toEqual({ fields: {}, general: ['boom'] })
    expect(localizeErrors(null)).toEqual({ fields: {}, general: [] })
  })
})
