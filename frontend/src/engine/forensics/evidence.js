/**
 * Evidence store (PRD §10.3). Originals are copied in on load and kept in private fields: no method returns
 * the original bytes or writes to them. Analysis reads the learner's working copy; files taken out of
 * evidence become derived artifacts with a parent reference, a method and their own SHA-256.
 */
import { FormatError } from './bytes.js'
import { digests, sha256Hex } from './hash.js'
import { LIMITS } from './limits.js'

export class EvidenceStore {
  #original = new Map()
  #working = new Map()
  #derived = new Map()

  constructor(caseId) { this.caseId = caseId }

  /** `item` is a manifest entry. Returns the public record; the bytes stay inside. */
  load(item, bytes) {
    if (this.#original.has(item.id)) throw new Error(`${item.id} is already loaded; original evidence cannot be replaced`)
    if (bytes.length > LIMITS.evidenceBytes) throw new FormatError(`${item.name} exceeds the ${LIMITS.evidenceBytes}-byte evidence limit`)
    const data = bytes.slice()
    this.#original.set(item.id, { item: Object.freeze({ ...item }), data })
    return this.describe(item.id)
  }

  #entry(id) {
    const entry = this.#original.get(id)
    if (!entry) throw new Error(`No evidence item ${id} in this case`)
    return entry
  }

  ids() { return [...this.#original.keys()] }
  item(id) { return this.#entry(id).item }
  describe(id) {
    const { item, data } = this.#entry(id)
    return { ...item, size: data.length, hasCopy: this.#working.has(id), modified: Boolean(this.#working.get(id)?.modified) }
  }

  /** Hashes the original again from its bytes and compares with the hash the examiner recorded. */
  verify(id) {
    const { item, data } = this.#entry(id)
    const actual = digests(data)
    return { id, target: 'original', ...actual, recorded: item.recordedSha256 ?? item.sha256, match: actual.sha256 === (item.recordedSha256 ?? item.sha256) }
  }

  /** A fresh working copy; replaces an earlier copy, never the original. */
  makeCopy(id) {
    const { data } = this.#entry(id)
    this.#working.set(id, { data: data.slice(), modified: false })
    return { id, sha256: sha256Hex(data), size: data.length }
  }
  hasCopy(id) { return this.#working.has(id) }
  verifyCopy(id) {
    const copy = this.#working.get(id)
    if (!copy) throw new Error(`${id} has no working copy`)
    const original = sha256Hex(this.#entry(id).data), actual = digests(copy.data)
    return { id, target: 'working copy', ...actual, recorded: original, match: actual.sha256 === original }
  }
  /** Overwrites bytes in the working copy only (used by the integrity exercises). */
  editCopy(id, offset, bytes) {
    const copy = this.#working.get(id)
    if (!copy) throw new Error(`${id} has no working copy`)
    if (offset < 0 || offset + bytes.length > copy.data.length) throw new FormatError('The edit is outside the file')
    copy.data.set(bytes, offset); copy.modified = true
    return this.verifyCopy(id)
  }

  /** Bytes for analysis: a working copy or a derived artifact. Callers inside the engine must not write to them. */
  bytes(id) {
    if (this.#derived.has(id)) return this.#derived.get(id).data
    this.#entry(id)
    const copy = this.#working.get(id)
    if (!copy) throw new Error(`Make a working copy of ${id} before analysing it. The original is never opened directly.`)
    return copy.data
  }

  addDerived({ parent, name, method, data }) {
    const sha256 = sha256Hex(data)
    for (const existing of this.#derived.values()) if (existing.record.parent === parent && existing.record.sha256 === sha256 && existing.record.method === method) return existing.record
    const id = `DV-${String(this.#derived.size + 1).padStart(3, '0')}`
    const record = Object.freeze({ id, parent, name, method, size: data.length, sha256 })
    this.#derived.set(id, { record, data: data.slice() })
    return record
  }
  derived() { return [...this.#derived.values()].map(entry => entry.record) }
  isDerived(id) { return this.#derived.has(id) }
}
