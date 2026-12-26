/**
 * Serial console logs of ESP32 devices: which line belongs to which start of the device, why it started, and when.
 *
 * ESP-IDF prints the milliseconds since the last reset, never a date. A UTC time can only be calculated for the start that has
 * an anchor: one line whose true time is known from another source. For the starts next to it the log gives limits, not times.
 * The line formats are in firmware-console.js.
 */
import { FormatError, text } from '../bytes.js'
import { LIMITS } from '../limits.js'
import { compileFilter } from '../logs.js'
import { parseRef, recordRef } from '../refs.js'
import { fromIso, isoFromMs, toUtc } from '../time.js'
import { resolve } from '../vfs.js'
import { BANNER, RESET, parseLine } from './firmware-console.js'

const DATE = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?: ?(?:Z|UTC|[+-]\d{2}:?\d{2}))?/

/** What the reset names of the ROM mean. The names differ between chips; the first match counts. */
const CAUSES = [
  [/BROWN/, 'the supply voltage was too low, seen by the hardware detector'], [/DEEPSLEEP|DSLEEP/, 'wake-up from deep sleep'], [/POWERON|CHIP_POWER/, 'power was applied, or the EN pin was released'],
  [/WDT/, 'a watchdog timer expired: the software was stuck, or the start failed'], [/USB/, 'reset over USB, for example by a flashing tool or a serial monitor'],
  [/SW_CPU|SW_CORE/, 'the software restarted the CPU: esp_restart(), or the end of a crash report'], [/^SW_RESET|SW_SYS/, 'the software reset the whole system; ESP-IDF 5 also does this after a brownout'],
  [/EXT_CPU/, 'one CPU core reset the other'], [/SDIO/, 'reset over the SDIO interface'],
]
/**
 * Lines that announce a reset, the strongest first, and how many lines before the next start they may stand. A crash report is
 * long and ends in "Rebooting...", so the crash itself has to win.
 */
