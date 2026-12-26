// @vitest-environment jsdom
// Every viewer tab is rendered with real sample files (scripts/forensics_cases/golden), so a change in an engine answer that a
// view cannot show is noticed here and not by a learner.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { gunzipSync } from 'node:zlib'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { LocaleProvider } from '../../../i18n/index.jsx'
import { installMemoryStorage } from '../../../test-utils/localStorage.js'
import { createState, dispatch } from '../../../engine/forensics/dispatch.js'
import { EvidenceStore } from '../../../engine/forensics/evidence.js'
import { emptyState } from '../../../engine/forensics/score.js'
import { createVfs } from '../../../engine/forensics/vfs.js'
import ArtifactViewer from './viewers/ArtifactViewer.jsx'
import { VIEW_LABELS } from './panels.js'
import { useLab } from './store.js'

const GOLDEN = path.resolve(process.cwd(), '../scripts/forensics_cases/golden')
function sample(file) {
  const bytes = readFileSync(path.join(GOLDEN, file))
  return new Uint8Array(file.endsWith('.gz') ? gunzipSync(bytes) : bytes)
}
const initial = useLab.getState()
/** Opens the samples as evidence items with working copies and shows the first one, or `target`. */
function show(files, target = 'EV-001', focus = null) {
  const store = new EvidenceStore('test')
  const evidence = files.map((file, index) => {
    const id = `EV-00${index + 1}`, name = path.basename(file).replace(/\.gz$/, ''), bytes = sample(file)
    store.load({ id, name }, bytes); store.makeCopy(id)
    return { id, name, size: bytes.length, hasCopy: true }
  })
  const state = { ...createState(), store, vfs: createVfs(store) }
  act(() => useLab.setState({ ...initial, status: 'ready', manifest: { id: 'test', level: 'advanced' }, work: emptyState('test', 1), evidence, derived: [], view: null, call: async (op, args) => structuredClone(dispatch(state, op, args)) }))
  render(<LocaleProvider><MemoryRouter><ArtifactViewer target={target} focus={focus} /></MemoryRouter></LocaleProvider>)
}
const panel = () => screen.getByRole('tabpanel', { name: /./ })
async function tab(name) { fireEvent.click(await screen.findByRole('tab', { name, exact: true })) }
/** Waits for the texts and fails on any error banner. */
async function expectTexts(...texts) {
  await waitFor(() => { for (const text of texts) expect(panel().textContent).toMatch(text) }, { timeout: 8000 })
  expect(screen.queryAllByRole('alert').map(item => item.textContent)).toEqual([])
}

beforeEach(() => installMemoryStorage())
afterEach(() => { cleanup(); act(() => useLab.setState(initial, true)) })

