import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { fieldErrors } from '../../../shared/api'
import { Modal, TextField } from '../../../shared/ui'
import { useAddPrice } from '../hooks'
import {
  EMPTY_PRICE_FORM,
  RATE_FIELDS,
  toNewPrice,
  validatePriceForm,
  type PriceFormErrors,
  type PriceFormValues,
} from '../model/priceForm'

/** Adds a price version by hand. An empty "effective from" starts it now. */
export function AddPriceDialog({ onClose, initialModel = '' }: { onClose: () => void; initialModel?: string }) {
  const { t } = useTranslation()
  const add = useAddPrice()
  const [values, setValues] = useState<PriceFormValues>({ ...EMPTY_PRICE_FORM, model: initialModel })
  const [errors, setErrors] = useState<PriceFormErrors>({})
  const serverErrors = fieldErrors(add.error)

  const set = (field: keyof PriceFormValues) => (e: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [field]: e.target.value }))

  const errorFor = (field: keyof PriceFormValues) =>
    errors[field] ? t(`usage.priceForm.errors.${errors[field]}`) : serverErrors[field]

  function submit(event: FormEvent) {
    event.preventDefault()
    const found = validatePriceForm(values)
    setErrors(found)
    if (Object.keys(found).length) return
    add.mutate(toNewPrice(values), { onSuccess: onClose })
  }

  return (
    <Modal title={t('usage.priceForm.title')} onClose={onClose} busy={add.isPending}>
      <form noValidate onSubmit={submit} className="space-y-3">
        <TextField
          label={t('usage.priceForm.model')}
          hint={t('usage.priceForm.modelHint')}
          value={values.model}
          onChange={set('model')}
          error={errorFor('model')}
          autoComplete="off"
          data-autofocus
        />
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-1 text-xs text-slate-500">{t('usage.priceForm.ratesLegend')}</legend>
          {RATE_FIELDS.map((field) => (
            <TextField
              key={field}
              label={t(`usage.rates.${field}`)}
              inputMode="decimal"
              value={values[field]}
              onChange={set(field)}
              error={errorFor(field)}
            />
          ))}
        </fieldset>
        <TextField
          type="datetime-local"
          label={t('usage.priceForm.effectiveFrom')}
          hint={t('usage.priceForm.effectiveFromHint')}
          value={values.effective_from}
          onChange={set('effective_from')}
          error={errorFor('effective_from')}
        />
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="btn" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={add.isPending}>
            {add.isPending ? t('common.saving') : t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
