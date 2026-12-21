/**
 * Page titles and descriptions for the academy hub and level pages, shared by the prerendered metadata
 * (vite-prerender.js) and the in-app title (ui/SeoManager.jsx). Descriptions repeat text the pages show,
 * so the locale files translate them once; cryptographyContent.test.js keeps them equal to the levels in
 * content/cryptography.json. Course pages take their title and summary from the content itself.
 */
export const CRYPTO_HUB_PAGE = {
  title: 'Learn Cryptography from Beginner to Expert — VoltQuest',
  description: 'Learn cryptography from modular arithmetic to post-quantum systems. Understand the mathematics, watch algorithms work step by step, implement them, attack weak designs, and build systems with standard libraries.',
}

export const CRYPTO_LEVEL_PAGES = {
  '/cryptography/beginner': {
    title: 'Beginner Cryptography — VoltQuest',
    description: 'Number representation, modular arithmetic, classical ciphers, frequency analysis, randomness and hashing.',
  },
  '/cryptography/intermediate': {
    title: 'Intermediate Cryptography — VoltQuest',
    description: 'AES, block cipher modes and AEAD, RSA, digital signatures, MACs and key derivation, key management and key exchange.',
  },
  '/cryptography/advanced': {
    title: 'Advanced Cryptography — VoltQuest',
    description: 'Elliptic curves, security games and proofs, zero knowledge, secret sharing, TLS 1.3, side channels and implementation review.',
  },
  '/cryptography/expert': {
    title: 'Expert Cryptography — VoltQuest',
    description: 'Post-quantum foundations, lattices, ML-KEM, ML-DSA and SLH-DSA, multi-party computation, homomorphic encryption, advanced constructions and formal verification.',
  },
}
