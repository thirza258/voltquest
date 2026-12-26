/**
 * Safety check for the sample programs of a case (docs/DIGITAL_FORENSICS.md §11). A learner can start a downloaded file by
 * accident, so a sample may contain no code that does anything. The check reads the finished file and does not trust
 * the generator. Tests of the cases can use it for every program in their packs.
 */
import { explore, functionsOf } from './binaries-code.js'
import { parseElf } from './binaries-elf.js'
import { parsePe } from './binaries-pe.js'

/** The only allowed entry points: return a status, or the exit system call of a static Linux program. */
const STUBS = { pe: [[0x31, 0xc0, 0xc3], [0xb8, 1, 0, 0, 0, 0xc3]], elf: [[0xb8, 0x3c, 0, 0, 0, 0x31, 0xff, 0x0f, 0x05]] }
const REFUSED = new Set(['syscall', 'int', 'int3', 'hlt', 'in', 'out', 'cli', 'sti', 'cpuid', 'rdtsc', 'rdtscp', 'rdpmc', 'rdmsr', 'wrmsr', 'xgetbv', 'invd', 'wbinvd', 'ud2'])

/** Returns the problems found. An empty list means: the program ends at once, and its other code is pure and unreachable. */
export function auditSample(bytes) {
  const file = bytes[0] === 0x4d ? parsePe(bytes) : parseElf(bytes), { image } = file, problems = []
  const start = image.entry === null ? null : image.offsetOf(image.entry), stub = STUBS[file.format].find(item => item.every((byte, i) => bytes[start + i] === byte))
  if (start === null || !stub) problems.push('The entry point is not one of the allowed stubs')
  if (file.tls?.length) problems.push('The file has TLS callbacks, which run before the entry point')
  if (file.dotnet) problems.push('The file has a .NET header')
  if (file.interpreter || (file.format === 'elf' && file.libraries.length)) problems.push('The file asks for a dynamic loader')

  for (const section of image.sections.filter(item => item.flags[2] === 'x' && item.size)) {
    const functions = functionsOf(file).functions.filter(item => image.sectionAt(item.rva) === section)
    // Random filler that looks like a packed section. Nothing may point into it.
    if (section.entropy > 7 && !functions.length) continue
    const covered = new Uint8Array(section.size), mark = (offset, size) => covered.fill(1, offset - section.offset, offset - section.offset + size)
    if (stub && image.sectionAt(image.entry) === section) mark(start, stub.length)
    if (image.machine === 'x86-64') {
      const starts = new Set(functions.map(item => item.rva)), slots = new Set((file.imports ?? []).map(item => item.thunk))
      for (const item of functions) {
        if (item.rva === image.entry) continue
        const { lines } = explore(image, item.rva, section.rva + section.size)
        for (const line of lines.values()) {
          mark(line.offset, line.size)
          const branch = line.name === 'call' || line.name[0] === 'j', memory = line.ops.find(op => op.kind === 'mem' && op.rip)
          if (REFUSED.has(line.name)) problems.push(`${item.name} contains ${line.name}`)
          if (branch && line.to === null) problems.push(`${item.name} contains an indirect ${line.name}`)
          if (branch && line.to === image.entry) problems.push(`${item.name} jumps to the entry point`)
          if (line.name === 'call' && line.to !== null && !starts.has(line.to)) problems.push(`${item.name} calls code that is not a listed function`)
          if (memory && slots.has(Number(memory.address - image.base))) problems.push(`${item.name} reads an imported address`)
        }
      }
    }
    // Everything else has to be padding between functions.
    const extra = covered.findIndex((seen, i) => !seen && ![0, 0x90, 0xcc].includes(bytes[section.offset + i]))
    if (extra >= 0) problems.push(`Section ${section.name} has unexplained bytes at file offset ${section.offset + extra}`)
  }
  return problems
}