const LAST_WORDS = [[/Brownout detector was triggered/i, 'brownout', 10], [/Guru Meditation Error|panic'ed|abort\(\) was called|assert failed/, 'crash', 400], [/Task watchdog got triggered|wdt timeout/i, 'watchdog', 60], [/deep sleep/i, 'deep sleep', 10], [/restart|reboot/i, 'restart announced', 10]]
const COUNTER = 2 ** 32
const FACTS = [['project', /^Project name:\s+(.+)$/], ['version', /^App version:\s+(.+)$/], ['compiled', /^Compile time:\s+(.+)$/], ['elfSha256', /^ELF file SHA256:\s+([0-9a-f]+)/], ['idf', /^ESP-IDF:?\s+(v\S+)$/], ['partition', /^Loaded app from partition at offset (0x[0-9a-f]+)$/]]

/** Splits a console log into starts of the device and lines. */
export function parseUart(source) {
  const lines = source.replace(/^\uFEFF/, '').split(/\r?\n/), boots = [], entries = [], from = []
  let boot = null, banner = -10, last = 0, turns = 0
  const start = (line, fromReset) => { boot = { index: boots.length, line, fromReset, reset: null, entries: 0, lastMs: null, lastLine: line, firmware: {} }; boots.push(boot); from.push(entries.length); last = 0; turns = 0 }
  lines.forEach((raw, index) => {
    const line = index + 1, entry = parseLine(raw), reset = RESET.exec(entry.message)
    if (!entry.message && !entry.tag) return
    if (BANNER.test(entry.message)) { start(line, true); banner = line }
    else if (reset) {
      // The banner comes first and the reason a line or two later. Without a banner the reason opens the start.
      if (line - banner > 4) start(line, true)
      boot.reset = { code: `0x${reset[1].toLowerCase()}`, name: reset[2], meaning: CAUSES.find(([pattern]) => pattern.test(reset[2]))?.[1] ?? '', bootMode: reset[4] ?? '' }
      banner = -10
    } else if (!boot) start(line, false)
    else if (entry.ms !== null && entry.ms + turns + 1000 < last) {
      // The counter ran backwards: it has 32 bits and turns over after 49.7 days, or a reset lost its banner.
      if (last - turns > COUNTER - 3600000 && entry.ms < 3600000) turns += COUNTER
      else start(line, false)
    }
    if (entry.ms !== null) { entry.elapsed = entry.ms + turns; last = Math.max(last, entry.elapsed); boot.lastMs = last }
    boot.entries++; boot.lastLine = line; entry.raw = raw
    for (const [name, pattern] of FACTS) { const found = pattern.exec(entry.message); if (found && !boot.firmware[name]) boot.firmware[name] = found[1] }
    entries.push({ line, boot: boot.index, ...entry })
  })
  // What the device said before it went down explains a reset better than the reason code alone.
  for (const next of boots.slice(1)) {
    const end = from[next.index], first = from[next.index - 1]
    for (const [pattern, kind, reach] of LAST_WORDS) {
      const entry = entries.slice(Math.max(first, end - reach), end).findLast(item => pattern.test(item.message))
      if (entry) { next.before = { line: entry.line, kind, text: entry.message }; break }
    }
  }
  return { boots, entries }
}

function readUart(bytes) {
  const warnings = [], { boots, entries } = parseUart(text(bytes.subarray(0, LIMITS.textBytes)))
  if (bytes.length > LIMITS.textBytes) warnings.push(`Only the first ${LIMITS.textBytes} of ${bytes.length} bytes were read`)
  if (!entries.some(entry => entry.ms !== null) && !boots.some(boot => boot.reset)) warnings.push('No ESP32 log format was recognised in this text')
  return { boots, entries, warnings }
}
const resetText = ({ reset, before, firmware }) => [reset ? `${reset.name}${reset.meaning ? `: ${reset.meaning}` : ''}` : 'no reset reason in the log', before ? `line ${before.line} says "${before.text}"` : '', firmware.version ? `version ${firmware.version}` : ''].filter(Boolean).join('; ')

/**
 * The log as a table with one row per line, numbered like the text view. Only a time that the recording computer put in front of
 * a line becomes a stamp: the counter of the device says nothing about the date.
 */
export function uartReader(b) {
  const { boots, entries, warnings } = readUart(b), shown = entries.slice(0, LIMITS.records)
  if (entries.length > shown.length) warnings.push(`Only the first ${LIMITS.records} lines are listed`)
  return {
    title: 'ESP32 serial log', columns: ['run', 'uptime', 'level', 'tag', 'text'], warnings,
    info: {
      Starts: boots.length > 50 ? `${boots.length}; the first 50 are described here` : boots.length, ...Object.fromEntries(boots.slice(0, 50).map(boot => [`Run ${boot.index + 1}`, `from line ${boot.line}; ${resetText(boot)}`])),
      Uptime: 'Milliseconds since the start of this run, as the device printed them. They become a time only with an anchor in the same run: a line whose true time is known.',
    },
    rows: shown.map(({ line, boot, host, ms, level, tag, message, raw }) => {
      const reset = RESET.test(message), stamp = host ? fromIso(host) : null
      return { id: `L${line}`, line, stamp, kind: reset ? 'device start' : 'console line', text: reset ? `Run ${boot + 1} starts: ${resetText(boots[boot])}` : `${tag ? `${tag}: ` : ''}${message}`, raw, cells: { run: boot + 1, uptime: ms ?? '', level, tag, text: message, ...(host ? { recorded: host } : {}) } }
    }),
  }
}

/**
 * `firmware.uart`: `{ ref, anchor?: { line | ref, utc }, query?, offset?, limit? }`.
 * `utc` is the true time of the anchor line as ISO text with a zone. Lines keep the references of the text view (`#L12`).
 * The true time of a line can be up to `anchor.precisionMs` later than the calculated one, because a clock that shows whole
 * seconds cuts off the rest. The drift of the counter comes on top of that; the log cannot tell how large it is.
 */
export function uartLog(state, { ref, anchor = null, query = '', offset = 0, limit = 500 }) {
  const target = resolve(state.vfs, ref), { boots, entries, warnings } = readUart(target.bytes()), at = line => recordRef(target.ref, `L${line}`)
  let fixed = null
  if (anchor) {
    const line = anchor.line ?? Number(/^L(\d+)$/.exec(parseRef(anchor.ref)?.record ?? '')?.[1]), entry = entries.find(item => item.line === Number(line)), utc = toUtc(fromIso(anchor.utc ?? ''))
    if (!entry) throw new FormatError('The anchor line does not exist in this log')
    if (!utc) throw new FormatError('The anchor time needs a date, a time and a zone, for example 2026-03-02T02:10:04Z')
    // The ROM prints its banner right after the reset, so those lines count as 0 ms.
    const ms = entry.elapsed ?? (boots[entry.boot].fromReset && entry.line <= boots[entry.boot].line + 3 && !entry.tag ? 0 : null)
    if (ms === null) throw new FormatError(`Line ${entry.line} has no millisecond counter, so it cannot anchor this start of the device`)
    const [, seconds, digits = ''] = /[T ]\d{2}:\d{2}(:\d{2}(?:[.,](\d{1,3}))?)?/.exec(anchor.utc)
    fixed = { ref: at(entry.line), line: entry.line, boot: entry.boot, ms, utc: utc.iso, precisionMs: seconds ? 10 ** (3 - digits.length) : 60000, startMs: utc.ms - ms }
  }
  const utcOf = (boot, elapsed) => (fixed && boot === fixed.boot && elapsed !== undefined ? isoFromMs(fixed.startMs + elapsed) : null)
  // Every start lasted at least as long as its counter shows. That limits when the starts before and after the anchored one began.
  const lasted = (a, b) => boots.slice(a, b).reduce((sum, boot) => sum + (boot.lastMs ?? 0), 0)
  const limits = ({ index, lastMs }) => {
    if (!fixed) return {}
    if (index === fixed.boot) return { startUtc: isoFromMs(fixed.startMs), endUtc: isoFromMs(fixed.startMs + (lastMs ?? 0)) }
    return index > fixed.boot ? { startNotBefore: isoFromMs(fixed.startMs + lasted(fixed.boot, index)) } : { startNotAfter: isoFromMs(fixed.startMs - lasted(index, fixed.boot)) }
  }
  const test = compileFilter(query), matched = entries.filter(entry => test({ fields: { ...entry, line: String(entry.line), boot: String(entry.boot) }, text: `${entry.level} ${entry.tag} ${entry.message}` }))
  const clocks = entries.flatMap(entry => { const stamp = fromIso(DATE.exec(entry.message)?.[0] ?? ''); return stamp && !BANNER.test(entry.message) ? [{ ref: at(entry.line), line: entry.line, boot: entry.boot, ms: entry.ms, iso: stamp.iso, zone: stamp.zone, text: entry.message }] : [] })
  if (boots.length > 1000) warnings.push(`Only the first 1000 of ${boots.length} starts are listed`)
  if (clocks.length > 200) warnings.push(`Only the first 200 of ${clocks.length} lines with a date are offered as anchors`)
  return {
    ref: target.ref, warnings, anchor: fixed && { ref: fixed.ref, line: fixed.line, boot: fixed.boot, ms: fixed.ms, utc: fixed.utc, precisionMs: fixed.precisionMs },
    boots: boots.slice(0, 1000).map(({ before, ...boot }) => ({ ...boot, ref: at(boot.line), before: before ? { ...before, ref: at(before.line) } : null, ...limits(boot) })),
    clocks: clocks.slice(0, 200), total: entries.length, matched: matched.length,
    entries: matched.slice(offset, offset + Math.min(limit, LIMITS.rows)).map(({ elapsed, raw: _raw, ...entry }) => ({ ref: at(entry.line), ...entry, utc: utcOf(entry.boot, elapsed) })),
  }
}
