"""Academy-wide data for content/cryptography.json: levels, badges and the reference library.

Studios and tools live in the frontend registry (frontend/src/features/cryptography/lab/registry.js),
next to the code that implements them.
"""

TITLE = "Cryptography Engineering Academy"

LEVELS = [
    {
        "id": "beginner",
        "title": "Beginner",
        "theme": "Understand cryptography",
        "summary": "Number representation, modular arithmetic, classical ciphers, frequency analysis, randomness and hashing.",
        "objective": "Explain how encryption turns plaintext into ciphertext, why classical ciphers fail, and which mathematics modern cryptography builds on.",
        "completion": [
            "Pass all eight course exams, including the beginner capstone.",
            "Complete the eight applied challenges.",
            "Compute modular inverses, totients and modular powers by hand and with the workbench.",
        ],
    },
    {
        "id": "intermediate",
        "title": "Intermediate",
        "theme": "Implement cryptography",
        "summary": "AES, block cipher modes and AEAD, RSA, digital signatures, MACs and key derivation, key management and key exchange.",
        "objective": "Combine standard primitives through maintained libraries into authenticated, key-managed applications.",
        "completion": [
            "Pass all eight course exams, including the intermediate capstone.",
            "Build the secure messaging prototype and document what separates it from production security.",
            "Explain nonce, IV and key lifecycle requirements for every primitive you use.",
        ],
    },
    {
        "id": "advanced",
        "title": "Advanced",
        "theme": "Analyze cryptography",
        "summary": "Elliptic curves, security games and proofs, zero knowledge, secret sharing, TLS 1.3, side channels and implementation review.",
        "objective": "Reason about security definitions, protocol assumptions and implementation weaknesses.",
        "completion": [
            "Pass all eight course exams, including the advanced capstone.",
            "Deliver the secure document exchange design: architecture, threat model, design document, code, tests and limitations.",
        ],
    },
    {
        "id": "expert",
        "title": "Expert",
        "theme": "Research and engineer cryptographic systems",
        "summary": "Post-quantum foundations, lattices, ML-KEM, ML-DSA and SLH-DSA, multi-party computation, homomorphic encryption, advanced constructions and formal verification.",
        "objective": "Read current research and standards critically and plan reproducible cryptographic engineering work.",
        "completion": [
            "Pass all eight course exams, including the research capstone.",
            "Complete one capstone research project and assess it honestly against the rubric.",
        ],
    },
]

BADGES = [
    {"id": "cipher-apprentice", "title": "Cipher Apprentice", "description": "Completed the classical cipher courses.",
     "courses": ["crypto-classical-ciphers", "crypto-cryptanalysis-basics"]},
    {"id": "math-explorer", "title": "Math Explorer", "description": "Completed the mathematical foundations.",
     "courses": ["crypto-mathematics", "crypto-number-theory"]},
    {"id": "hash-guardian", "title": "Hash Guardian", "description": "Completed the hashing and message authentication courses.",
     "courses": ["crypto-hashing-introduction", "crypto-mac-kdf"]},
    {"id": "key-architect", "title": "Key Architect", "description": "Completed the public-key and key management courses.",
     "courses": ["crypto-public-key", "crypto-digital-signatures", "crypto-key-management"]},
    {"id": "protocol-engineer", "title": "Protocol Engineer", "description": "Completed the protocol courses.",
     "courses": ["crypto-protocols", "crypto-tls", "crypto-formal-verification"]},
    {"id": "security-analyst", "title": "Security Analyst", "description": "Completed the advanced security courses.",
     "courses": ["crypto-security-models", "crypto-side-channels", "crypto-implementation-security"]},
    {"id": "quantum-pathfinder", "title": "Quantum Pathfinder", "description": "Completed the post-quantum courses.",
     "courses": ["crypto-post-quantum", "crypto-lattice", "crypto-pqc-algorithms"]},
    {"id": "cryptography-researcher", "title": "Cryptography Researcher", "description": "Completed the expert research capstone.",
     "courses": ["crypto-expert-capstone"]},
]

LIBRARY = [
    {"title": "Cryptography Engineering (Ferguson, Schneier and Kohno)", "url": "https://www.schneier.com/books/cryptography_engineering/",
     "purpose": "Practical cryptographic engineering", "courses": ["crypto-symmetric-encryption", "crypto-key-management", "crypto-implementation-security"]},
    {"title": "Understanding Cryptography (Paar, Pelzl and Güneysu)", "url": "https://www.crypto-textbook.com/",
     "purpose": "Mathematical and theoretical foundations", "courses": ["crypto-mathematics", "crypto-number-theory", "crypto-public-key", "crypto-elliptic-curves"]},
    {"title": "Cryptography I (Dan Boneh, Stanford, on Coursera)", "url": "https://www.coursera.org/learn/crypto",
     "purpose": "Modern cryptographic fundamentals", "courses": ["crypto-encryption-modes", "crypto-mac-kdf", "crypto-security-models"]},
    {"title": "A Graduate Course in Applied Cryptography (Boneh and Shoup)", "url": "https://toc.cryptobook.us/",
     "purpose": "Advanced applied cryptography and security proofs", "courses": ["crypto-security-models", "crypto-zero-knowledge", "crypto-advanced-constructions"]},
    {"title": "NIST Cryptographic Standards and Guidelines", "url": "https://csrc.nist.gov/projects/cryptographic-standards-and-guidelines",
     "purpose": "Official specifications (FIPS and SP 800 series)", "courses": ["crypto-hashing-introduction", "crypto-symmetric-encryption", "crypto-key-management"]},
    {"title": "NIST Post-Quantum Cryptography project", "url": "https://csrc.nist.gov/projects/post-quantum-cryptography",
     "purpose": "FIPS 203, 204 and 205 and the transition to post-quantum algorithms", "courses": ["crypto-post-quantum", "crypto-pqc-algorithms"]},
    {"title": "RFC Editor", "url": "https://www.rfc-editor.org/",
     "purpose": "Protocol specifications (TLS 1.3, HKDF, X25519, EdDSA)", "courses": ["crypto-tls", "crypto-mac-kdf", "crypto-protocols"]},
    {"title": "CryptoHack", "url": "https://cryptohack.org/",
     "purpose": "Interactive cryptography challenges", "courses": ["crypto-classical-ciphers", "crypto-public-key", "crypto-elliptic-curves"]},
    {"title": "Project Wycheproof", "url": "https://github.com/C2SP/wycheproof",
     "purpose": "Test vectors that catch implementation mistakes", "courses": ["crypto-implementation-security", "crypto-digital-signatures"]},
    {"title": "Tamarin Prover", "url": "https://tamarin-prover.com/",
     "purpose": "Formal protocol verification", "courses": ["crypto-formal-verification"]},
    {"title": "ProVerif", "url": "https://bblanche.gitlabpages.inria.fr/proverif/",
     "purpose": "Cryptographic protocol analysis", "courses": ["crypto-formal-verification"]},
]
