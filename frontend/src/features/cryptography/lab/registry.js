/**
 * The cryptography laboratory's studios and tools (docs/CRYPTOGRAPHY.md §6). This file is small and
 * eager; each studio's tools (parameters, run function, view) load on demand from studios/*.jsx so no
 * cryptographic code or library enters the initial bundle.
 */

export const STUDIOS = Object.freeze([
  { id: 'classical', letter: 'A', title: 'Classical Cipher Studio', summary: 'Substitution and transposition ciphers, encodings and the statistics that break them.' },
  { id: 'math', letter: 'B', title: 'Mathematical Workbench', summary: 'Number bases, modular arithmetic, primes, inverses, totients and randomness.' },
  { id: 'symmetric', letter: 'C', title: 'Symmetric Encryption Studio', summary: 'AES rounds, block cipher modes, AEAD, MACs, key derivation and key lifecycles.' },
  { id: 'publickey', letter: 'D', title: 'Public-Key Studio', summary: 'RSA, digital signatures and elliptic curves, from toy numbers to Web Crypto.' },
  { id: 'hashing', letter: 'E', title: 'Hashing Studio', summary: 'SHA-256 and SHA3-256 internals, avalanche, collisions, Merkle trees and commitments.' },
  { id: 'protocols', letter: 'F', title: 'Protocol Simulator', summary: 'Key exchange, attackers, secure messaging, security games, TLS 1.3, side channels and code review.' },
  { id: 'postquantum', letter: 'G', title: 'Post-Quantum Studio', summary: 'Quantum threat timing, lattices and LWE, and the ML-KEM, ML-DSA and SLH-DSA standards.' },
  { id: 'research', letter: 'H', title: 'Advanced Research Studio', summary: 'Zero knowledge, secret sharing, multi-party computation, homomorphic encryption and protocol analysis.' },
])

/** One tool per course, in course order. `labels` are the implementation labels of §9. */
export const TOOLS = Object.freeze([
  { id: 'compare', studio: 'classical', course: 'crypto-introduction', title: 'Encoding, encryption and hashing', labels: ['toy', 'standard'] },
  { id: 'workbench', studio: 'math', course: 'crypto-mathematics', title: 'Mathematical workbench', labels: ['toy'] },
  { id: 'ciphers', studio: 'classical', course: 'crypto-classical-ciphers', title: 'Classical cipher playground', labels: ['toy'] },
  { id: 'frequency', studio: 'classical', course: 'crypto-cryptanalysis-basics', title: 'Frequency analysis', labels: ['toy'] },
  { id: 'number-theory', studio: 'math', course: 'crypto-number-theory', title: 'Number theory explorer', labels: ['toy'] },
  { id: 'randomness', studio: 'math', course: 'crypto-randomness', title: 'Randomness lab', labels: ['toy', 'standard'] },
  { id: 'hashing', studio: 'hashing', course: 'crypto-hashing-introduction', title: 'Hash functions', labels: ['toy', 'standard'] },
  { id: 'toolkit', studio: 'classical', course: 'crypto-beginner-capstone', title: 'Beginner toolkit', labels: ['toy', 'standard'] },
  { id: 'aes', studio: 'symmetric', course: 'crypto-symmetric-encryption', title: 'AES round visualizer', labels: ['toy'] },
  { id: 'modes', studio: 'symmetric', course: 'crypto-encryption-modes', title: 'Block cipher modes', labels: ['toy', 'standard'] },
  { id: 'rsa', studio: 'publickey', course: 'crypto-public-key', title: 'RSA workbench', labels: ['toy', 'standard'] },
  { id: 'signatures', studio: 'publickey', course: 'crypto-digital-signatures', title: 'Digital signatures', labels: ['standard', 'toy'] },
  { id: 'mac-kdf', studio: 'symmetric', course: 'crypto-mac-kdf', title: 'MACs and key derivation', labels: ['toy', 'standard'] },
  { id: 'key-lifecycle', studio: 'symmetric', course: 'crypto-key-management', title: 'Key lifecycle simulator', labels: ['model'] },
  { id: 'key-exchange', studio: 'protocols', course: 'crypto-protocols', title: 'Diffie–Hellman and MITM', labels: ['toy', 'standard'] },
  { id: 'secure-messaging', studio: 'protocols', course: 'crypto-intermediate-capstone', title: 'Secure messaging prototype', labels: ['standard'] },
  { id: 'elliptic-curves', studio: 'publickey', course: 'crypto-elliptic-curves', title: 'Elliptic curves', labels: ['toy', 'standard'] },
  { id: 'security-games', studio: 'protocols', course: 'crypto-security-models', title: 'IND-CPA and IND-CCA games', labels: ['model'] },
  { id: 'zero-knowledge', studio: 'research', course: 'crypto-zero-knowledge', title: 'Schnorr identification', labels: ['toy'] },
  { id: 'secret-sharing', studio: 'research', course: 'crypto-secret-sharing', title: 'Shamir secret sharing', labels: ['toy'] },
  { id: 'tls', studio: 'protocols', course: 'crypto-tls', title: 'TLS 1.3 handshake', labels: ['model', 'toy'] },
  { id: 'side-channel', studio: 'protocols', course: 'crypto-side-channels', title: 'Side channels', labels: ['model'] },
  { id: 'code-review', studio: 'protocols', course: 'crypto-implementation-security', title: 'Cryptographic code review', labels: ['model'] },
  { id: 'document-exchange', studio: 'protocols', course: 'crypto-advanced-capstone', title: 'Secure document exchange', labels: ['standard'] },
  { id: 'pq-compare', studio: 'postquantum', course: 'crypto-post-quantum', title: 'Classical vs post-quantum', labels: ['model'] },
  { id: 'lattice', studio: 'postquantum', course: 'crypto-lattice', title: 'Lattices and LWE', labels: ['toy'] },
  { id: 'pqc-algorithms', studio: 'postquantum', course: 'crypto-pqc-algorithms', title: 'ML-KEM, ML-DSA and SLH-DSA', labels: ['standard'] },
  { id: 'mpc', studio: 'research', course: 'crypto-multiparty-computation', title: 'Secure multi-party computation', labels: ['toy'] },
  { id: 'homomorphic', studio: 'research', course: 'crypto-homomorphic', title: 'Homomorphic encryption', labels: ['toy', 'model'] },
  { id: 'constructions', studio: 'hashing', course: 'crypto-advanced-constructions', title: 'Merkle trees, commitments and OT', labels: ['toy'] },
  { id: 'protocol-analysis', studio: 'research', course: 'crypto-formal-verification', title: 'Protocol analysis', labels: ['model'] },
  { id: 'research', studio: 'research', course: 'crypto-expert-capstone', title: 'Research capstone planner', labels: ['model'] },
])

