import { useI18n } from '../../../../i18n/index.jsx'
import { useOp } from '../useOp.js'
import { Loading, Problem, hexOffset } from '../parts.jsx'

export default function EntropyView({ target, onOffset }) {
  const { t } = useI18n()
  const { value, error } = useOp('fs.entropy', { ref: target })
  if (error) return <Problem>{error}</Problem>
  if (!value) return <Loading />
  const width = 720 / Math.max(1, value.blocks.length)
  return <div>
    <p>{t('Overall entropy: {value} bits per byte', { value: value.overall.toFixed(3) })}</p>
    <p className="wb-note mt-1">{t('Values near 8 are typical of compressed or encrypted data. Entropy cannot tell the two apart, and high entropy alone does not make a file malicious.')}</p>
    <div className="mt-3 overflow-x-auto"><svg viewBox="0 0 720 170" className="w-full min-w-[320px]" role="img" aria-label={t('Entropy per block from 0 to 8 bits per byte')}>
      {[0, 2, 4, 6, 8].map(level => <g key={level}><line x1="0" x2="720" y1={150 - level * 18} y2={150 - level * 18} className="fx-axis" /><text x="2" y={146 - level * 18} className="fx-label">{level}</text></g>)}
      {value.blocks.map(block => <rect key={block.offset} x={(block.offset / value.blocks.at(-1).offset || 0) * (720 - width)} width={Math.max(1, width - 0.5)} y={150 - block.value * 18} height={Math.max(0.5, block.value * 18)} className="fx-bar" onClick={() => onOffset(block.offset)}><title>{`${hexOffset(block.offset)}: ${block.value.toFixed(2)}`}</title></rect>)}
    </svg></div>
  </div>
}
