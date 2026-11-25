import { useContentT } from '../../i18n'
import type { WizardKind } from '../../model/publication'

/** The two entry points of the guided flows: register what is published, plan what is next. */
export function PublicationButtons({ onOpen }: { onOpen: (kind: WizardKind) => void }) {
  const t = useContentT()
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn btn-primary" onClick={() => onOpen('published')}>
        {t('wizard.published.title')}
      </button>
      <button type="button" className="btn" onClick={() => onOpen('planned')}>
        {t('wizard.planned.title')}
      </button>
    </div>
  )
}