export const TOOL_BY_ID = Object.freeze(Object.fromEntries(TOOLS.map(tool => [tool.id, tool])))
export const TOOL_BY_COURSE = Object.freeze(Object.fromEntries(TOOLS.map(tool => [tool.course, tool])))

/** Implementation labels (docs/CRYPTOGRAPHY.md §9). */
export const LABELS = Object.freeze({
  toy: { title: 'Educational toy', detail: 'Teaching implementation with teaching parameters. Never use it, or its values, to protect real data.' },
  model: { title: 'Simplified model', detail: 'A simplified model of a system, attack or measurement; it explains behaviour but is not the real system.' },
  standard: { title: 'Standardized implementation', detail: 'A standardized algorithm run by Web Crypto or a maintained open-source library checked against published test vectors, with fresh keys that stay in this tab.' },
  production: { title: 'Production-oriented library', detail: 'Library code to run on your own machine; production use still needs review, key management and testing.' },
})

const LOADERS = {
  classical: () => import('./studios/classical.jsx'),
  math: () => import('./studios/math.jsx'),
  symmetric: () => import('./studios/symmetric.jsx'),
  publickey: () => import('./studios/publickey.jsx'),
  hashing: () => import('./studios/hashing.jsx'),
  protocols: () => import('./studios/protocols.jsx'),
  postquantum: () => import('./studios/postquantum.jsx'),
  research: () => import('./studios/research.jsx'),
}

/** Loads a tool's full definition ({ params, run, View?, explain, formulas?, actions? }). */
export async function loadTool(id) {
  const meta = TOOL_BY_ID[id]
  if (!meta) throw new Error(`Unknown cryptography tool ${id}.`)
  const studio = await LOADERS[meta.studio]()
  const tool = studio.TOOLS?.[id]
  if (!tool) throw new Error(`The ${meta.studio} studio does not define ${id}.`)
  return { ...meta, ...tool }
}
