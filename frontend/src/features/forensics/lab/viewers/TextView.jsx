import { useI18n } from '../../../../i18n/index.jsx'
import { useOp } from '../useOp.js'
import { Loading, Problem } from '../parts.jsx'

export default function TextView({ target }) {
  const { t } = useI18n()
  const { value, error } = useOp('fs.text', { ref: target })
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  return <div>{value.type === 'docx' && <p className="wb-note mb-2">{t('Text taken from word/document.xml. Formatting is not shown.')}</p>}{value.truncated && <p className="wb-banner mb-2">{t('Only the first 2 MB are shown.')}</p>}<pre className="wb-pre !max-h-none !whitespace-pre-wrap break-words" tabIndex={0}>{value.text}</pre></div>
}
