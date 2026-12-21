// Guided mode: the RFC 9162 Merkle Tree Hash. Input parsing, SHA-256 and the leaf case are done;
// complete the interior-node case.
async function merkleRoot(leaves) {
  if (!Array.isArray(leaves)) return null
  const entries = []
  for (const hex of leaves) {
    if (typeof hex !== 'string' || hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) return null
    const bytes = new Uint8Array(hex.length / 2)
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16)
    entries.push(bytes)
  }

  // sha256(a, b, …) hashes the concatenation of its Uint8Array arguments
  const sha256 = async (...parts) => {
    const joined = new Uint8Array(parts.reduce((total, part) => total + part.length, 0))
    let offset = 0
    for (const part of parts) {
      joined.set(part, offset)
      offset += part.length
    }
    return new Uint8Array(await crypto.subtle.digest('SHA-256', joined))
  }

  const treeHash = async items => {
    if (items.length === 0) return sha256()                          // MTH({}) = SHA-256()
    if (items.length === 1) return sha256(Uint8Array.of(0), items[0]) // leaf = SHA-256(0x00 ‖ data)
    // TODO 1: let k be the largest power of two smaller than items.length (5 entries → k = 4).
    // TODO 2: hash the first k entries and the remaining entries recursively.
    // TODO 3: return SHA-256(0x01 ‖ left ‖ right), that is sha256(Uint8Array.of(1), left, right).
    return new Uint8Array(32)
  }

  const root = await treeHash(entries)
  return Array.from(root, byte => byte.toString(16).padStart(2, '0')).join('')
}
