/**
 * State of the open investigation. Evidence bytes stay in the worker; this store keeps the learner's own work (register,
 * bookmarks, timeline, answers, notes, report) and saves it in the browser after every change.
 */
import { create } from 'zustand'
import { appendCustody } from '../../../engine/forensics/custody.js'
import { emptyState, scoreCase, scoreLab } from '../../../engine/forensics/score.js'
import { evidenceOf, sameRef } from '../../../engine/forensics/refs.js'
import { readJson, writeJson } from '../../../lib/storage.js'
import { createClient } from './client.js'
import { fetchPack, loadManifest, loadTruth } from './packs.js'
import { resultKey, saveResult } from './results.js'

export const caseKey = id => `vq.forensics.case.${id}`
const INVESTIGATOR_KEY = 'vq.forensics.investigator'
const PASSIVE = /^(?:evidence\.|case\.|hash\.|time\.|records\.locate)/
export const TOOLS = ['register', 'timeline', 'hash', 'decode', 'notes', 'report']
/** Saved work is used only when it belongs to this case version; anything malformed starts clean. */
export function readWork(id, version) {
  const saved = readJson(caseKey(id)), empty = emptyState(id, version)
  if (!saved || saved.version !== 1 || saved.caseId !== id || saved.caseVersion !== version) return { ...empty, sources: null, recipes: [], mounts: [], checked: {} }
  const work = { ...empty, sources: null, recipes: [], mounts: [], checked: {}, ...saved }
  for (const [key, value] of Object.entries({ ...empty, recipes: [], mounts: [], checked: {} })) if (Array.isArray(value) !== Array.isArray(work[key]) || typeof value !== typeof work[key]) work[key] = value
  return work
}

