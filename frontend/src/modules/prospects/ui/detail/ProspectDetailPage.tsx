import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import { DetailSkeleton, ErrorMessage, NextStepCard, PageHeader, useConfirm } from '../../../../shared/ui'
import { useDeleteProspect, useProspect } from '../../hooks'
import { nextActionLabel } from '../../model/followUp'
import { FollowUpIndicator, ProspectStatusBadge } from '../badges/ProspectBadges'
import { ActionsCard } from './ActionsCard'
import { AddNoteForm } from './AddNoteForm'
import { DetailsCard } from './DetailsCard'
import { Section } from './Section'
import { Timeline } from './Timeline'

export function ProspectDetailPage() {
  const id = Number(useParams().id)
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { data: prospect, isLoading, error } = useProspect(id)
  const remove = useDeleteProspect()
  const { confirm, confirmDialog } = useConfirm()

  if (isLoading) return <DetailSkeleton />
  if (error || !prospect) return <ErrorMessage error={error} />

  return (
    <>
      {confirmDialog}
      <PageHeader
        back={{ to: '/prospects', label: t('prospects.title') }}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {prospect.company_name}
            {prospect.contact_detail && <span className="font-normal text-slate-500">· {prospect.contact_detail.full_name}</span>}
            <ProspectStatusBadge status={prospect.status} />
            <FollowUpIndicator prospect={prospect} />
          </span>
        }
        actions={
          <>
            <Link to={`/prospects/${id}/edit`} className="btn">
              {t('common.edit')}
            </Link>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() =>
                void confirm({
                  title: t('prospects.deleteConfirm'),
                  confirmLabel: t('confirm.delete'),
                  destructive: true,
                  onConfirm: () => remove.mutateAsync(id).then(() => navigate('/prospects')),
                })
              }
            >
              {t('common.delete')}
            </button>
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4">
          <ActionsCard prospect={prospect} />
          <NextStepCard
            title={t('prospects.nextStep')}
            step={prospect}
            label={nextActionLabel(prospect.next_action)}
            empty={<p className="text-sm text-slate-500">{t('prospects.noNextStep')}</p>}
          />
          <DetailsCard prospect={prospect} />
        </div>
        <Section title={t('prospects.timeline')} className="lg:col-span-2">
          <AddNoteForm prospectId={id} />
          <Timeline prospectId={id} />
        </Section>
      </div>
    </>
  )
}
