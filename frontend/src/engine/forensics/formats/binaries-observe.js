/**
 * Observations about a program file. Each one states what the file contains and what that can mean. None of them says that a
 * program is good or bad: every property here also occurs in ordinary software, and an examiner has to weigh them together.
 */
import { hexNumber } from './binaries-pe.js'

/** Sentences by id. The view translates them; `{...}` parts are filled in from `values`. */
export const OBSERVATIONS = {
  'section-entropy': 'Section {name} has an entropy of {entropy} out of 8. Compressed or encrypted data looks like this. Images and other compressed resources do too.',
  'section-writable-code': 'Section {name} can be written and executed. Compilers normally keep these two permissions apart.',
  'section-empty-code': 'Section {name} can be executed but has no bytes in the file. Its content can appear only while the program runs.',
  'section-names': 'These section names are not common: {names}. Compilers, installers and packers can all choose their own names.',
  'entry-none': 'The file names no entry point. This is normal for libraries that only hold resources and for object files.',
  'entry-outside': 'The entry point {address} is not inside any section.',
  'entry-section': 'The entry point is in section {name}. Most compilers put it in {usual}.',
  'imports-none': 'The program lists no imported functions.',
  'imports-few': 'The import table lists only {count} functions. A program can be this small, or it can look up more functions while it runs.',
  'imports-lookup': 'The program imports {names}. With them it can find functions by name while it runs, so the import table may not show everything. Many ordinary programs do this.',
  'checksum-zero': 'The header checksum is zero. Windows needs it only for drivers and some system files, and many linkers leave it empty.',
  'checksum-different': 'The stored checksum {stored} is not the calculated checksum {calculated}. The file changed after linking, or its linker stored a wrong value.',
  'time-later': 'The header time {time} is later than the acquisition of the evidence at {acquired}. So it does not show when the program was linked.',
  'time-zero': 'The header time is zero. The file does not say when it was linked.',
  'time-hash': 'The file is marked as a reproducible build. Its header time field {value} holds a hash, not a time.',
  'time-spread': 'The times inside the file do not agree. The earliest is {first} ({firstPlace}), the latest is {last} ({lastPlace}).',
  overlay: '{size} bytes follow the last section. Windows and Linux do not load them. Installers and self-extracting archives keep their data there.',
  certificate: 'The file has a certificate table. This lab does not verify signatures, so the table alone says nothing about the publisher.',
  'certificate-format': 'The certificate table does not contain a signature in the usual format.',
  'name-different': 'The version information gives the original file name {original}, but this file is called {name}. Files are often renamed, for example by an installer.',
  'version-none': 'The file has no version information. Many small tools have none.',
  'rich-different': 'The checksum of the Rich header does not match. The first bytes of the file changed after linking, or the header was copied from another file.',
  tls: 'The file names {count} TLS callbacks. Windows runs them before the entry point.',
  dotnet: 'This is a .NET program. Its logic is stored as CIL, which the code view does not read.',
  'elf-time': 'ELF files have no field for a build time. Use file system times and logs to date this file.',
  'elf-stripped': 'The full symbol table was removed, so function names are missing. Release builds often do this.',
  'elf-static': 'The program is statically linked. Library code is part of the file, and there is no list of imported functions.',
  'elf-stack': 'The file asks for an executable stack.',
  'elf-path': 'The program looks for libraries in {path} before the system folders.',
  'elf-sections': 'The file has no section table. The segments still show what is loaded.',
}

const PE_SECTIONS = /^(\.(text|data|rdata|idata|edata|rsrc|reloc|pdata|xdata|bss|tls|didat|crt|00cfg|gfids|giats|gehcont|debug.*|sdata|srdata|voltbl|rodata|code|init|buildid|retplne|fptable|textbss|msvcjmc|symtab|eh_fram.*|gnu_deb.*|drectve|cormeta|detourc|detourd)|\/\d+|code|data|bss|init|_rdata|page.*|nonpaged|const|text)$/i
const PE_CODE = new Set(['.text', 'text', 'code', 'init', '.code', '.itext']), LOOKUP = ['GetProcAddress', 'LoadLibraryA', 'LoadLibraryW', 'LoadLibraryExA', 'LoadLibraryExW', 'LdrGetProcedureAddress', 'dlopen', 'dlsym']
const HIGH = 7.2, SMALL = 1024, DAY = 86400000
const stem = name => String(name).split(/[\\/]/).pop().replace(/\.[^.]*$/, '').toLowerCase()