let client = null
const now = () => new Date().toISOString()
let counter = 0
const newId = prefix => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}`

export const useLab = create((set, get) => {
  const change = patch => {
    const work = { ...get().work, ...(typeof patch === 'function' ? patch(get().work) : patch), updatedAt: now() }
    set({ work, storageFailed: !writeJson(caseKey(work.caseId), work) })
  }
  /** The access log keeps the first use of each operation per item, its count and the last time. */
  const log = (op, ref = null) => change(work => {
    const at = work.activity.findIndex(entry => entry.op === op && entry.ref === ref)
    if (at < 0) return { activity: [...work.activity, { op, ref, at: now(), count: 1 }] }
    return { activity: work.activity.map((entry, index) => index === at ? { ...entry, count: entry.count + 1, last: now() } : entry) }
  })
  const refresh = async () => {
    const list = await client.call('evidence.list')
    set({ evidence: list.original, derived: list.derived, revision: get().revision + 1 })
    // Scoring follows a derived item back to the evidence it came from.
    const origins = Object.fromEntries(list.derived.map(item => [item.id, { parent: item.parent, sha256: item.sha256 }]))
    if (JSON.stringify(origins) !== JSON.stringify(get().work.origins ?? {})) change({ origins })
  }

  return {
    status: 'idle', error: null, exercise: null, focus: null, view: null, side: 'case', revision: 0, manifest: null, truth: null, work: null, evidence: [], derived: [], tabs: [], active: 'register', storageFailed: false,
    investigator: readJson(INVESTIGATOR_KEY, '') || '',

    async open(id, exercise = null) {
      get().close()
      set({ status: 'loading', error: null, exercise })
      const session = createClient()
      client = session
      try {
        const [manifest, pack] = await Promise.all([loadManifest(id), fetchPack(id)])
        const evidence = await session.call('case.open', { manifest, pack }, [pack.buffer])
        if (client !== session) return
        const work = readWork(id, manifest.version)
        set({ manifest, evidence, work, exercise: manifest.exercises?.some(item => item.id === exercise) ? exercise : null, tabs: (work.tabs ?? []).filter(ref => typeof ref === 'string'), active: work.activeTab ?? 'register' })
        // Rebuild working copies and extracted files; the steps are deterministic, so ids and hashes are the same again.
        for (const ref of Object.keys(work.copies)) await session.call('evidence.copy', { ref })
        for (const recipe of work.recipes ?? []) await session.call(recipe.op, recipe.args).catch(() => {})
        if (client !== session) return
        await refresh()
        set({ status: 'ready' })
      } catch (error) { if (client === session) set({ status: 'error', error: error.message }) }
    },
    close() { client?.close(); client = null; set({ status: 'idle', manifest: null, truth: null, work: null, evidence: [], derived: [], tabs: [], error: null }) },
    setInvestigator(value) { set({ investigator: value }); writeJson(INVESTIGATOR_KEY, value) },

    /** Runs an engine operation. Reading evidence content is recorded in the access log. */
    async call(op, args = {}) {
      if (!client) throw new Error('Open a case first')
      const result = await client.call(op, args)
      if (!PASSIVE.test(op)) { for (const ref of args.refs ?? [args.ref ?? null]) log(op, ref) }
      return result
    },
    /** Extraction, recovery and carving create derived artifacts; the recipe recreates them after a reload. */
    async derive(op, args) {
      const result = await get().call(op, args)
      change(work => work.recipes.some(item => item.op === op && JSON.stringify(item.args) === JSON.stringify(args)) ? {} : { recipes: [...work.recipes, { op, args }] })
      await refresh()
      return result
    },

    // Evidence handling
    async verify(ref) {
      const result = await client.call('evidence.verify', { ref })
      const analysed = get().work.activity.some(entry => entry.ref && evidenceOf(entry.ref) === ref && !PASSIVE.test(entry.op))
      change(work => ({ verifications: { ...work.verifications, [ref]: { ...work.verifications[ref], [analysed ? 'after' : 'before']: { sha256: result.sha256, md5: result.md5, sha1: result.sha1, match: result.match, at: now() } } } }))
      log('evidence.verify', ref)
      return result
    },
    async copy(ref) {
      await client.call('evidence.copy', { ref })
      change(work => ({ copies: { ...work.copies, [ref]: now() } }))
      log('evidence.copy', ref); await refresh()
    },
    async editCopy(ref, offset, bytes) { const result = await client.call('evidence.editCopy', { ref, offset, bytes }); log('evidence.editCopy', ref); await refresh(); return result },
    setClock(ref, clock) { change(work => ({ clocks: { ...work.clocks, [ref]: clock } })); log('clock.set', ref) },
    stateIntegrity(ref, value) { change(work => ({ integrityStatement: { ...work.integrityStatement, [ref]: value } })) },
    noteMismatch(ref, text) { change(work => ({ mismatchNotes: { ...work.mismatchNotes, [ref]: text } })) },
    addCustody(entries) { change(work => { let custody = work.custody; for (const entry of entries) custody = appendCustody(custody, { time: now(), ...entry }); return { custody } }) },

    // Working material
    toggleBookmark(ref, label) { change(work => ({ bookmarks: work.bookmarks.some(item => sameRef(item.ref, ref)) ? work.bookmarks.filter(item => !sameRef(item.ref, ref)) : [...work.bookmarks, { ref, label, relevance: 'relevant', note: '', at: now() }] })) },
    updateBookmark(ref, patch) { change(work => ({ bookmarks: work.bookmarks.map(item => sameRef(item.ref, ref) ? { ...item, ...patch } : item) })) },
    toggleEvent(event) { change(work => { const same = item => sameRef(item.ref, event.ref) && item.ms === event.ms && item.text === event.text; return { timeline: work.timeline.some(same) ? work.timeline.filter(item => !same(item)) : [...work.timeline, { id: newId('e'), ref: event.ref, ms: event.ms, text: event.text, kind: event.kind ?? '', raw: event.raw ?? '' }].sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity)) } }) },
    updateEvent(id, patch) { change(work => ({ timeline: work.timeline.map(item => item.id === id ? { ...item, ...patch } : item) })) },
    setSources(sources) { change({ sources }) },
    addSource(ref) { change(work => ({ sources: [...new Set([...(work.sources ?? Object.keys(work.copies)), ref])] })) },
    addNote(note) { change(work => ({ notes: [...work.notes, { id: newId('n'), at: now(), kind: 'observation', ...note }] })) },
    removeNote(id) { change(work => ({ notes: work.notes.filter(item => item.id !== id) })) },
    saveFinding(finding) { change(work => ({ findings: finding.id ? work.findings.map(item => item.id === finding.id ? finding : item) : [...work.findings, { ...finding, id: newId('f'), caseId: work.caseId, createdAt: now() }] })) },
    removeFinding(id) { change(work => ({ findings: work.findings.filter(item => item.id !== id) })) },
    setClaim(id, patch) { change(work => ({ claims: { ...work.claims, [id]: { refs: [], ...work.claims[id], ...patch } } })) },
    setReport(id, value) { change(work => ({ report: { ...work.report, [id]: value } })) },
    setAnswer(id, value) { change(work => ({ answers: { ...work.answers, [id]: value } })) },
    showHint() { change(work => ({ hintsShown: (work.hintsShown ?? 0) + 1 })) },

    // Assessment
    async loadTruth() { const { manifest, truth } = get(); if (truth) return truth; const value = await loadTruth(manifest.id); set({ truth: value }); return value },
    async checkLab() {
      const truth = await get().loadTruth(), { manifest, work, exercise } = get()
      const result = scoreLab(truth, manifest, work, exercise)
      change({ checked: { ...work.checked, ...Object.fromEntries(result.results.map(item => [item.id, item.correct])) } })
      if (result.complete) saveResult(resultKey(manifest.id, exercise), { version: manifest.version, completed: true, best: 100, passed: true })
      return result
    },
    async submit() {
      const truth = await get().loadTruth(), { manifest, work } = get()
      const result = scoreCase(truth, manifest, work)
      change({ status: 'submitted', result, submittedAt: now(), attempts: (work.attempts ?? 0) + 1 })
      saveResult(manifest.id, { version: manifest.version, best: result.total, passed: result.passed, completed: true, review: result.review })
      return result
    },
    reopen() { change({ status: 'open' }) },
    async reset() { const { manifest, exercise } = get(); writeJson(caseKey(manifest.id), null); await get().open(manifest.id, exercise) },

    // Tabs
    show(tab) { set({ active: tab }); change({ activeTab: tab }) },
    /** `focus` is a record inside the artifact; `view` is the tab to show (viewers/registry.js). */
    openRef(ref, focus = null, view = null) { const tabs = get().tabs.includes(ref) ? get().tabs : [...get().tabs, ref].slice(-12); set({ tabs, active: ref, focus: focus && focus !== ref ? focus : null, view }); change({ tabs, activeTab: ref }) },
    /** Shows the contents of a container inside the evidence tree. */
    mount(ref) { change(work => ({ mounts: [...new Set([...work.mounts, ref])] })); set({ side: 'evidence' }) },
    unmount(ref) { change(work => ({ mounts: work.mounts.filter(item => item !== ref && !item.startsWith(`${ref}:`)) })) },
    closeRef(ref) { const tabs = get().tabs.filter(item => item !== ref), active = get().active === ref ? tabs.at(-1) ?? 'register' : get().active; set({ tabs, active }); change({ tabs, activeTab: active }) },
  }
})
