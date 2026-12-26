import { useState } from 'react'
import { useI18n } from '../../../../i18n/index.jsx'
import { decodeSteps, DECODERS } from '../../../../engine/forensics/decode.js'
import { interpretNumber, inZone } from '../../../../engine/forensics/time.js'
import { useDisplay } from '../display.js'
import { Problem } from '../parts.jsx'

/** Timestamp interpretation and simple, repeatable data transformations. */
export default function Decode() {
  const { t } = useI18n()
  const offset = useDisplay(state => state.offsetMinutes)
  const [number, setNumber] = useState('')
  const [input, setInput] = useState('')
  const [steps, setSteps] = useState([])
  const [key, setKey] = useState('')
  const readings = number.trim() ? interpretNumber(number) : null
  let output = '', error = ''
  try { output = input && steps.length ? decodeSteps(input, steps) : '' } catch (problem) { error = problem.message }
  return <div className="wb-scroll h-full p-3 sm:p-4">
    <section aria-labelledby="fx-time">
      <h2 id="fx-time" className="text-sm font-bold">{t('Timestamp decoder')}</h2>
      <p className="wb-note mt-1">{t('A raw number has no unit. Every plausible reading is listed; the file format tells you which one is right.')}</p>
      <label className="wb-field mt-2 max-w-md">{t('Stored number')}<input className="wb-mono" value={number} placeholder="133850964000000000" onChange={event => setNumber(event.target.value)} /></label>
      {readings && (readings.length ? <table className="wb-table mt-3 max-w-2xl"><thead><tr><th>{t('Reading')}</th><th>UTC</th><th>{t('Display zone')}</th></tr></thead><tbody>{readings.map(item => <tr key={item.label}><td>{item.label}</td><td className="wb-mono">{item.iso}</td><td className="wb-mono">{inZone(item.ms, offset)}</td></tr>)}</tbody></table> : <p role="status" className="wb-note mt-2">{t('No reading gives a year between 1990 and 2045.')}</p>)}
    </section>
    <section aria-labelledby="fx-decode" className="mt-7">
      <h2 id="fx-decode" className="text-sm font-bold">{t('Decode and transform')}</h2>
      <p className="wb-note mt-1">{t('Add steps in order. Decoding is not decryption: anyone can reverse Base64. Write the steps in your notes so the result can be repeated.')}</p>
      <label className="wb-field mt-2">{t('Input')}<textarea className="wb-input wb-mono !h-24 w-full py-2" value={input} onChange={event => setInput(event.target.value)} /></label>
      <div className="mt-2 flex flex-wrap gap-2">{DECODERS.filter(item => !item.keyed).map(item => <button key={item.id} type="button" className="wb-button" onClick={() => setSteps([...steps, item.id])}>+ {t(item.label)}</button>)}</div>
      <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={event => { event.preventDefault(); if (key.trim()) setSteps([...steps, { id: 'xor', key: key.trim() }]) }}>
        <label className="wb-field">{t('XOR key (hexadecimal)')}<input className="wb-mono" value={key} placeholder="4b 1e 92 07" onChange={event => setKey(event.target.value)} /></label>
        <button type="submit" className="wb-button" disabled={!key.trim()}>+ {t('XOR with a key')}</button>
      </form>
      <ol className="mt-2 flex flex-wrap gap-2">{steps.map((step, index) => <li key={index}><button type="button" className="wb-chip is-accent" title={t('Remove step')} onClick={() => setSteps(steps.filter((_, at) => at !== index))}>{index + 1}. {t(DECODERS.find(item => item.id === (step.id ?? step)).label)}{step.key ? ` ${step.key}` : ''} ×</button></li>)}</ol>
      <Problem>{error}</Problem>
      {output && <pre className="wb-pre mt-3 !whitespace-pre-wrap break-all" tabIndex={0} aria-label={t('Output')}>{output}</pre>}
    </section>
  </div>
}
