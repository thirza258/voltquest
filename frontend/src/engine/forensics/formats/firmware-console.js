/**
 * The line formats of an ESP32 serial console: ESP-IDF `I (1234) tag: message`, the Arduino core
 * `[  1234][I][file.cpp:12] f(): message`, the ROM banner with the reset reason, and an optional host time in front of a line.
 * Anything else stays plain output. This module does not import vfs.js, so signatures.js can use it.
 */
const ANSI = /\u001b\[[\d;]*[A-Za-z]/g // eslint-disable-line no-control-regex
const HOST = /^\[?(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?|\d{2}:\d{2}:\d{2}\.\d{3}(?= ->))\]?(?: ->)?(?:\s+|$)/
const IDF = /^([EWIDV]) \((\d{1,12})\) (.+?): ?(.*)$/, IDF_CLOCK = /^([EWIDV]) \((\d{2}:\d{2}:\d{2}\.\d{3})\) (.+?): ?(.*)$/, IDF_BARE = /^([EWIDV]) ([\w.-]{1,32}): (.*)$/
const ARDUINO = /^\[\s*(\d{1,12})\]\[([EWIDV])\]\[([^\]]+)\] (.*)$/
export const BANNER = /^(?:ets [A-Z][a-z]{2} +\d{1,2} \d{4} \d{2}:\d{2}:\d{2}|ESP-ROM:\S+)/
export const RESET = /rst:0x([0-9a-f]+) \(([\w-]+)\)(?:,\s*boot:0x([0-9a-f]+) \(([^)]*)\))?/i

export function parseLine(raw) {
  let rest = raw.replace(ANSI, '').trimEnd()
  const host = HOST.exec(rest)?.[1] ?? null
  if (host) rest = rest.slice(HOST.exec(rest)[0].length)
  let match
  if ((match = IDF.exec(rest))) return { host, ms: Number(match[2]), level: match[1], tag: match[3], message: match[4] }
  if ((match = ARDUINO.exec(rest))) return { host, ms: Number(match[1]), level: match[2], tag: match[3], message: match[4] }
  if ((match = IDF_CLOCK.exec(rest))) return { host, ms: null, level: match[1], tag: match[3], message: match[4], clock: match[2] }
  if ((match = IDF_BARE.exec(rest))) return { host, ms: null, level: match[1], tag: match[2], message: match[3] }
  return { host, ms: null, level: '', tag: '', message: rest }
}

/** True for a serial log, false for a document that only quotes one: at least five known lines, and a third of the first 300. */
export function isConsoleLog(source) {
  let lines = 0, known = 0
  for (const raw of source.split('\n', 300)) {
    const { ms, clock, tag, message } = parseLine(raw)
    if (!message && !tag) continue
    lines++
    if (ms !== null || clock || BANNER.test(message) || RESET.test(message)) known++
  }
  return known >= 5 && known * 3 >= lines
}
