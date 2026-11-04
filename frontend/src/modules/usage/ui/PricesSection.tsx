import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useToast } from '../../../shared/feedback'
import { formatDateTime } from '../../../shared/lib'
import { Card, ErrorMessage, TableSkeleton } from '../../../shared/ui'
import { usePrices, useRefreshPrices } from '../hooks'
import { formatRate } from '../model/format'
import { RATE_FIELDS } from '../model/priceForm'
import type { ModelPrice, RefreshResult } from '../model/types'
import { AddPriceDialog } from './AddPriceDialog'

function PriceTable({ prices, locale, caption }: { prices: ModelPrice[]; locale: string; caption: string }) {
  const { t } = useTranslation()
  return (
    <div className="overflow-x-auto">
      <table className="table">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">{t('usage.table.model')}</th>
            {RATE_FIELDS.map((field) => (
              <th key={field} scope="col" className="text-right">
                {t(`usage.rates.${field}`)}
              </th>
            ))}
            <th scope="col">{t('usage.prices.effectiveFrom')}</th>
            <th scope="col">{t('usage.prices.source')}</th>
          </tr>
        </thead>
        <tbody>
          {prices.map((price) => (
            <tr key={price.id}>
              <th scope="row" className="font-mono text-xs font-normal">{price.model}</th>
              {RATE_FIELDS.map((field) => (
                <td key={field} className="text-right tabular-nums">
                  {formatRate(price[field], locale)}
                </td>
              ))}
              <td className="whitespace-nowrap">{formatDateTime(price.effective_from)}</td>
              <td>{t(`usage.prices.sources.${price.source}`)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** The price table per model (current and history), with refresh and manual entry. */
export function PricesSection({ locale }: { locale: string }) {
  const { t } = useTranslation()
  const toast = useToast()
  const prices = usePrices()
  const refresh = useRefreshPrices()
  const [adding, setAdding] = useState(false)

  /** One line per updated model with the moment its new price starts counting. */
  function refreshMessage(result: RefreshResult): string {
    if (!result.updated.length) return t('usage.prices.refreshUnchanged', { count: result.unchanged.length })
    const changes = result.updated
      .map((u) => t('usage.prices.refreshChange', { model: u.model, date: formatDateTime(u.effective_from) }))
      .join('; ')
    return t('usage.prices.refreshUpdated', { count: result.updated.length, changes })
  }

  function update() {
    refresh.mutate(undefined, {
      onSuccess: (result) => {
        toast.success(refreshMessage(result))
        if (result.errors.length) toast.error(t('usage.prices.refreshPartial', { errors: result.errors.join('; ') }))
      },
    })
  }

  return (
    <Card
      title={t('usage.prices.title')}
      actions={
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={update} disabled={refresh.isPending}>
            {refresh.isPending ? t('usage.prices.refreshing') : t('usage.prices.refresh')}
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
            {t('usage.prices.add')}
          </button>
        </div>
      }
    >
      <p className="mb-3 text-sm text-slate-600">{t('usage.prices.help')}</p>
      {prices.isLoading ? (
        <TableSkeleton rows={4} columns={8} label={t('usage.prices.loading')} />
      ) : prices.error ? (
        <ErrorMessage error={prices.error} />
      ) : prices.data ? (
        <>
          <PriceTable prices={prices.data.current} locale={locale} caption={t('usage.prices.current')} />
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-slate-600">
              {t('usage.prices.history', { count: prices.data.history.length })}
            </summary>
            <div className="mt-2">
              <PriceTable prices={prices.data.history} locale={locale} caption={t('usage.prices.historyCaption')} />
            </div>
          </details>
        </>
      ) : null}
      {adding && <AddPriceDialog onClose={() => setAdding(false)} />}
    </Card>
  )
}