describe('viewer tabs on sample evidence', () => {
  it('shows a memory image: machine, processes and one process in detail', async () => {
    show(['memory/ltg-ws07.mem.gz', 'memory/voltquest-ntkrnlmp.json'])
    await tab(VIEW_LABELS.processes)
    await expectTexts(/19041/, /lsass\.exe/i, /explorer\.exe/i)
  }, 20000)

  it('shows the starts of a serial log and calculates UTC times from one anchor line', async () => {
    show(['firmware/own-uart.log.gz'])
    await tab(VIEW_LABELS.serial)
    await expectTexts(/Starts of the device/, /POWERON/, /lines match/)
    const rows = () => within(panel()).getAllByRole('table').at(-1).querySelectorAll('tbody tr')
    const counted = [...rows()].find(row => row.children[2].textContent)
    fireEvent.change(screen.getByLabelText('Line'), { target: { value: counted.children[0].textContent.slice(1) } })
    fireEvent.change(screen.getByLabelText('True time of this line'), { target: { value: '2026-03-02T02:10:04Z' } })
    fireEvent.click(screen.getByRole('button', { name: 'Calculate times' }))
    await expectTexts(/is anchored at line/, /2026-03-02T02:10:04/)
    // An impossible time is refused with a reason, and the log stays visible.
    fireEvent.change(screen.getByLabelText('True time of this line'), { target: { value: 'yesterday' } })
    fireEvent.click(screen.getByRole('button', { name: 'Calculate times' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/needs a date, a time and a zone/)
    expect(panel().textContent).toMatch(/Starts of the device/)
  }, 20000)

  it('compares two application slots of one flash dump', async () => {
    show(['firmware/own-flash.bin.gz'], 'EV-001:/ota_1')
    await tab(VIEW_LABELS.firmware)
    fireEvent.change(await screen.findByLabelText('Other file'), { target: { value: 'EV-001' } })
    fireEvent.change(await screen.findByLabelText('Application in this dump'), { target: { value: 'EV-001:/ota_0' } })
    await expectTexts(/bytes differ/, /Version/, /Readable text only in A/, /SHA-256/)
  }, 20000)

  it('shows tables, deleted rows and the log of a database', async () => {
    show(['apps/kanal.db.gz', 'apps/kanal.db-wal.gz'])
    await tab(VIEW_LABELS.tables)
    await expectTexts(/messages/, /threads/)
  }, 20000)

  it('shows the route and the authentication results of a message', async () => {
    show(['mail/own.eml'])
    await tab(VIEW_LABELS.message)
    await expectTexts(/Received by/, /Authentication results/, /DKIM signatures/)
  }, 20000)

  it('shows the layers of a container image', async () => {
    show(['cloud/image.tar'])
    await tab(VIEW_LABELS.layers)
    await expectTexts(/Image configuration/, /Created/, /2026-04-01/)
  }, 20000)

  it('shows partitions, volumes and sectors of a disk', async () => {
    show(['disk/own-gpt.img.gz'])
    await tab(VIEW_LABELS.layout)
    await expectTexts(/GPT disk/, /Protective MBR/, /Backup GPT header/, /Basic data partition/, /has data/)
  }, 20000)

  it('shows the file system of an NTFS volume', async () => {
    show(['disk/own-ntfs.img.gz'])
    await tab(VIEW_LABELS.layout)
    await expectTexts(/NTFS volume/, /Clusters of 4096 bytes/, /Free, still listed by a deleted file/, /\$UsnJrnl/)
    fireEvent.click(screen.getByRole('button', { name: 'List files with data in their slack' }))
    await waitFor(() => expect(within(panel()).getAllByRole('table').length).toBeGreaterThan(1), { timeout: 4000 })
    expect(screen.queryAllByRole('alert')).toEqual([])
  }, 20000)

  it('shows packets, conversations and a stream of a capture', async () => {
    show(['network/web-transfer.pcapng'])
    await tab(VIEW_LABELS.packets)
    await expectTexts(/Packets: 95/, /3 dropped frames/, /GET \/plans\/week-10\.html/)
    for (const [name, text] of [['Conversations', /203\.0\.113\.20/], ['Protocols', /HTTP/], ['HTTP', /week-10\.html/]]) {
      fireEvent.click(within(panel()).getByRole('tab', { name }))
      await expectTexts(text)
    }
  }, 20000)

  it('shows keys and values of a registry hive', async () => {
    show(['windows/NTUSER.DAT.gz'])
    await tab(VIEW_LABELS.registry)
    await expectTexts(/CMI-CreateHive/, /2026-03-02 09:41:57 UTC/, /This key has no values/)
  }, 20000)

  it('shows the structure of a program without running it', async () => {
    show(['binaries/sync-agent.bin'])
    await tab(VIEW_LABELS.program)
    await expectTexts(/PE32\+/, /matches the calculated value/, /None of them decides whether the program is harmful/)
    for (const [name, text] of [['Sections', /\.text/], ['Imports and exports', /KERNEL32/i], ['Code', /0x140001000/]]) {
      fireEvent.click(within(panel()).getByRole('tab', { name }))
      await expectTexts(text)
    }
  }, 20000)

  it('shows what a sandbox recorded, and whether it is about the same program', async () => {
    show(['binaries/sync-agent-run.json', 'binaries/sync-agent-found.bin', 'binaries/sync-agent.bin'])
    await tab(VIEW_LABELS.program)
    await expectTexts(/simulated \(inetsim\)/, /No program was started/)
    for (const [name, text] of [['Processes', /child of the sample/], ['Events', /CurrentVersion\\Run\\SyncHelper/], ['Network and files', /updates\.kanigara\.example/], ['Signatures', /persistence_autorun/]]) {
      fireEvent.click(within(panel()).getByRole('tab', { name }))
      await expectTexts(text)
    }
    fireEvent.click(within(panel()).getByRole('tab', { name: 'Compare with a program' }))
    for (const [program, text] of [['EV-002', /the SHA-256 is equal/], ['EV-003', /the SHA-256 is different/]]) {
      fireEvent.change(await screen.findByLabelText('Program file'), { target: { value: program } })
      fireEvent.click(screen.getByRole('button', { name: 'Compare' }))
      await expectTexts(text)
    }
  }, 20000)

  it('verifies the hash inside a forensic image and maps its ranges', async () => {
    show(['images/own.E01'])
    await tab(VIEW_LABELS.image)
    await expectTexts(/Hash of the decoded disk/, /Where each range comes from/, /MD5/)
  }, 20000)
})