/** `{ id, text, values, part }` per observation. `part` is the id of the record it is about, or null. `records` gives the record id of a parsed part. */
export function observe(file, { name = '', acquired = null, records = new Map() } = {}) {
  const found = [], note = (id, values = {}, part = null) => found.push({ id, text: OBSERVATIONS[id], values, part })
  const pe = file.format === 'pe', { image } = file, part = item => records.get(item) ?? null

  for (const item of file.sections) {
    if (item.size >= SMALL && item.entropy > HIGH) note('section-entropy', { name: item.name, entropy: item.entropy.toFixed(2) }, part(item))
    if (item.flags === 'rwx') note('section-writable-code', { name: item.name }, part(item))
    if (pe && item.flags[2] === 'x' && !item.size) note('section-empty-code', { name: item.name }, part(item))
  }
  if (!pe) for (const item of file.segments) if (item.type === 'LOAD' && item.flags[1] === 'w' && item.flags[2] === 'x' && !file.sections.some(section => section.flags === 'rwx')) note('section-writable-code', { name: `LOAD ${item.index}` }, part(item))
  if (pe) { const names = [...new Set(file.sections.map(item => item.name).filter(item => !PE_SECTIONS.test(item)))]; if (names.length) note('section-names', { names: names.slice(0, 12).join(', ') }) }

  const home = image.entry === null ? null : image.sectionAt(image.entry)
  if (image.entry === null) note('entry-none')
  else if (!home) { if (pe || file.sections.length) note('entry-outside', { address: hexNumber(image.base + BigInt(image.entry)) }) } else if (pe ? !PE_CODE.has(home.name.toLowerCase()) : home.name !== '.text') note('entry-section', { name: home.name, usual: '.text' }, part(home))

  if (pe) {
    const imported = file.imports.length
    if (!imported) note('imports-none')
    else if (imported <= 5 && !file.dotnet) note('imports-few', { count: imported })
  }
  const lookup = [...new Set(file.imports.map(item => item.name).filter(item => LOOKUP.includes(item)))]
  if (lookup.length) note('imports-lookup', { names: lookup.join(', ') })

  if (pe) {
    const { stored, calculated } = file.checksum
    if (!stored) note('checksum-zero', {}, 'header/CheckSum')
    else if (stored !== calculated) note('checksum-different', { stored: hexNumber(stored), calculated: hexNumber(calculated) }, 'header/CheckSum')

    if (file.reproducible) note('time-hash', { value: hexNumber(file.header.TimeDateStamp) }, 'time/coff')
    else if (!file.stamp) note('time-zero', {}, 'header/TimeDateStamp')
    else {
      if (acquired !== null && file.stamp.ms > acquired) note('time-later', { time: file.stamp.iso, acquired: new Date(acquired).toISOString() }, 'time/coff')
      const times = [['header', file.stamp], ['export table', file.exports?.time], ['resources', file.resourceTime], ...file.debug.map(item => ['debug data', item.time])].filter(([, stamp]) => stamp).sort((a, b) => a[1].ms - b[1].ms)
      if (times.length > 1 && times.at(-1)[1].ms - times[0][1].ms > DAY) note('time-spread', { first: times[0][1].iso, firstPlace: times[0][0], last: times.at(-1)[1].iso, lastPlace: times.at(-1)[0] }, 'time/coff')
    }
    const original = file.version?.strings.find(item => item.name === 'OriginalFilename')?.value
    if (!file.version) note('version-none')
    else if (original && name && stem(original) !== stem(name)) note('name-different', { original, name }, 'version/OriginalFilename')
    if (file.certificates.length) note(file.certificates.every(item => item.plausible) ? 'certificate' : 'certificate-format', {}, 'certificate/0')
    if (file.rich && !file.rich.valid) note('rich-different', {}, 'rich/0')
    if (file.tls.length) note('tls', { count: file.tls.length })
    if (file.dotnet) note('dotnet')
  } else {
    note('elf-time')
    if (!file.sections.length) note('elf-sections')
    else if (file.stripped) note('elf-stripped')
    if (file.type !== 'REL' && !file.interpreter && !file.libraries.length) note('elf-static')
    if (file.segments.some(item => item.type === 'GNU_STACK' && item.flags[2] === 'x')) note('elf-stack')
    if (file.paths.length) note('elf-path', { path: file.paths.join(', ') })
  }
  const extra = file.overlay.reduce((sum, item) => sum + item.size, 0)
  if (extra) note('overlay', { size: extra }, 'overlay/0')
  return found
}
