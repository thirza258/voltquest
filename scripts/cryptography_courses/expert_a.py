"""Cryptography Engineering Academy, expert level, first half: courses 25-28 (docs/CRYPTOGRAPHY.md §5).

Every number in an example was computed with Python or Node 25 (OpenSSL 3.6) and pyca/cryptography 50;
lesson checks repeat the values that the §7.2 check functions can recompute.
"""


def _q(qid, lesson, prompt, options, answer, explanation):
    """A question in the §4.1 shape: four options a-d, one answer, an explanation and its lesson."""
    return {
        "id": qid,
        "prompt": prompt,
        "options": [{"id": key, "text": text} for key, text in zip("abcd", options)],
        "answerId": answer,
        "explanation": explanation,
        "lessonId": lesson,
    }


# ---------------------------------------------------------------------------------------------------
# Course 25 — Post-Quantum Cryptography Foundations
# ---------------------------------------------------------------------------------------------------
PQ = "crypto-post-quantum"

POST_QUANTUM = {
    "id": PQ,
    "version": 1,
    "order": 25,
    "level": "expert",
    "category": "post-quantum",
    "title": "Post-Quantum Cryptography Foundations",
    "summary": "Why a large quantum computer would break RSA and elliptic-curve cryptography but only "
               "weaken AES, how Mosca's inequality measures urgency, and how NIST's post-quantum "
               "standards and 2030/2035 dates shape a migration plan.",
    "difficulty": "Advanced",
    "minutes": 90,
    "prerequisites": ["crypto-public-key", "crypto-elliptic-curves"],
    "objectives": [
        "Explain the harvest-now-decrypt-later threat and apply Mosca's inequality x + y > z to an inventory",
        "Describe how Shor's algorithm reduces factoring and discrete logarithms to period finding",
        "Estimate what Grover's algorithm does to symmetric key search, including its parallelization limits",
        "Compare classical and post-quantum algorithms by hard problem, role (KEM or signature) and size",
        "Plan a migration with an inventory, crypto-agility, hybrids and the NIST IR 8547 transition dates",
    ],
    "lessons": [
        {
            "id": PQ + "-1",
            "title": "Quantum computers and harvest now, decrypt later",
            "paragraphs": [
                "A quantum computer stores information in qubits and computes by making the amplitudes of "
                "wrong answers cancel while the amplitudes of right answers add up. It does not simply try "
                "every key at once: a measurement returns one outcome, so an algorithm is only useful when "
                "interference concentrates probability on the answer. The machine that matters for "
                "cryptography is a cryptanalytically relevant quantum computer (CRQC): a fault-tolerant "
                "computer that can run Shor's algorithm on 2048-bit RSA or 256-bit elliptic-curve keys. "
                "Fault tolerance is the hard part. Physical qubits are noisy, so error-correcting codes such "
                "as the surface code combine many physical qubits into one reliable logical qubit. Nobody has "
                "built a CRQC yet, and nobody knows when one will exist.",
                "The danger starts before that day. In a harvest-now-decrypt-later attack, an adversary "
                "records encrypted traffic today, including the key exchange, and stores it. When a CRQC "
                "becomes available, the adversary breaks the recorded RSA or Diffie-Hellman key "
                "establishment, recovers the session keys and reads the data. Anything whose confidentiality "
                "must outlast the arrival of a CRQC is therefore exposed now. Signatures are different: a "
                "signature forged in the future cannot change a verification that already happened. NIST IR "
                "8547 still calls the signature transition urgent, because trust anchors such as firmware "
                "roots, certificate hierarchies and signed archives live for decades and take years to "
                "replace.",
                "Michele Mosca turned this into a planning rule. Let x be the number of years the data must "
                "stay confidential, y the number of years the migration will take, and z the number of years "
                "until a CRQC exists. If x + y > z, data that is still protected by quantum-vulnerable key "
                "establishment near the end of the migration will still be sensitive when the CRQC arrives, "
                "so the organization is already late. The weak input is z. It is an estimate with a wide "
                "range, not a date, so a responsible plan tests the verdict with a pessimistic z as well as a "
                "central one, and acts on the systems that fail either test.",
            ],
            "example": "Mosca's inequality: the data is at risk if x + y > z\n"
                       "x = 10 years  (medical records must stay confidential)\n"
                       "y = 5 years   (time to migrate every system)\n"
                       "z = 12 years  (planning estimate for a CRQC)\n"
                       "x + y = 15 > 12  -> at risk, by 3 years\n"
                       "A record encrypted in year 4 of the migration must stay secret until year 14,\n"
                       "two years after the assumed CRQC in year 12. Every record still encrypted with\n"
                       "quantum-vulnerable key exchange after year z - x = 2 is exposed.",
            "pitfall": "Treating z as a known date. Estimates of when a CRQC will exist vary widely; a single "
                       "optimistic guess hides the risk. Test the plan with a pessimistic z and remember that "
                       "traffic recorded today is already counted in x.",
            "question": _q(
                PQ + "-1-q", PQ + "-1",
                "A fictional insurer keeps claim files confidential for 20 years (x). Migrating every system "
                "will take 6 years (y). Its risk team assumes a CRQC in 15 years (z). What does Mosca's "
                "inequality say?",
                [
                    "No risk: the files expire after 20 years, which is later than the threat, so nothing changes",
                    "At risk: x + y = 26 > 15, so files protected by quantum-vulnerable key exchange during the "
                    "migration will still be sensitive when the CRQC arrives",
                    "No risk until year 15, so the migration can safely start in year 9",
                    "At risk only if the files are stored with AES-128 instead of AES-256",
                ],
                "b",
                "x + y = 20 + 6 = 26 exceeds z = 15, so the insurer is already late. Even files recorded today "
                "(x = 20 > 15) outlive the assumed threat. The symmetric cipher of the stored files is not the "
                "issue; the quantum-vulnerable key establishment is.",
            ),
        },
        {
            "id": PQ + "-2",
            "title": "Shor's algorithm and public-key cryptography",
            "paragraphs": [
                "Peter Shor showed in 1994 that a fault-tolerant quantum computer can factor integers and "
                "compute discrete logarithms in polynomial time. The core is order finding. Pick a random a "
                "with gcd(a, N) = 1 and find its order r, the smallest r > 0 with aʳ ≡ 1 (mod N). The "
                "sequence a¹, a², a³, … mod N repeats with period r, and the quantum Fourier transform "
                "extracts that period from a superposition of all exponents. The rest is classical: if r is "
                "even and a^(r/2) is not ≡ −1 (mod N), then gcd(a^(r/2) − 1, N) and gcd(a^(r/2) + 1, N) are "
                "proper factors of N. A random a works with probability at least one half, so a few attempts "
                "suffice.",
                "The same period-finding idea solves discrete logarithms in any group that can be computed "
                "efficiently, including the multiplicative groups used by finite-field Diffie-Hellman and the "
                "elliptic-curve groups used by ECDH, ECDSA and EdDSA. That is why every public-key algorithm "
                "in today's widely deployed standards falls together: RSA encryption, RSA signatures, DH, "
                "ECDH, ECDSA and EdDSA. Larger keys are not a remedy. The quantum cost grows only "
                "polynomially with the key size, roughly with the cube of the bit length for RSA, so RSA-4096 "
                "raises the price of an attack but does not move it out of reach. Elliptic-curve keys work "
                "with much smaller numbers, so published estimates expect them to need fewer logical qubits "
                "than RSA keys of similar classical strength.",
                "How large must the machine be? Estimates come from compiling the algorithm into "
                "error-corrected circuits under explicit hardware assumptions. A 2019 estimate needed about "
                "20 million noisy qubits for eight hours to factor RSA-2048. In 2025 Craig Gidney estimated "
                "fewer than one million noisy qubits running for less than a week, assuming a 0.1% gate error "
                "rate, a 1 µs surface-code cycle, a 10 µs control reaction time and nearest-neighbour "
                "connectivity on a square grid. Read such numbers as engineering estimates under stated "
                "assumptions, not as forecasts of a date. They also show a trend that planners should take "
                "seriously: better algorithms and error correction have repeatedly lowered the estimate.",
            ],
            "example": "Toy order finding for N = 91 with a = 3 (classical brute force stands in for the quantum step)\n"
                       "3^1 = 3, 3^2 = 9, 3^3 = 27, 3^4 = 81, 3^5 = 243 = 2 × 91 + 61, 3^6 = 3 × 61 = 183 = 2 × 91 + 1\n"
                       "3^6 mod 91 = 1          -> order r = 6, which is even\n"
                       "3^3 mod 91 = 27         -> 27 is not 90 (that is, not −1 mod 91)\n"
                       "gcd(27 − 1, 91) = gcd(26, 91) = 13\n"
                       "gcd(27 + 1, 91) = gcd(28, 91) = 7\n"
                       "91 = 7 × 13",
            "pitfall": "Assuming that a longer RSA or elliptic-curve key restores safety. Shor's cost grows only "
                       "polynomially with the key size, so a bigger key changes the price of an attack, not its "
                       "feasibility; the fix is a different hard problem.",
            "question": _q(
                PQ + "-2-q", PQ + "-2",
                "Why does Shor's algorithm break both RSA and ECDH, while AES only loses part of its margin?",
                [
                    "RSA and ECDH rest on factoring and discrete logarithms, whose hidden periodic structure "
                    "quantum period finding exposes; recovering an AES key is unstructured search",
                    "A quantum computer tries every RSA and ECDH key at once, but AES keys are too long to fit in "
                    "its memory",
                    "RSA and ECDH use random padding that a quantum computer can predict",
                    "AES uses 256-bit blocks, which are larger than any quantum register",
                ],
                "a",
                "Shor's algorithm needs structure: the period of aˣ mod N or of a group exponentiation. AES "
                "offers no such structure, so the best known quantum attack is Grover's generic search with its "
                "square-root speed-up. Quantum computers do not try all keys at once, and AES has 128-bit blocks.",
            ),
            "checks": [
                {"fn": "math.modPow", "args": ["3", "6", "91"], "expect": "1"},
                {"fn": "math.modPow", "args": ["3", "3", "91"], "expect": "27"},
                {"fn": "math.gcd", "args": ["26", "91"], "expect": "13"},
                {"fn": "math.gcd", "args": ["28", "91"], "expect": "7"},
                {"fn": "math.factorize", "args": ["91"], "expect": "7 × 13"},
            ],
        },
        {
            "id": PQ + "-3",
            "title": "Grover's algorithm and symmetric security",
            "paragraphs": [
                "Lov Grover's algorithm searches an unstructured space of N candidates with about (π/4)·√N "
                "evaluations of a test circuit, where a classical search needs N/2 on average. For a k-bit key "
                "the test is \"does this key decrypt the known plaintext correctly\", so the work drops from "
                "about 2ᵏ to about 2^(k/2) iterations. The speed-up is quadratic, not exponential, and it is "
                "optimal: no quantum algorithm can search a black box with fewer than order √N queries. "
                "Hash functions are affected in a similar way: Grover finds a preimage of an n-bit hash in about "
                "2^(n/2) steps, while quantum collision search offers little or no practical gain over classical "
                "parallel collision search once memory and communication costs are counted.",
                "The headline \"AES-128 drops to 64-bit security\" is misleading. Each Grover iteration runs "
                "the whole AES circuit reversibly on error-corrected logical qubits, which is many orders of "
                "magnitude slower than a classical AES evaluation, and the iterations must run one after "
                "another. NIST's post-quantum call therefore priced AES-128 key search at 2^170/MAXDEPTH "
                "quantum gates or 2^143 classical gates, where MAXDEPTH, the longest serial computation an "
                "attacker can run, is plausibly between 2^40 and 2^96. NIST uses this as security category 1, "
                "and NIST IR 8547 states that approved symmetric primitives with at least 128 bits of classical "
                "security are believed to meet category 1.",
                "Parallel hardware helps Grover much less than it helps classical search. If the key space is "
                "split over S machines, each machine searches N/S keys and needs about √(N/S) iterations, so "
                "the total work grows to about √(N·S). Halving the running time requires four times as many "
                "machines. A depth limit therefore forces the attacker into a far more expensive attack. AES-256 "
                "needs about 2^128 iterations even with unlimited time, and it also covers attacks that target "
                "one key among many, which is why long-lived data and systems that are hard to update often "
                "choose AES-256. The 112-bit symmetric algorithms that NIST still lists will be disallowed in "
                "2030 for classical reasons.",
            ],
            "example": "Key search on AES-128 (N = 2^128 keys)\n"
                       "classical:  about N/2 = 2^127 trial encryptions on average\n"
                       "Grover:     about (π/4)·√N = (π/4)·2^64 ≈ 1.45 × 10^19 sequential iterations\n"
                       "Depth limit: each Grover instance may run at most 2^40 iterations\n"
                       "  each instance searches N/S keys:  √(2^128 / S) = 2^40  ->  S = 2^48 instances\n"
                       "  total iterations: S × 2^40 = 2^88   (not 2^64)\n"
                       "AES-256: about √(2^256) = 2^128 iterations even with no depth limit",
            "pitfall": "Halving every key length \"because of Grover\" and treating AES-128 like a broken 64-bit "
                       "cipher. Grover's iterations are sequential and parallelize poorly; NIST still places "
                       "AES-128 in security category 1.",
            "question": _q(
                PQ + "-3-q", PQ + "-3",
                "An attacker must finish an AES-128 key search within a fixed depth budget, so the search is "
                "split across S parallel Grover instances. How does the total number of Grover iterations "
                "change as S grows?",
                [
                    "It stays at about 2^64, because each instance runs 2^64 / S iterations",
                    "It falls to about 2^64 / √S",
                    "It grows to about √(2^128 · S), because each instance still needs about √(2^128 / S) iterations",
                    "It grows to about 2^128 / S, the same as classical search",
                ],
                "c",
                "Each instance searches 2^128 / S keys and needs the square root of that many iterations. "
                "Multiplying by S instances gives √(2^128 · S), which grows with S. Grover's speed-up shrinks "
                "when the work is parallelized, unlike classical search, whose total work stays the same.",
            ),
        },
        {
            "id": PQ + "-4",
            "title": "Post-quantum design principles and migration",
            "paragraphs": [
                "Post-quantum algorithms run on ordinary computers and rest on problems for which no efficient "
                "quantum algorithm is known. Lattice problems underlie ML-KEM (FIPS 203) and ML-DSA (FIPS 204). "
                "Hash functions alone underlie SLH-DSA (FIPS 205) and the stateful LMS and XMSS schemes of "
                "SP 800-208. Error-correcting codes underlie HQC, which NIST selected in March 2025 as a second "
                "KEM; its standard is still under development, as is FN-DSA, a lattice signature derived from "
                "Falcon. \"No efficient quantum algorithm is known\" is a belief, not a proof. Two candidates "
                "from the NIST process, the isogeny KEM SIKE and the multivariate signature Rainbow, were broken "
                "in 2022 by classical attacks, which is why designers value diverse assumptions, conservative "
                "parameters and the ability to change algorithms.",
                "The algorithms split by role. A key-encapsulation mechanism (KEM) replaces RSA key transport and "
                "ephemeral (EC)DH: the sender encapsulates a fresh shared secret to the receiver's public key "
                "and sends a ciphertext. A KEM is not a drop-in Diffie-Hellman; it has no static-static, "
                "non-interactive mode. Signatures (ML-DSA, SLH-DSA) replace RSA, ECDSA and EdDSA signatures. Sizes "
                "change the engineering: an ML-KEM-768 encapsulation key and ciphertext together take 2272 bytes "
                "against 64 for X25519, and an ML-DSA-65 public key plus signature take 5261 bytes against 96 for "
                "Ed25519. Certificates, handshakes, packet sizes, smart cards and constrained radios all feel "
                "this.",
                "A migration starts with an inventory: every protocol, certificate, library, hardware module "
                "and vendor product that uses public-key cryptography, with the data it protects. Mosca's "
                "inequality orders the work; key establishment for long-lived data comes first because of "
                "harvest now, decrypt later. Crypto-agility makes the change repeatable: algorithm identifiers "
                "and negotiation, sizes that are not hard-coded, and configuration instead of code. Hybrids such "
                "as X25519MLKEM768 in TLS 1.3 (RFC 10024) combine a classical and a post-quantum secret so the "
                "result holds if either part holds; SP 800-227 describes approved key combiners. NIST IR 8547 "
                "(final, October 2026) deprecates quantum-vulnerable public-key algorithms after 2030, "
                "disallows them after 2035 and recommends ML-KEM-768 as the default parameter set.",
            ],
            "example": "Bytes on the wire\n"
                       "Key establishment      public key   ciphertext or key share\n"
                       "X25519                 32           32\n"
                       "ML-KEM-768             1184         1088\n"
                       "Signature              public key   signature\n"
                       "Ed25519                32           64\n"
                       "ML-DSA-65              1952         3309\n"
                       "SLH-DSA-SHA2-128f      32           17088\n"
                       "NIST IR 8547 (final, October 2026): RSA, ECDSA, EdDSA, DH, ECDH, MQV\n"
                       "  -> deprecated after 2030, disallowed after 2035",
            "pitfall": "Swapping algorithm names without crypto-agility. Hard-coded buffer sizes, certificate "
                       "fields, database columns and packet limits break when a 32-byte key share becomes a "
                       "1184-byte one; test the whole path, not only the library call.",
            "question": _q(
                PQ + "-4-q", PQ + "-4",
                "Which statement about a KEM such as ML-KEM is correct?",
                [
                    "It signs the handshake transcript, so it replaces ECDSA in certificates",
                    "It is a drop-in replacement for static-static Diffie-Hellman, where both parties only publish "
                    "long-term public keys",
                    "It is used for bulk data encryption instead of AES-GCM",
                    "One party encapsulates a fresh shared secret to the other party's public key; it replaces RSA "
                    "key transport and ephemeral (EC)DH",
                ],
                "d",
                "A KEM has three algorithms: key generation, encapsulation (public key in, ciphertext and shared "
                "secret out) and decapsulation. It establishes keys; it does not sign, and it has no "
                "non-interactive static-static mode. The shared secret then keys a symmetric AEAD such as AES-GCM.",
            ),
            "checks": [
                {"fn": "pqc.size", "args": ["ML-KEM-768", "publicKey"], "expect": "1184"},
                {"fn": "pqc.size", "args": ["ML-KEM-768", "ciphertext"], "expect": "1088"},
                {"fn": "pqc.size", "args": ["ML-DSA-65", "publicKey"], "expect": "1952"},
                {"fn": "pqc.size", "args": ["ML-DSA-65", "signature"], "expect": "3309"},
                {"fn": "pqc.size", "args": ["SLH-DSA-SHA2-128f", "signature"], "expect": "17088"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Mosca's inequality",
            "equation": "x + y > z  ⇒  data protected today by quantum-vulnerable key establishment is at risk",
            "symbols": "x: years the data must stay confidential (shelf life); y: years needed to migrate; "
                       "z: years until a cryptanalytically relevant quantum computer exists",
            "assumptions": "z is an uncertain planning estimate, not a known date; x counts from the moment the "
                           "data is encrypted, so traffic recorded today is included",
            "example": "x = 10, y = 5, z = 12: 10 + 5 = 15 > 12, at risk by 3 years; everything still "
                       "encrypted with quantum-vulnerable key exchange after year z − x = 2 is exposed",
        },
        {
            "title": "Grover search cost and its parallel penalty",
            "equation": "iterations ≈ (π/4)·√N; with S parallel instances, each runs ≈ (π/4)·√(N/S) and the total is ≈ (π/4)·√(N·S)",
            "symbols": "N: number of candidate keys; S: number of parallel Grover instances",
            "assumptions": "black-box search for one correct key; iterations run sequentially, each one "
                           "evaluating the cipher in a reversible, error-corrected circuit",
            "example": "N = 2^128 and a limit of 2^40 iterations per instance: S = 2^128 / 2^80 = 2^48 "
                       "instances and about 2^88 iterations in total (ignoring the π/4 factor)",
        },
        {
            "title": "Factoring from the order (Shor's classical post-processing)",
            "equation": "aʳ ≡ 1 (mod N), r even, a^(r/2) ≢ −1 (mod N)  ⇒  gcd(a^(r/2) ± 1, N) are proper factors of N",
            "symbols": "N: the number to factor; a: random base with gcd(a, N) = 1; r: the order of a modulo N",
            "assumptions": "the quantum computer supplies r; the gcd steps are classical; a random a satisfies "
                           "the conditions with probability at least 1/2 when N has two distinct odd prime factors",
            "example": "N = 91, a = 3: r = 6, 3^3 mod 91 = 27, gcd(26, 91) = 13 and gcd(28, 91) = 7",
        },
    ],
    "lab": {
        "tool": "pq-compare",
        "preset": {"view": "mosca", "family": "kem", "shelfLife": 10, "migrationYears": 5, "threatYears": 12},
        "title": "Classical vs post-quantum: sizes, threats and timing",
        "brief": "Test Mosca's inequality with your own shelf life, migration time and threat estimate, compare "
                 "classical and post-quantum key, ciphertext and signature sizes, and see which algorithms "
                 "Shor's algorithm breaks and which only lose margin to Grover's algorithm.",
    },
    "steps": [
        "Open the **Migration timing** tab with the preset: **Data shelf life x (years)** 10, **Migration time "
        "y (years)** 5 and **Years until a quantum threat z** 12. Press **Run** and read the verdict for "
        "x + y = 15 against z = 12.",
        "Change **Data shelf life x (years)** to 5 and press **Run** again. Now x + y = 10 is not greater than "
        "12, so the inequality no longer flags the data; note that the margin is only two years.",
        "Press **Compare** to pin the current run, set **Years until a quantum threat z** to 8, a pessimistic "
        "estimate, and press **Run**. Read the two verdicts side by side and write down how sensitive the result "
        "is to z.",
        "Open the **Sizes** tab, set **Family** to KEM and compare the classical rows with ML-KEM-512, "
        "ML-KEM-768 and ML-KEM-1024 (public key and ciphertext bytes).",
        "Set **Family** to signatures and compare the classical signatures with ML-DSA and SLH-DSA. Note which "
        "size grows most for SLH-DSA and which for ML-DSA.",
        "Open the **Quantum threats** tab and list the algorithms that Shor's algorithm breaks and those that "
        "only lose margin to Grover's algorithm; press **Explain** to read the reasoning.",
    ],
    "expected": "With the preset (x = 10, y = 5, z = 12) the Migration timing tab reports the data as at risk, "
                "because x + y = 15 > 12; with x = 5 it is not flagged (10 is not greater than 12). The Sizes tab "
                "shows ML-KEM-768 with a 1184-byte public key and a 1088-byte ciphertext, far larger than an "
                "X25519 key share of 32 bytes, and SLH-DSA-SHA2-128f with a 32-byte public key but a 17088-byte "
                "signature.",
    "challenge": {
        "task": "Prepare a post-quantum migration analysis for Harbor Ledger, a fictional regional bank. Its "
                "inventory: online banking over TLS (ECDHE key exchange, RSA certificates), a site-to-site VPN "
                "between branches (Diffie-Hellman), customer records archived for 25 years under RSA-OAEP key "
                "transport, firmware signing for cash machines that stay in service for 15 years (ECDSA), "
                "internal service tokens (HMAC-SHA-256) and backups encrypted with AES-256-GCM. Classify each "
                "item, apply Mosca's inequality with your own estimates, and propose an ordered plan that meets "
                "the NIST IR 8547 dates.",
        "acceptance": [
            "An inventory table with system, algorithm, purpose (key establishment, signature or symmetric), "
            "data shelf life x and migration time y.",
            "A Mosca verdict for every quantum-vulnerable item with a stated z, plus a second verdict for a "
            "pessimistic z.",
            "HMAC-SHA-256 and AES-256-GCM correctly marked as not broken by Shor's algorithm, with a note on "
            "their Grover margin.",
            "Key establishment for the 25-year archive and for TLS scheduled first (harvest now, decrypt later), "
            "naming ML-KEM-768 or the X25519MLKEM768 hybrid.",
            "A firmware-signing plan for devices whose verification code is hard to update, choosing ML-DSA, "
            "SLH-DSA or LMS/XMSS with a reason.",
            "Completion before quantum-vulnerable algorithms are disallowed after 2035, with the crypto-agility "
            "work listed (sizes, protocol fields, vendor support, testing).",
        ],
    },
    "practice": [
        _q(
            PQ + "-p1", PQ + "-1",
            "Why are digital signatures less exposed to harvest-now-decrypt-later than key establishment?",
            [
                "Signatures use hash functions, which quantum computers cannot attack",
                "Signatures are deleted after verification, so there is nothing to record",
                "A signature forged after a CRQC exists cannot change a verification that already happened, "
                "while recorded key exchanges can be broken later to read old traffic",
                "Signature algorithms already rely on post-quantum hard problems",
            ],
            "c",
            "Harvest now, decrypt later targets confidentiality: recorded ciphertext stays useful to an attacker "
            "for years. A signature only has to resist forgery while it is being relied on. Long-lived trust "
            "anchors still need early migration because replacing them takes years.",
        ),
        _q(
            PQ + "-p2", PQ + "-3",
            "NIST's post-quantum security category 1 is defined by which reference attack?",
            [
                "Collision search on SHA-256",
                "Key search on a block cipher with a 128-bit key, such as AES-128",
                "Factoring a 3072-bit RSA modulus",
                "Key search on AES-256",
            ],
            "b",
            "Category 1 is key search on AES-128; category 2 is collision search on SHA-256, category 3 is key "
            "search on AES-192, category 4 is collision search on SHA3-384 and category 5 is key search on "
            "AES-256. RSA is not a reference because Shor's algorithm breaks it.",
        ),
        _q(
            PQ + "-p3", PQ + "-2",
            "Order finding for N = 91 with a = 3 gives r = 6. Which computation reveals the factors?",
            [
                "gcd(3^6 − 1, 91), because 3^6 ≡ 1 (mod 91)",
                "gcd(6, 91), because the order divides N",
                "3^6 mod 91 = 1, so 1 is a factor and 91 is prime",
                "gcd(3^3 − 1, 91) = 13 and gcd(3^3 + 1, 91) = 7, because r is even and 3^3 ≢ −1 (mod 91)",
            ],
            "d",
            "With r even, 91 divides (3^3 − 1)(3^3 + 1) = 26 × 28 but neither factor alone, so each gcd extracts "
            "a proper factor: 13 and 7. gcd(3^6 − 1, 91) = 91 is trivial because 3^6 − 1 is a multiple of 91.",
        ),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            _q(
                PQ + "-e1", PQ + "-4",
                "Under NIST IR 8547 (final, October 2026), what happens to RSA and ECDSA signatures and to ECDH "
                "key establishment?",
                [
                    "They are disallowed immediately for all new systems",
                    "They remain acceptable indefinitely if RSA keys are at least 3072 bits",
                    "They are deprecated after 2030 and disallowed after 2035",
                    "They are deprecated after 2035 and disallowed after 2040",
                ],
                "c",
                "IR 8547 deprecates all quantum-vulnerable public-key algorithms after 2030 and disallows them "
                "under NIST standards after 2035, whatever their classical strength. Application guidance may "
                "require earlier moves, especially for key establishment.",
            ),
            _q(
                PQ + "-e2", PQ + "-4",
                "Why do many TLS 1.3 deployments negotiate the hybrid X25519MLKEM768 instead of ML-KEM-768 alone "
                "during the transition?",
                [
                    "The combined secret stays secure if either X25519 or ML-KEM-768 remains unbroken, hedging "
                    "against flaws in the newer algorithm or its implementations",
                    "ML-KEM-768 cannot run without X25519 because it has no public key of its own",
                    "The hybrid key share is smaller than an X25519 key share",
                    "The hybrid also makes the server's certificate signature quantum-resistant",
                ],
                "a",
                "A hybrid feeds both shared secrets into the key schedule, so an attacker must break both. It "
                "costs more bytes (1216 in the client share), and it does nothing for authentication, which "
                "still depends on the certificate's signature algorithm.",
            ),
            _q(
                PQ + "-e3", PQ + "-3",
                "Which change gives the clearest extra margin against quantum key search for data that must stay "
                "confidential for decades?",
                [
                    "Switching from AES-GCM to AES-CBC",
                    "Moving bulk encryption from AES-128 to AES-256",
                    "Doubling the RSA modulus that transports the AES key",
                    "Shortening the GCM nonce from 96 to 64 bits",
                ],
                "b",
                "AES-256 needs about 2^128 Grover iterations even without depth limits. A longer RSA key does not "
                "stop Shor's algorithm, CBC versus GCM does not change key search, and shorter nonces only weaken "
                "the mode.",
            ),
            _q(
                PQ + "-e4", PQ + "-1",
                "A fictional hospital keeps imaging data confidential for 30 years, needs 4 years to migrate and "
                "plans with a 15-year quantum threat estimate. Which statement is correct?",
                [
                    "The data is safe until year 15, so the migration can start in year 11",
                    "Only data encrypted after the migration is at risk",
                    "The data is at risk only if a CRQC appears before year 4",
                    "The data is at risk: x + y = 34 > 15, and even images recorded today stay sensitive past year 15",
                ],
                "d",
                "x + y = 30 + 4 = 34 exceeds z = 15. Because x alone exceeds z, traffic recorded today is already "
                "exposed to harvest now, decrypt later, so quantum-resistant key establishment is urgent.",
            ),
            _q(
                PQ + "-e5", PQ + "-2",
                "What does Gidney's 2025 estimate for RSA-2048 (fewer than one million noisy qubits, under a week) "
                "tell a planner?",
                [
                    "That RSA-2048 will be broken in 2026",
                    "That elliptic-curve cryptography is safe, because the paper only covers RSA",
                    "That under stated assumptions (0.1% gate error, 1 µs cycle, 10 µs reaction time, grid "
                    "connectivity) the required machine is much smaller than earlier estimates; it is not a "
                    "forecast of when such hardware will exist",
                    "That AES-128 can be broken with the same machine",
                ],
                "c",
                "Resource estimates compile Shor's algorithm under explicit hardware assumptions. They show the "
                "target moving closer, not a date. Elliptic-curve keys are also broken by Shor's algorithm, and "
                "AES is affected only by Grover's search.",
            ),
        ],
    },
    "sources": [
        {"title": "NIST IR 8547: Transition to Post-Quantum Cryptography Standards (final, October 2026)",
         "url": "https://csrc.nist.gov/pubs/ir/8547/final"},
        {"title": "NIST FIPS 203: Module-Lattice-Based Key-Encapsulation Mechanism Standard",
         "url": "https://csrc.nist.gov/pubs/fips/203/final"},
        {"title": "NIST PQC standardization: security evaluation criteria (security categories, MAXDEPTH)",
         "url": "https://csrc.nist.gov/projects/post-quantum-cryptography/post-quantum-cryptography-standardization/evaluation-criteria/security-(evaluation-criteria)"},
        {"title": "Gidney (2025): How to factor 2048 bit RSA integers with less than a million noisy qubits",
         "url": "https://arxiv.org/abs/2505.15917"},
        {"title": "Mosca (2015): Cybersecurity in an era with quantum computers: will we be ready?",
         "url": "https://eprint.iacr.org/2015/1075"},
    ],
}


# ---------------------------------------------------------------------------------------------------
# Course 26 — Lattice-Based Cryptography
# ---------------------------------------------------------------------------------------------------
LAT = "crypto-lattice"

LATTICE = {
    "id": LAT,
    "version": 1,
    "order": 26,
    "level": "expert",
    "category": "post-quantum",
    "title": "Lattice-Based Cryptography",
    "summary": "Lattices from first principles: bases, determinants, the shortest and closest vector "
               "problems, basis reduction, Learning With Errors and the module structure behind ML-KEM and "
               "ML-DSA, with a toy LWE scheme you can break.",
    "difficulty": "Advanced",
    "minutes": 100,
    "prerequisites": ["crypto-post-quantum"],
    "objectives": [
        "Compute a lattice's determinant, fundamental parallelogram and Hadamard ratio from a basis",
        "Explain SVP, CVP and approximation factors, and why a reduced basis makes Babai's rounding work",
        "Encrypt and decrypt a bit with Regev's LWE scheme and bound its decryption error",
        "Explain how Ring-LWE and Module-LWE shrink keys and how ML-KEM and ML-DSA use Module-LWE",
        "Explain why toy LWE parameters give no security and what real parameter selection involves",
    ],
    "lessons": [
        {
            "id": LAT + "-1",
            "title": "Lattices, bases and the fundamental domain",
            "paragraphs": [
                "A lattice is the set of all integer combinations a₁·b₁ + … + aₙ·bₙ of n linearly independent "
                "basis vectors. It looks like a vector space, but only integer coefficients are allowed, so the "
                "result is a regular grid of isolated points rather than a continuous space. One lattice has "
                "infinitely many bases. Two bases B and B′ generate the same lattice exactly when B′ = B·U for "
                "an integer matrix U with determinant ±1 (a unimodular matrix), because then U⁻¹ is also an "
                "integer matrix. The basis b₁ = (5, 1), b₂ = (6, 2) used in this course generates the same "
                "lattice as (1, 1), (2, −2): every point (x, y) whose coordinates satisfy x ≡ y (mod 4).",
                "The fundamental parallelogram of a basis is the set of points t₁·b₁ + t₂·b₂ with 0 ≤ tᵢ < 1. "
                "Copies of it shifted to every lattice point tile the plane without gaps or overlaps, so each "
                "parallelogram holds exactly one lattice point. Its area is |det(b₁, b₂)|, the determinant or "
                "volume of the lattice, and it is the same for every basis of that lattice, since a unimodular "
                "change of basis multiplies the determinant by ±1. In n dimensions the same holds for the "
                "fundamental parallelepiped. The determinant measures density: a larger determinant means "
                "fewer lattice points per unit of area, and it sets the scale of the shortest vectors one can "
                "expect.",
                "Bases are not equally useful. A good basis has short, nearly orthogonal vectors; a bad basis "
                "has long vectors that point in almost the same direction. The Hadamard ratio "
                "H(B) = (|det B| / (‖b₁‖·…·‖bₙ‖))^(1/n) captures this: it lies between 0 and 1 and equals 1 "
                "only for an orthogonal basis. For (5, 1), (6, 2) it is about 0.352; for (1, 1), (2, −2) it is "
                "exactly 1. Early lattice cryptosystems such as GGH used a good basis as the private key and a "
                "bad basis as the public key. Modern schemes rely on LWE instead, but the intuition survives: "
                "whoever holds short vectors can decode, and finding them in high dimension is the hard "
                "problem.",
            ],
            "example": "b1 = (5, 1), b2 = (6, 2)\n"
                       "det = 5·2 − 1·6 = 4  -> the fundamental parallelogram has area 4\n"
                       "‖b1‖ = √26 ≈ 5.099, ‖b2‖ = √40 ≈ 6.325\n"
                       "Hadamard ratio = (4 / (√26 · √40))^(1/2) ≈ 0.352\n"
                       "Same lattice, better basis: c1 = −b1 + b2 = (1, 1), c2 = 4·b1 − 3·b2 = (2, −2)\n"
                       "U = [[−1, 4], [1, −3]] has det = 3 − 4 = −1, so U is unimodular\n"
                       "det(c1, c2) = 1·(−2) − 1·2 = −4  -> same area 4; Hadamard ratio = (4 / (√2 · √8))^(1/2) = 1\n"
                       "Every lattice point (x, y) satisfies x ≡ y (mod 4), for example (9, 5) and (8, 4)",
            "pitfall": "Treating a lattice like the vector space it spans. Only integer combinations are lattice "
                       "points: (3.5, 3.5) lies on the line through (1, 1) but is not in the lattice, because "
                       "3.5 is not an integer coefficient.",
            "question": _q(
                LAT + "-1-q", LAT + "-1",
                "Which pair of vectors is another basis of the lattice generated by b₁ = (5, 1) and b₂ = (6, 2)?",
                [
                    "(1, 1) and (2, 2)",
                    "(1, 0) and (0, 4)",
                    "(1, 1) and (2, −2)",
                    "(5, 1) and (6, 3)",
                ],
                "c",
                "(1, 1) = −b₁ + b₂ and (2, −2) = 4b₁ − 3b₂, and the change of basis has determinant −1. "
                "(1, 0) and (0, 4) also span area 4, but (1, 0) is not in the lattice because 1 − 0 is not "
                "divisible by 4; (1, 1) and (2, 2) are parallel; (6, 3) is not a lattice point.",
            ),
        },
        {
            "id": LAT + "-2",
            "title": "Shortest and closest vector problems",
            "paragraphs": [
                "The shortest vector problem (SVP) asks for a non-zero lattice vector of minimum length λ₁(L). "
                "The closest vector problem (CVP) asks, for a target point t that is usually not in the "
                "lattice, for the lattice point nearest to t. Cryptography uses approximate versions: SVP_γ "
                "accepts any non-zero vector at most γ·λ₁ long, and the bounded distance decoding problem "
                "asks for the closest point when t is known to be unusually near the lattice. Exact CVP is "
                "NP-hard, but security does not come from NP-hardness: schemes need approximation factors that "
                "grow polynomially with the dimension, where the best known classical and quantum algorithms "
                "still take exponential time after decades of study.",
                "Basis reduction turns a bad basis into a good one. In two dimensions the Lagrange–Gauss "
                "algorithm is exact: subtract from the longer vector the nearest-integer multiple of the shorter "
                "one, swap when the order changes, and stop when the multiple is 0; the first vector is then a "
                "shortest vector. The LLL algorithm (1982) runs in polynomial time in any dimension but only "
                "guarantees a first vector within a factor 2^((n−1)/2) of λ₁. BKZ with block size β solves "
                "exact SVP in blocks of β dimensions; larger β gives shorter vectors at a cost that grows "
                "exponentially in β. Security estimates for ML-KEM and ML-DSA ask which β an attack would "
                "need and what that block size costs.",
                "Babai's rounding is the simplest CVP method. Write the target in the basis with real "
                "coefficients, t = c₁·b₁ + c₂·b₂, round each coefficient to the nearest integer, and return the "
                "resulting lattice point. With a nearly orthogonal basis the rounding error stays small. With a "
                "long, skewed basis the same small rounding errors are multiplied by long vectors, and the "
                "answer can land far from the target. Babai's nearest-plane variant does better, but the "
                "principle stands: decoding is easy with a good basis and hard with a bad one. In LWE, "
                "decryption is exactly such a decoding step, and the secret key is what makes it easy.",
            ],
            "example": "Lagrange–Gauss reduction of b1 = (5, 1), b2 = (6, 2)\n"
                       "μ = round(⟨b1, b2⟩ / ⟨b1, b1⟩) = round(32 / 26) = 1   -> b2 = (6, 2) − (5, 1) = (1, 1)\n"
                       "swap, because ‖(1, 1)‖² = 2 < 26:   b1 = (1, 1), b2 = (5, 1)\n"
                       "μ = round(6 / 2) = 3                                   -> b2 = (5, 1) − 3·(1, 1) = (2, −2)\n"
                       "μ = round(0 / 2) = 0  -> stop. Reduced basis (1, 1), (2, −2); λ1 = √2\n"
                       "Babai's rounding for t = (7.3, 4.6)\n"
                       "given basis:   t = −3.25·(5, 1) + 3.925·(6, 2) -> round to (−3, 4) -> (9, 5)\n"
                       "               distance² = 1.7² + 0.4² = 3.05, distance ≈ 1.746\n"
                       "reduced basis: t = 5.95·(1, 1) + 0.675·(2, −2) -> round to (6, 1) -> (8, 4)\n"
                       "               distance² = 0.7² + 0.6² = 0.85, distance ≈ 0.922 (the closest lattice point)",
            "pitfall": "Assuming Babai's rounding always returns the closest point. It does so only when the basis "
                       "is good enough: with the skewed basis the target (7.3, 4.6) rounds to (9, 5) instead of "
                       "(8, 4), and in high dimension even good bases give only approximate answers.",
            "question": _q(
                LAT + "-2-q", LAT + "-2",
                "Why does Babai's rounding with the basis (5, 1), (6, 2) return (9, 5) instead of the closest "
                "point (8, 4) for t = (7.3, 4.6)?",
                [
                    "The target lies outside the space spanned by the basis",
                    "(8, 4) is not a point of this lattice",
                    "Babai's method only works when the determinant is odd",
                    "The coefficient rounding errors are multiplied by long, nearly parallel basis vectors, so the "
                    "rounded point lands far from the target",
                ],
                "d",
                "Rounding −3.25 and 3.925 moves the coefficients by 0.25 and 0.075, but these errors are scaled by "
                "vectors of length √26 and √40 pointing in similar directions. With the orthogonal basis (1, 1), "
                "(2, −2) the same method returns (8, 4), which is in the lattice because 8 − 4 = 4.",
            ),
        },
        {
            "id": LAT + "-3",
            "title": "Learning With Errors",
            "paragraphs": [
                "Oded Regev introduced Learning With Errors (LWE) in 2005. Fix a dimension n, a modulus q and a "
                "distribution of small errors. A secret vector s is chosen from Z_qⁿ, and each sample is a pair "
                "(a, b) with a uniform in Z_qⁿ and b = ⟨a, s⟩ + e mod q for a small error e. Search-LWE asks for "
                "s; decision-LWE asks to tell such samples apart from uniformly random pairs. Without the errors, "
                "n samples give a linear system that Gaussian elimination solves at once; the small errors turn "
                "it into a bounded distance decoding problem in a q-ary lattice. Regev proved that solving LWE "
                "on average is at least as hard as solving approximate worst-case lattice problems for quantum "
                "algorithms, and later work gave classical reductions for some parameters.",
                "Regev's public-key scheme encrypts one bit at a time. The public key is m samples (aᵢ, bᵢ). To "
                "encrypt a bit μ, pick a random subset S of the samples and send u = Σ aᵢ and "
                "v = Σ bᵢ + μ·⌊q/2⌋ over i in S. The holder of s computes d = v − ⟨u, s⟩ mod q, which equals "
                "Σ eᵢ + μ·⌊q/2⌋, and outputs 1 when d is closer to ⌊q/2⌋ than to 0. Decryption is correct while "
                "the accumulated error stays below q/4 in absolute value. With m samples and errors of at most B, "
                "the worst case is m·B; typical sums are much smaller. Security against passive attackers follows "
                "from decision-LWE: the public key, and therefore each ciphertext, looks random.",
                "Parameters decide everything. Hardness grows with the dimension n and with the size of the "
                "errors relative to q, while correctness needs the accumulated error well below q/4. Errors that "
                "are too small or a dimension that is too low let lattice reduction recover s; with toy sizes "
                "even exhaustive search over all qⁿ secrets works. Decryption failures are not just an "
                "inconvenience: an attacker who can trigger and observe them learns about the secret, so real "
                "schemes push failure rates to negligible levels. FIPS 203 states decapsulation failure rates of "
                "2^−138.8, 2^−164.8 and 2^−174.8 for ML-KEM-512, ML-KEM-768 and ML-KEM-1024.",
            ],
            "example": "Toy Regev LWE: n = 4, q = 97, ⌊q/2⌋ = 48, errors in {−2, …, 2}, secret s = (5, 12, 33, 71)\n"
                       "sample 1: a1 = (23, 61, 7, 88), ⟨a1, s⟩ = 7326, e1 = +2 -> b1 = 7328 mod 97 = 53\n"
                       "sample 3: a3 = (77, 50, 19, 6), ⟨a3, s⟩ = 2038, e3 = +1 -> b3 = 2039 mod 97 = 2\n"
                       "Encrypt bit 1 with the subset {1, 3}:\n"
                       "  u = a1 + a3 = (100, 111, 26, 94) mod 97 = (3, 14, 26, 94)\n"
                       "  v = b1 + b3 + 48 = 103 mod 97 = 6\n"
                       "Decrypt: ⟨u, s⟩ = 7715, v − ⟨u, s⟩ = −7709, −7709 mod 97 = 51\n"
                       "  51 is 3 away from 48 and 46 away from 0 -> bit 1 (the 3 is e1 + e3)",
            "pitfall": "Leaving out the error or making it too small. Without e the samples are linear equations, "
                       "and Gaussian elimination recovers s from n of them; with tiny n and q even brute force "
                       "over all qⁿ secrets succeeds.",
            "question": _q(
                LAT + "-3-q", LAT + "-3",
                "In the toy example, decryption computes d = 51 with q = 97. Why is the decrypted bit 1?",
                [
                    "Because 51 is odd",
                    "Because v = 6 is smaller than q/4",
                    "Because 51 is closer to ⌊q/2⌋ = 48 (distance 3) than to 0 (distance 46 modulo 97)",
                    "Because 51 is larger than 48",
                ],
                "c",
                "Decryption decides which of 0 and ⌊q/2⌋ the noisy value is nearer to, measuring distance modulo q. "
                "d = 51 is 3 from 48 and min(51, 97 − 51) = 46 from 0. Being larger than 48 is not the rule: 96 is "
                "larger than 48 but only 1 away from 0, so it decrypts to 0.",
            ),
            "checks": [
                {"fn": "math.mod", "args": ["7328", "97"], "expect": "53"},
                {"fn": "math.mod", "args": ["2039", "97"], "expect": "2"},
                {"fn": "math.mod", "args": ["103", "97"], "expect": "6"},
                {"fn": "math.mod", "args": ["-7709", "97"], "expect": "51"},
            ],
        },
        {
            "id": LAT + "-4",
            "title": "Ring-LWE, Module-LWE and the standards",
            "paragraphs": [
                "Plain LWE is wasteful. Each sample carries a whole vector a, a key needs many samples, and "
                "multiplying unstructured matrices costs about n² operations. Ring-LWE (Lyubashevsky, Peikert and "
                "Regev, 2010) replaces vectors over Z_q with polynomials in R_q = Z_q[X]/(Xⁿ + 1). One polynomial "
                "a then stands for an n × n structured matrix, each product encodes n equations at once, and the "
                "number-theoretic transform (NTT) multiplies two polynomials in about n·log n operations. Keys "
                "and ciphertexts shrink by roughly a factor n. The price is algebraic structure. No attack is "
                "known that exploits it for the parameters in use, but structure is the reason cryptanalysts "
                "watch ring-based schemes closely.",
                "Module-LWE sits between the two: vectors and matrices of small rank k whose entries are ring "
                "elements. ML-KEM (FIPS 203) uses the ring with n = 256 and q = 3329 and changes only k (2, 3 or "
                "4) and a few noise and compression parameters to reach security categories 1, 3 and 5; secrets "
                "and errors come from a centered binomial distribution with η = 2 or 3. A Fujisaki–Okamoto "
                "transform with implicit rejection turns the passively secure core into an IND-CCA2 KEM. ML-DSA "
                "(FIPS 204) uses q = 8380417 with matrix sizes (k, ℓ) = (4, 4), (6, 5) and (8, 7); its keys rest on "
                "Module-LWE and its unforgeability on Module-SIS, a short-solution problem. One implementation "
                "serves every security level.",
                "A toy shows the mechanics and nothing more. The lab's defaults, n = 8 and q = 97, fall at once to "
                "lattice reduction, and even exhaustive search over all qⁿ secrets is feasible for n = 3 or 4. "
                "Real parameters come from estimating the cost of the best known attacks, such as primal and dual "
                "lattice attacks and their hybrids, with tools like the lattice estimator, and from proving "
                "negligible failure rates. Implementations also need constant-time arithmetic, careful sampling "
                "and protection against side channels and faults. Use vetted implementations of FIPS 203 and FIPS "
                "204; do not deploy a home-made LWE scheme, however carefully its parameters were chosen.",
            ],
            "example": "ML-KEM-768 (FIPS 203): ring R_q = Z_q[X]/(X^256 + 1), q = 3329, module rank k = 3\n"
                       "A: 3 × 3 ring elements expanded from a 32-byte seed ρ, 9 · 256 = 2304 coefficients\n"
                       "   an unstructured matrix of the same dimension (3 · 256 = 768) has 768 · 768 = 589824 entries\n"
                       "t = A·s + e: 3 polynomials × 256 coefficients × 12 bits = 1152 bytes\n"
                       "encapsulation key = t ‖ ρ = 1152 + 32 = 1184 bytes   (384·k + 32)\n"
                       "ciphertext = 32·(d_u·k + d_v) = 32·(10·3 + 4) = 1088 bytes\n"
                       "ML-KEM-512:  k = 2, d_u = 10, d_v = 4 -> 800-byte key, 768-byte ciphertext\n"
                       "ML-KEM-1024: k = 4, d_u = 11, d_v = 5 -> 1568-byte key, 1568-byte ciphertext",
            "pitfall": "Believing structure is free. Ring and module structure shrink keys and speed up arithmetic, "
                       "but they add algebra an attacker might exploit; the standards keep a small module rank "
                       "over a fixed ring and conservative noise partly to limit that risk.",
            "question": _q(
                LAT + "-4-q", LAT + "-4",
                "What changes between ML-KEM-512, ML-KEM-768 and ML-KEM-1024?",
                [
                    "The module rank k grows from 2 to 3 to 4 over the same ring (n = 256, q = 3329), with small "
                    "changes to the noise and compression parameters",
                    "The ring dimension n grows from 512 to 768 to 1024",
                    "The modulus q grows from 3329 to larger primes",
                    "Only the hash function changes, from SHA-256 to SHA-512",
                ],
                "a",
                "The number in each name is k·256, the dimension of the underlying module lattice. The ring, the "
                "modulus and the hash functions stay the same, which is why one implementation can serve all three "
                "security levels.",
            ),
            "checks": [
                {"fn": "pqc.size", "args": ["ML-KEM-768", "publicKey"], "expect": "1184"},
                {"fn": "pqc.size", "args": ["ML-KEM-768", "ciphertext"], "expect": "1088"},
                {"fn": "pqc.size", "args": ["ML-KEM-512", "publicKey"], "expect": "800"},
                {"fn": "pqc.size", "args": ["ML-KEM-512", "ciphertext"], "expect": "768"},
                {"fn": "pqc.size", "args": ["ML-KEM-1024", "publicKey"], "expect": "1568"},
                {"fn": "pqc.size", "args": ["ML-KEM-1024", "ciphertext"], "expect": "1568"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Lattice determinant (volume)",
            "equation": "for b₁ = (x₁, y₁) and b₂ = (x₂, y₂): vol(L) = |det(b₁, b₂)| = |x₁·y₂ − y₁·x₂|",
            "symbols": "b₁, b₂: basis vectors; vol(L): area of the fundamental parallelogram, the same for every basis",
            "assumptions": "b₁ and b₂ are linearly independent; in n dimensions the volume is |det B| of the n × n basis matrix",
            "example": "b₁ = (5, 1), b₂ = (6, 2): |5·2 − 1·6| = 4; the basis (1, 1), (2, −2) gives |1·(−2) − 1·2| = 4 as well",
        },
        {
            "title": "Babai's rounding",
            "equation": "v = B·⌊B⁻¹·t⌉",
            "symbols": "B: matrix whose columns are the basis vectors; t: target point; ⌊·⌉: round each coordinate "
                       "to the nearest integer; v: the returned lattice point",
            "assumptions": "returns the closest point only when the basis is good enough relative to the distance "
                           "from t to the lattice",
            "example": "t = (7.3, 4.6): basis (1, 1), (2, −2) gives coefficients (5.95, 0.675) -> (6, 1) -> v = (8, 4)",
        },
        {
            "title": "LWE samples and Regev decryption",
            "equation": "b = ⟨a, s⟩ + e (mod q);  d = v − ⟨u, s⟩ = Σ eᵢ + μ·⌊q/2⌋ (mod q), correct while |Σ eᵢ| < q/4",
            "symbols": "a: uniform vector; s: secret; e: small error; (u, v): ciphertext of bit μ; d: decryption value",
            "assumptions": "errors bounded by B; with m samples summed the worst case is m·B",
            "example": "q = 97: q/4 ≈ 24.25; 8 samples with B = 2 sum to at most 16 (always correct); 16 samples "
                       "can reach 32, so failures become possible though rare",
        },
    ],
    "lab": {
        "tool": "lattice",
        "preset": {"panel": "lattice", "b1": "5,1", "b2": "6,2", "target": "7.3,4.6", "reduce": False,
                   "n": 8, "q": 97, "errorBound": 2, "samples": 16, "bits": 16, "seed": 5},
        "title": "Lattice bases, Babai's rounding and toy LWE",
        "brief": "Plot the lattice generated by (5, 1) and (6, 2), compare Babai's rounding for the target "
                 "(7.3, 4.6) with the given and the reduced basis, then encrypt bits with a toy Regev LWE scheme "
                 "and see how the error size and the modulus decide whether decryption works.",
    },
    "steps": [
        "On the **Lattice** tab keep **Basis vector b1** = 5,1, **Basis vector b2** = 6,2 and **Target point** = "
        "7.3,4.6, then press **Run**. Check that the fundamental parallelogram has area |det| = 4 and note the "
        "Hadamard ratio.",
        "Read Babai's rounding with the given basis: the coefficients −3.25 and 3.925 round to −3 and 4, giving "
        "the lattice point (9, 5) at squared distance 3.05 from the target.",
        "Tick **Reduce the basis** and press **Run**. Lagrange–Gauss reduction returns two orthogonal vectors of "
        "lengths √2 and √8, the area stays 4, and Babai's rounding now lands on (8, 4) at squared distance 0.85.",
        "Open the **Learning with errors** tab with **Dimension n** 8, **Modulus q** 97, **Error bound** 2, "
        "**Samples m** 16 and **Bits to encrypt** 16. Press **Run** and check the decrypted bits against the "
        "plaintext bits.",
        "Raise **Error bound** to 12 and press **Run** again. Compare the decryption-failure rate with the first "
        "run: the accumulated error can now pass q/4 ≈ 24.25.",
        "Keep **Error bound** at 12, set **Modulus q** to 3329 (the ML-KEM modulus) and press **Run**: q/4 is now "
        "about 832. Press **Explain** and note why none of these settings is secure.",
    ],
    "expected": "With b1 = (5, 1) and b2 = (6, 2) the fundamental parallelogram has area 4 and Babai's rounding "
                "returns (9, 5), at squared distance 3.05 from (7.3, 4.6). With **Reduce the basis** the basis "
                "becomes two orthogonal vectors of lengths √2 and √8, such as (1, 1) and (2, −2); the area stays 4, "
                "the Hadamard ratio rises to its maximum of 1, and Babai's rounding returns the closest lattice "
                "point (8, 4) at squared distance 0.85. In the LWE tab the preset's bits decrypt correctly: errors "
                "of at most 2 summed over the chosen samples stay far below q/4 in practice.",
    "challenge": {
        "task": "Build a bounded toy Regev LWE demonstration in JavaScript or Python for the training team of "
                "Quillmark Systems, a fictional software company: key generation, encryption and decryption of "
                "single bits, with input limits (n ≤ 16, q ≤ 3329, m ≤ 64). Measure the decryption-failure rate "
                "for several error bounds, then write a short note explaining why these parameters establish no "
                "production security and what ML-KEM does differently.",
        "acceptance": [
            "Key generation, encryption and decryption follow the lesson's equations, and the lesson example "
            "(s = (5, 12, 33, 71), q = 97, u = (3, 14, 26, 94), v = 6) decrypts to 1.",
            "Inputs outside the stated limits are rejected with a clear error, so every run is bounded.",
            "A table of measured decryption-failure rates for at least three error bounds, each compared with the "
            "worst case m·B and with q/4.",
            "A demonstration or calculation of how fast a toy secret falls, for example by exhaustive search over "
            "the 97^3 = 912673 secrets for n = 3 and q = 97.",
            "A note naming what real parameters need: dimension and modulus chosen with an attack estimator, "
            "negligible failure rates, CCA security through the Fujisaki–Okamoto transform, constant-time code "
            "and a vetted FIPS 203 implementation instead of the toy.",
        ],
    },
    "practice": [
        _q(
            LAT + "-p1", LAT + "-1",
            "Two bases generate the same lattice exactly when…",
            [
                "they contain the same number of vectors",
                "one equals the other multiplied by an integer matrix with determinant ±1",
                "their vectors have the same lengths",
                "their determinants have the same sign",
            ],
            "b",
            "A unimodular matrix U has an integer inverse, so B′ = B·U and B = B′·U⁻¹ express each basis in "
            "integer combinations of the other. Equal lengths or equal counts are not enough, and the sign of the "
            "determinant may flip.",
        ),
        _q(
            LAT + "-p2", LAT + "-3",
            "What distinguishes decision-LWE from search-LWE?",
            [
                "Decision-LWE uses no errors, search-LWE does",
                "Search-LWE works over polynomial rings, decision-LWE over integers",
                "Decision-LWE can always be solved by Gaussian elimination",
                "Decision-LWE asks whether samples come from an LWE distribution or are uniformly random; "
                "search-LWE asks for the secret s",
            ],
            "d",
            "Both versions use the same noisy samples. Encryption security needs the decision version (ciphertexts "
            "must look random), and for typical parameters the two versions are equally hard.",
        ),
        _q(
            LAT + "-p3", LAT + "-2",
            "What does the LLL algorithm guarantee?",
            [
                "An exact shortest vector in any dimension in polynomial time",
                "The closest lattice vector to any target point",
                "A reduced basis in polynomial time whose first vector is within a factor 2^((n−1)/2) of the "
                "shortest vector",
                "Nothing: it is a heuristic without proven bounds",
            ],
            "c",
            "LLL is efficient and provably approximates SVP, but only within an exponential factor, which is too "
            "weak to break lattice schemes in high dimension. BKZ improves the factor at exponential cost in the "
            "block size.",
        ),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            _q(
                LAT + "-e1", LAT + "-1",
                "What is the area of the fundamental parallelogram of the lattice generated by (3, 1) and (1, 2)?",
                ["7", "5", "6", "1"],
                "b",
                "The area is |det| = |3·2 − 1·1| = 5. Every other basis of the same lattice gives the same area, "
                "because a unimodular change of basis multiplies the determinant by ±1.",
            ),
            _q(
                LAT + "-e2", LAT + "-2",
                "Which statement about the BKZ algorithm is correct?",
                [
                    "It solves SVP exactly in any dimension in polynomial time",
                    "It only works in two dimensions",
                    "It is a quantum algorithm that needs a fault-tolerant computer",
                    "Larger block sizes β give shorter vectors, but the cost grows exponentially in β; lattice "
                    "security estimates ask which β an attack needs",
                ],
                "d",
                "BKZ runs exact SVP on blocks of β dimensions. Cost estimates for the block size an attack needs are "
                "how ML-KEM and ML-DSA parameters are matched to security categories. It runs on classical computers.",
            ),
            _q(
                LAT + "-e3", LAT + "-3",
                "A toy Regev scheme uses q = 97 and sums 32 samples whose errors are at most 2. Why can decryption "
                "fail?",
                [
                    "The worst-case accumulated error, 32 × 2 = 64, exceeds q/4 ≈ 24.25, so the decryption value can "
                    "land nearer the wrong bit",
                    "Because 97 is prime",
                    "Because the secret has too few coordinates",
                    "Because encryption is deterministic",
                ],
                "a",
                "Decryption is correct only while |Σ eᵢ| < q/4. More samples or larger errors raise the "
                "accumulated error; real schemes choose parameters that make failures negligible, since observed "
                "failures can leak information about the secret.",
            ),
            _q(
                LAT + "-e4", LAT + "-4",
                "Why do ML-KEM and ML-DSA use Module-LWE rather than plain LWE?",
                [
                    "Plain LWE is broken by Shor's algorithm",
                    "Module-LWE needs no errors",
                    "Module structure lets one ring element stand for a 256 × 256 structured block, which shrinks keys "
                    "and allows fast NTT multiplication, while the rank k tunes security",
                    "Plain LWE cannot encrypt more than one bit per key",
                ],
                "c",
                "Plain LWE is not known to be weaker; it is larger and slower. Module-LWE keeps a fixed ring "
                "(n = 256) and changes the rank k between security levels, which keeps keys small and the "
                "implementation shared.",
            ),
            _q(
                LAT + "-e5", LAT + "-4",
                "Why do the lab's LWE settings (n = 8, q = 97) establish no security?",
                [
                    "Because q is not a power of two",
                    "Because the dimension is tiny: lattice reduction, or even exhaustive search over the secrets, "
                    "recovers s at once; real parameters are chosen with attack estimators so that the required BKZ "
                    "block size is infeasible",
                    "Because the errors may be negative",
                    "Because the browser runs JavaScript",
                ],
                "b",
                "Security depends on dimension, modulus and error size together, measured against the best known "
                "attacks. A modulus does not need to be a power of two (ML-KEM uses the prime 3329), and negative "
                "errors are normal.",
            ),
        ],
    },
    "sources": [
        {"title": "Regev: On lattices, learning with errors, random linear codes, and cryptography (author's copy)",
         "url": "https://cims.nyu.edu/~regev/papers/qcrypto.pdf"},
        {"title": "Peikert (2016): A Decade of Lattice Cryptography",
         "url": "https://eprint.iacr.org/2015/939"},
        {"title": "NIST FIPS 203: Module-Lattice-Based Key-Encapsulation Mechanism Standard",
         "url": "https://csrc.nist.gov/pubs/fips/203/final"},
        {"title": "NIST FIPS 204: Module-Lattice-Based Digital Signature Standard",
         "url": "https://csrc.nist.gov/pubs/fips/204/final"},
        {"title": "The lattice estimator (cost of attacks on LWE and related problems)",
         "url": "https://github.com/malb/lattice-estimator"},
    ],
}


# ---------------------------------------------------------------------------------------------------
# Course 27 — Modern Post-Quantum Algorithms
# ---------------------------------------------------------------------------------------------------
PQA = "crypto-pqc-algorithms"

X25519_RFC7748 = "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"
MLKEM_ACVP_SS = "35ef26ba6059871449db4367b76aac203869e75362f6e6af7864af6e0de22c88"
DEMO_TRANSCRIPT = "8e2901a0e0619667c3337c84412fd3c99c2641fb3bad9f6a717a54f9a156e5dc"
DEMO_INFO = "6879627269642d64656d6f2d7631" + DEMO_TRANSCRIPT       # "hybrid-demo-v1" ‖ transcript

PQC_ALGORITHMS = {
    "id": PQA,
    "version": 1,
    "order": 27,
    "level": "expert",
    "category": "post-quantum",
    "title": "Modern Post-Quantum Algorithms",
    "summary": "The NIST post-quantum standards in practice: ML-KEM key encapsulation, ML-DSA and SLH-DSA "
               "signatures, their parameter sets, sizes and failure modes, and how X25519MLKEM768 combines "
               "classical and post-quantum secrets.",
    "difficulty": "Advanced",
    "minutes": 105,
    "prerequisites": ["crypto-lattice"],
    "objectives": [
        "Choose an ML-KEM parameter set and explain encapsulation, decapsulation and implicit rejection",
        "Compare ML-DSA parameter sets and explain hedged and deterministic signing",
        "Explain how SLH-DSA builds stateless signatures from hash functions and when its 's' or 'f' sets fit",
        "Combine classical and post-quantum shared secrets with a KDF that binds the transcript",
        "Plan a migration that relies on final standards and vetted implementations only",
    ],
    "lessons": [
        {
            "id": PQA + "-1",
            "title": "ML-KEM and key encapsulation",
            "paragraphs": [
                "FIPS 203 (August 2024) standardizes ML-KEM, derived from CRYSTALS-Kyber. A KEM has three "
                "algorithms: KeyGen returns an encapsulation key ek and a decapsulation key dk; Encaps(ek) "
                "returns a 32-byte shared secret K and a ciphertext c; Decaps(dk, c) returns K again. The three "
                "parameter sets ML-KEM-512, ML-KEM-768 and ML-KEM-1024 target security categories 1, 3 and 5. "
                "NIST IR 8547 recommends ML-KEM-768 as the default, with a large security margin at modest cost; "
                "national-security profiles such as the US CNSA 2.0 suite require ML-KEM-1024. Libraries may "
                "store only the 64-byte seed (d ‖ z) and expand the 2400-byte decapsulation key when needed, "
                "which is why key sizes in a key file and in FIPS 203 can differ.",
                "Inside ML-KEM is K-PKE, a Module-LWE public-key encryption scheme that is only secure against "
                "passive attackers. A variant of the Fujisaki–Okamoto transform makes it secure against chosen "
                "ciphertexts. Encapsulation picks a random 32-byte message m and derives both the key and the "
                "encryption randomness from m and a hash of ek, so encryption becomes deterministic given m. "
                "Decapsulation decrypts m′, re-encrypts it with the same derivation and compares the result with "
                "the received ciphertext. If they differ, it does not report an error: it returns a pseudorandom "
                "key computed from the secret value z and the ciphertext. This implicit rejection leaves an "
                "attacker without a validity oracle; the parties simply end up with different keys.",
                "ML-KEM is a building block, not a protocol. It authenticates nobody, so a key exchange still "
                "needs signatures, certificates or a pre-shared key to stop a man in the middle, and only a later "
                "authenticated message reveals a mismatched key. FIPS 203 requires input checks, such as "
                "verifying that every coefficient of a received encapsulation key is below q = 3329, and its "
                "randomness must come from an approved generator. Implementations must run in constant time: "
                "the KyberSlash timing leaks (2023-2024) came from secret-dependent divisions in otherwise correct "
                "code. Use an implementation that has been validated or widely reviewed, such as the one in "
                "OpenSSL 3.5 and later, rather than writing your own.",
            ],
            "example": "ML-KEM (FIPS 203)   category   encapsulation key   decapsulation key   ciphertext   shared secret\n"
                       "ML-KEM-512          1          800                 1632                768          32\n"
                       "ML-KEM-768          3          1184                2400                1088         32\n"
                       "ML-KEM-1024         5          1568                3168                1568         32\n"
                       "Node 25 (OpenSSL 3.6): generateKeyPairSync('ml-kem-768'), encapsulate(publicKey)\n"
                       "  -> sharedKey 32 bytes, ciphertext 1088 bytes; decapsulate(privateKey, ciphertext) gives the same key\n"
                       "One ciphertext bit flipped -> decapsulate returns a different 32-byte key and no error",
            "pitfall": "Treating a successful decapsulation as proof that the ciphertext is genuine. Implicit "
                       "rejection returns a pseudorandom key for any modified ciphertext; only a later "
                       "authenticated step, such as an AEAD tag or the TLS Finished message, exposes the mismatch.",
            "question": _q(
                PQA + "-1-q", PQA + "-1",
                "A server decapsulates an ML-KEM-768 ciphertext that an attacker modified in transit. What "
                "happens?",
                [
                    "Decapsulation raises an error that tells the attacker which part of the ciphertext was wrong",
                    "The server obtains the client's key anyway, because ML-KEM corrects small changes",
                    "Decapsulation returns a pseudorandom 32-byte key derived from the secret value z and the "
                    "ciphertext, so the keys differ and the next authenticated message fails",
                    "The server's decapsulation key is revealed to the attacker",
                ],
                "c",
                "Re-encryption detects the change, and the Fujisaki–Okamoto transform with implicit rejection "
                "answers with an unrelated key instead of an error. The attacker learns nothing from the "
                "response; the protocol fails at its next authenticated step.",
            ),
            "checks": [
                {"fn": "pqc.size", "args": ["ML-KEM-512", "publicKey"], "expect": "800"},
                {"fn": "pqc.size", "args": ["ML-KEM-512", "secretKey"], "expect": "1632"},
                {"fn": "pqc.size", "args": ["ML-KEM-512", "ciphertext"], "expect": "768"},
                {"fn": "pqc.size", "args": ["ML-KEM-768", "publicKey"], "expect": "1184"},
                {"fn": "pqc.size", "args": ["ML-KEM-768", "secretKey"], "expect": "2400"},
                {"fn": "pqc.size", "args": ["ML-KEM-768", "ciphertext"], "expect": "1088"},
                {"fn": "pqc.size", "args": ["ML-KEM-768", "sharedSecret"], "expect": "32"},
                {"fn": "pqc.size", "args": ["ML-KEM-1024", "publicKey"], "expect": "1568"},
                {"fn": "pqc.size", "args": ["ML-KEM-1024", "secretKey"], "expect": "3168"},
                {"fn": "pqc.size", "args": ["ML-KEM-1024", "ciphertext"], "expect": "1568"},
            ],
        },
        {
            "id": PQA + "-2",
            "title": "ML-DSA and lattice signatures",
            "paragraphs": [
                "FIPS 204 standardizes ML-DSA, derived from CRYSTALS-Dilithium. It is a Fiat–Shamir signature "
                "with aborts over module lattices. The public key holds a seed for the matrix A and the high bits "
                "of t = A·s₁ + s₂, where s₁ and s₂ are short secret vectors. To sign, the signer picks a masking "
                "vector y, hashes the message with the high bits of A·y into a sparse challenge c, and computes "
                "z = y + c·s₁. If z or a related value would reveal something about the secret, the signer "
                "discards the attempt and starts again; FIPS 204 expects about 4.25, 5.1 and 3.85 attempts for "
                "ML-DSA-44, ML-DSA-65 and ML-DSA-87. Key recovery is a Module-LWE problem and forgery a "
                "Module-SIS-type problem. The sets target categories 2, 3 and 5.",
                "Signing needs randomness for y, and FIPS 204 makes the hedged variant the default: a fresh "
                "32-byte value rnd is hashed together with a secret key value K and the message. A broken random "
                "generator then degrades to the deterministic variant, which is still secure, instead of leaking "
                "the key; compare ECDSA, where reusing a nonce for two messages reveals the private key. The "
                "fresh randomness also makes fault and side-channel attacks harder, so FIPS 204 allows the fully "
                "deterministic variant only when no randomness is available. Both variants verify the same way. "
                "A context string of up to 255 bytes separates uses of one key, and HashML-DSA signs a pre-hashed "
                "message.",
                "The costs are size and care. A chain of two certificates carries two ML-DSA-65 public keys and "
                "signatures, about 10.5 KB, against a few hundred bytes for ECDSA P-256, which matters for "
                "handshakes, constrained devices and packet sizes. Key generation needs a strong random seed: an "
                "approved generator of at least 192 bits of security for ML-DSA-65, and ML-DSA-44 falls from "
                "category 2 to category 1 with a weaker one. Implementations must keep rejection sampling and "
                "the secret arithmetic free of timing leaks. FN-DSA, a smaller lattice signature derived from "
                "Falcon, is being standardized as FIPS 206 but is not final; do not deploy it in production yet.",
            ],
            "example": "ML-DSA (FIPS 204)   category   (k, ℓ)   public key   private key   signature   expected signing attempts\n"
                       "ML-DSA-44           2          (4, 4)   1312         2560          2420        4.25\n"
                       "ML-DSA-65           3          (6, 5)   1952         4032          3309        5.1\n"
                       "ML-DSA-87           5          (8, 7)   2592         4896          4627        3.85\n"
                       "public key = 32 + 320·k bytes: 32 + 320·6 = 1952 for ML-DSA-65\n"
                       "Two hedged signatures of one message differ and both verify; one flipped bit -> verification fails",
            "pitfall": "Switching to deterministic signing to avoid random number problems on a device exposed to "
                       "fault or power analysis. The default hedged mode already survives a weak generator, and "
                       "its fresh randomness is what makes fault attacks harder.",
            "question": _q(
                PQA + "-2-q", PQA + "-2",
                "Why does FIPS 204 make hedged signing the default for ML-DSA?",
                [
                    "Hedged signatures are shorter than deterministic ones",
                    "It mixes fresh randomness with a secret key value and the message, so a weak generator does "
                    "not expose the key and fault and side-channel attacks become harder",
                    "Standard verifiers cannot check deterministic signatures",
                    "Only hedged signing is resistant to quantum computers",
                ],
                "b",
                "Signature size and verification do not depend on the variant, and both are equally "
                "quantum-resistant. The hedge protects against two different failures: a bad random generator "
                "(the secret value K still makes the mask unpredictable) and physical attacks on deterministic "
                "signing.",
            ),
            "checks": [
                {"fn": "pqc.size", "args": ["ML-DSA-44", "publicKey"], "expect": "1312"},
                {"fn": "pqc.size", "args": ["ML-DSA-44", "secretKey"], "expect": "2560"},
                {"fn": "pqc.size", "args": ["ML-DSA-44", "signature"], "expect": "2420"},
                {"fn": "pqc.size", "args": ["ML-DSA-65", "publicKey"], "expect": "1952"},
                {"fn": "pqc.size", "args": ["ML-DSA-65", "secretKey"], "expect": "4032"},
                {"fn": "pqc.size", "args": ["ML-DSA-65", "signature"], "expect": "3309"},
                {"fn": "pqc.size", "args": ["ML-DSA-87", "publicKey"], "expect": "2592"},
                {"fn": "pqc.size", "args": ["ML-DSA-87", "secretKey"], "expect": "4896"},
                {"fn": "pqc.size", "args": ["ML-DSA-87", "signature"], "expect": "4627"},
            ],
        },
        {
            "id": PQA + "-3",
            "title": "SLH-DSA and hash-based signatures",
            "paragraphs": [
                "SLH-DSA (FIPS 205), derived from SPHINCS+, needs nothing but a secure hash function, SHA-2 or "
                "SHAKE. That is the most conservative assumption available: if SLH-DSA falls, much of "
                "cryptography falls with it. It combines three hash-based parts. WOTS+ one-time signatures sign "
                "with hash chains; FORS, a few-time signature, signs the message digest; and Merkle trees "
                "stacked in a hypertree of d layers with total height h authenticate the one-time keys up to a "
                "single root. The public key is just PK.seed and that root, 2n bytes; the private key adds "
                "SK.seed and SK.prf, 4n bytes. With n = 16 for the 128-bit sets, that is a 32-byte public key "
                "and a 64-byte private key.",
                "The difference from older hash-based schemes is state. LMS and XMSS (SP 800-208) are smaller and "
                "faster, but each one-time key may sign only once, so the signer must keep a counter that never "
                "goes backwards, including across backups, virtual-machine snapshots and failover. Reusing an "
                "index lets an attacker forge signatures. SLH-DSA is stateless: the signer derives a pseudorandom "
                "leaf from the message and SK.prf, and FORS tolerates the rare reuse of a leaf. FIPS 205 sets "
                "allow up to 2^64 signatures per key pair. Stateful schemes remain a good fit for firmware "
                "signing in tightly controlled environments; SLH-DSA fits where state cannot be guaranteed.",
                "Each security level comes in two shapes. The 's' sets (small) use few, tall tree layers, so "
                "signatures are smaller but signing computes many more hashes. The 'f' sets (fast) use many short "
                "layers: signing is faster and signatures are larger. For category 1, SLH-DSA-SHA2-128s signatures "
                "take 7856 bytes and SLH-DSA-SHA2-128f signatures 17088 bytes; verification is fast for both. "
                "Typical uses are root certificates, firmware and archives that must stay verifiable for decades, "
                "where a conservative assumption matters more than size. Signing large volumes with SLH-DSA, or "
                "sending its signatures over constrained links, usually costs too much.",
            ],
            "example": "SLH-DSA (FIPS 205)    n    h    d    a    k    public key   private key   signature\n"
                       "SLH-DSA-SHA2-128s     16   63   7    12   14   32           64            7856\n"
                       "SLH-DSA-SHA2-128f     16   66   22   6    33   32           64            17088\n"
                       "signature = (1 + k·(1 + a) + h + d·len)·n bytes with len = 2n + 3 = 35\n"
                       "128s: (1 + 14·13 + 63 + 7·35)·16 = 491·16 = 7856\n"
                       "128f: (1 + 33·7 + 66 + 22·35)·16 = 1068·16 = 17088\n"
                       "Node 25: generateKeyPairSync('slh-dsa-sha2-128f'), sign(null, message, privateKey) -> 17088 bytes",
            "pitfall": "Using a stateful scheme such as LMS or XMSS where key state can be copied, for example in "
                       "virtual-machine snapshots, restored backups or several load-balanced signers. A rolled-back "
                       "counter reuses one-time keys and breaks security.",
            "question": _q(
                PQA + "-3-q", PQA + "-3",
                "Why can SLH-DSA be stateless while LMS and XMSS must keep state?",
                [
                    "SLH-DSA uses a lattice trapdoor instead of hash functions",
                    "SLH-DSA signatures are encrypted, so a reused key stays hidden",
                    "SLH-DSA replaces its key pair after every signature",
                    "SLH-DSA picks a pseudorandom leaf in a very large hypertree and signs the digest with the "
                    "few-time scheme FORS, so occasional leaf reuse is tolerated within its 2^64-signature limit",
                ],
                "d",
                "LMS and XMSS use one-time signatures directly, so a reused index is fatal and the signer must "
                "track state. SLH-DSA's huge hypertree and few-time FORS layer make accidental reuse harmless, at "
                "the cost of larger signatures. It is purely hash-based and does not encrypt anything.",
            ),
            "checks": [
                {"fn": "pqc.size", "args": ["SLH-DSA-SHA2-128s", "signature"], "expect": "7856"},
                {"fn": "pqc.size", "args": ["SLH-DSA-SHA2-128f", "signature"], "expect": "17088"},
                {"fn": "pqc.size", "args": ["SLH-DSA-SHA2-128f", "publicKey"], "expect": "32"},
                {"fn": "pqc.size", "args": ["SLH-DSA-SHA2-128f", "secretKey"], "expect": "64"},
            ],
        },
        {
            "id": PQA + "-4",
            "title": "Hybrid classical and post-quantum systems",
            "paragraphs": [
                "ML-KEM is young compared with elliptic-curve Diffie-Hellman, and so are its implementations. A "
                "hybrid key exchange runs both and combines the two shared secrets so that the session key stays "
                "secret if either part holds: X25519 against today's classical attackers and against a flaw in "
                "the new scheme, ML-KEM against a future quantum attacker. RFC 9954 (July 2026) describes the "
                "framework for TLS 1.3: the key shares are concatenated, and so are the shared secrets, which "
                "replace the usual (EC)DHE input to the key schedule. RFC 10024 (August 2026) defines "
                "X25519MLKEM768: a 1216-byte client share (ML-KEM-768 key first, then X25519) and a 1120-byte "
                "server reply. Its secret is the ML-KEM secret followed by the X25519 secret; the TLS transcript "
                "binds both shares.",
                "Outside TLS, SP 800-227 (September 2025) describes approved key combiners. Key-derivation "
                "methods from SP 800-56C may take several shared secrets as input, and the result can be FIPS 140 "
                "validated if at least one secret comes from an approved scheme. The order of the secrets must be "
                "fixed by the protocol. SP 800-227 also warns that KDF(K₁, K₂) over the two keys alone does not "
                "in general preserve security against chosen-ciphertext attacks when one component is weak, "
                "whatever KDF is used. It encourages combiners that also hash the ciphertexts, optionally the "
                "encapsulation keys, and a domain separator. The exercise below follows that advice with "
                "HKDF-SHA-256: the info field holds a label and a transcript hash covering the exchanged values.",
                "Signatures can be combined as well. With dual or composite signatures both signatures must "
                "verify, which protects authenticity while one algorithm is still trusted; it also doubles sizes "
                "and parsing complexity. Every hybrid adds negotiation, and negotiation invites downgrade "
                "attacks unless the whole handshake transcript is authenticated and weak options are removed. "
                "NIST IR 8547 treats hybrids as a transition step that leads to a second migration to "
                "post-quantum-only configurations. Build only on final standards: FIPS 203, 204 and 205 are "
                "final, while FN-DSA (FIPS 206) and HQC (FIPS 207), the code-based backup KEM selected in March "
                "2025, are still being standardized. Crypto-agility lets you add them later.",
            ],
            "example": "Hybrid combiner of the exercise (HKDF-SHA-256, RFC 5869; two-step key derivation of SP 800-56C)\n"
                       "classical secret, X25519 (RFC 7748 §6.1): " + X25519_RFC7748 + "\n"
                       "post-quantum secret, ML-KEM-768 (NIST ACVP sample, tcId 26): " + MLKEM_ACVP_SS + "\n"
                       "IKM = ML-KEM secret ‖ X25519 secret   (ML-KEM first, as in X25519MLKEM768)\n"
                       "transcript stand-in = SHA-256(\"hybrid demo transcript\") = " + DEMO_TRANSCRIPT + "\n"
                       "info = \"hybrid-demo-v1\" ‖ transcript, salt = empty\n"
                       "key = HKDF-SHA-256(IKM, salt, info, 32 bytes) = 0f0bb01c6f78a404de16ad418c5d87df71ace1cf3161c8ef45cac3a3db68a8b1\n"
                       "X25519 secret first instead -> c8ef7b36b977ad43e0edca6a8cba6f422fb01c295f12864896576764bd30d8d1",
            "pitfall": "Combining secrets with KDF(K₁ ‖ K₂) alone and assuming the result inherits CCA security. "
                       "SP 800-227 shows that a combiner that ignores the ciphertexts can lose it when one component "
                       "is weak; bind the ciphertexts or the protocol transcript and a domain separator.",
            "question": _q(
                PQA + "-4-q", PQA + "-4",
                "In X25519MLKEM768 (RFC 10024), what does the client send and how is the shared secret formed?",
                [
                    "A 1216-byte key share (the 1184-byte ML-KEM-768 encapsulation key, then a 32-byte X25519 "
                    "share); the secret is the ML-KEM secret followed by the X25519 secret, fed into the TLS 1.3 "
                    "key schedule",
                    "Only a 32-byte X25519 share; ML-KEM-768 is used later to sign the handshake",
                    "Both secrets XORed together and sent in the clear for the server to check",
                    "A 2272-byte share containing an ML-KEM ciphertext and key, which the server decapsulates twice",
                ],
                "a",
                "The client sends its ML-KEM encapsulation key and X25519 share; the server answers with a 1088-byte "
                "ciphertext and its own X25519 share (1120 bytes). Each side concatenates the two secrets, ML-KEM "
                "first, and the TLS key schedule derives the traffic keys from them and the transcript.",
            ),
            "checks": [
                {"fn": "hash.sha256", "args": ["hybrid demo transcript"], "expect": DEMO_TRANSCRIPT},
                {"fn": "hash.hkdfSha256", "args": [MLKEM_ACVP_SS + X25519_RFC7748, "", DEMO_INFO, 32],
                 "expect": "0f0bb01c6f78a404de16ad418c5d87df71ace1cf3161c8ef45cac3a3db68a8b1"},
                {"fn": "hash.hkdfSha256", "args": [X25519_RFC7748 + MLKEM_ACVP_SS, "", DEMO_INFO, 32],
                 "expect": "c8ef7b36b977ad43e0edca6a8cba6f422fb01c295f12864896576764bd30d8d1"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "ML-KEM sizes",
            "equation": "encapsulation key = 384·k + 32 bytes; decapsulation key = 768·k + 96 bytes; ciphertext = 32·(d_u·k + d_v) bytes",
            "symbols": "k: module rank (2, 3 or 4); d_u, d_v: ciphertext compression bits (10 and 4, or 11 and 5 for ML-KEM-1024)",
            "assumptions": "FIPS 203 encodings with 12-bit coefficients; the shared secret is always 32 bytes",
            "example": "ML-KEM-768: k = 3 -> 384·3 + 32 = 1184, 768·3 + 96 = 2400, 32·(10·3 + 4) = 1088 bytes",
        },
        {
            "title": "SLH-DSA signature size",
            "equation": "signature = (1 + k·(1 + a) + h + d·len)·n bytes, len = 2n + 3",
            "symbols": "n: hash output bytes; k, a: FORS trees and their height; h: hypertree height; d: layers; "
                       "len: WOTS+ chains (Winternitz parameter w = 16)",
            "assumptions": "the twelve FIPS 205 parameter sets; one randomizer (n bytes), the FORS signature and d "
                           "XMSS signatures",
            "example": "SLH-DSA-SHA2-128s: n = 16, h = 63, d = 7, a = 12, k = 14 -> (1 + 182 + 63 + 245)·16 = 7856",
        },
        {
            "title": "Hybrid key combiner used in this course",
            "equation": "K = HKDF-SHA-256(salt = empty, IKM = ss_PQ ‖ ss_T, info = label ‖ transcript, 32 bytes)",
            "symbols": "ss_PQ: ML-KEM shared secret; ss_T: X25519 shared secret; label: \"hybrid-demo-v1\"; "
                       "transcript: hash of the exchanged keys and ciphertexts",
            "assumptions": "fixed-length 32-byte secrets in an order fixed by the protocol; the transcript binds the "
                           "ciphertexts as SP 800-227 recommends",
            "example": "RFC 7748 X25519 secret and ACVP ML-KEM-768 secret with the demo transcript -> 0f0bb01c…a8b1",
        },
    ],
    "lab": {
        "tool": "pqc-algorithms",
        "preset": {"algorithm": "ML-KEM-768", "message": "pq hello", "tamper": False, "hybrid": False, "iterations": 3},
        "title": "ML-KEM, ML-DSA and SLH-DSA workbench",
        "brief": "Run real ML-KEM, ML-DSA and SLH-DSA operations from a standardized implementation in your browser, "
                 "compare key, ciphertext and signature sizes and timings, watch implicit rejection and failed "
                 "verification after tampering, and combine X25519 with ML-KEM-768.",
    },
    "steps": [
        "With **Algorithm** ML-KEM-768 press **Run**. Note the 1184-byte encapsulation key and the 1088-byte "
        "ciphertext, and check that both sides hold the same 32-byte shared secret.",
        "Tick **Tamper with the ciphertext or signature** and press **Run**. Decapsulation still returns a 32-byte "
        "key, but it differs from the sender's key, and no error is reported (implicit rejection).",
        "Untick tampering, tick **Hybrid with X25519** and press **Run**. The X25519 and ML-KEM-768 secrets are "
        "combined with HKDF-SHA-256 into one key; write down what each part protects against.",
        "Set **Algorithm** to ML-DSA-65, type your own **Message** and press **Run**; then tick **Tamper with the "
        "ciphertext or signature** and run again. Compare the 1952-byte public key and 3309-byte signature with "
        "ML-DSA-44 and ML-DSA-87.",
        "Set **Algorithm** to SLH-DSA-SHA2-128f and **Runs** to 1, press **Run**, and compare its 32-byte public key, "
        "17088-byte signature and signing time with ML-DSA-65.",
        "Set **Runs** to 5, choose ML-KEM-512, press **Run** and then **Compare** to pin it. Run ML-KEM-768 and "
        "ML-KEM-1024 next to it to see how sizes and median times grow with the security category.",
    ],
    "expected": "With the preset, ML-KEM-768 shows a 1184-byte encapsulation key and a 1088-byte ciphertext, and "
                "both parties derive the same 32-byte shared secret. With tampering on, decapsulation returns a "
                "different 32-byte key instead of an error. ML-DSA-65 shows a 1952-byte public key and a 3309-byte "
                "signature that fails verification once tampered, and SLH-DSA-SHA2-128f a 32-byte public key with a "
                "17088-byte signature and noticeably slower signing.",
    "challenge": {
        "task": "Design a post-quantum migration strategy for Lumen Relay, a fictional secure messaging and "
                "file-transfer service with mobile clients, a TLS 1.3 API, a code-signing pipeline for app "
                "updates and a 10-year message archive. Choose algorithms and parameter sets, describe the hybrid "
                "phase and the later move to post-quantum only, and list the implementation and interoperability "
                "risks.",
        "acceptance": [
            "Key establishment: X25519MLKEM768 (RFC 10024) for TLS and a hybrid KEM for archive keys, with the "
            "combiner, its inputs and the order of the secrets specified (SP 800-227).",
            "Signatures: ML-DSA for certificates and app updates with a reasoned parameter set, and SLH-DSA or "
            "LMS/XMSS considered for a long-lived code-signing root.",
            "A size budget for the handshake, the certificate chain and per-message overhead, computed from the "
            "FIPS 203, 204 and 205 sizes, with its effect on mobile clients.",
            "Implementation rules: vetted FIPS 203/204/205 implementations, constant-time code, seed and key "
            "storage, encapsulation-key checks and hedged signing.",
            "Crypto-agility and timeline: negotiation with downgrade protection, the exit from hybrids, and "
            "completion before quantum-vulnerable algorithms are disallowed after 2035 (NIST IR 8547).",
            "Only final standards in production: FN-DSA (FIPS 206) and HQC (FIPS 207) appear as future options, "
            "not deployed components.",
        ],
    },
    "practice": [
        _q(
            PQA + "-p1", PQA + "-1",
            "Which ML-KEM parameter set does NIST IR 8547 recommend as the default?",
            [
                "ML-KEM-512, because it is the fastest",
                "ML-KEM-1024, because category 5 is required for all data",
                "ML-KEM-768, which offers a large security margin at a reasonable cost",
                "None: NIST recommends HQC instead",
            ],
            "c",
            "IR 8547 names ML-KEM-768 (category 3) as the default and allows the other sets where it is "
            "impractical or more security is required; some national-security profiles mandate ML-KEM-1024. "
            "HQC is selected but its standard is not final.",
        ),
        _q(
            PQA + "-p2", PQA + "-3",
            "A firmware-signing root signs a few releases a year, and its signatures are shipped to millions of "
            "devices. Which SLH-DSA set fits best?",
            [
                "SLH-DSA-SHA2-128s: slow signing does not matter for rare signatures, and its 7856-byte "
                "signatures are less than half of 128f's 17088 bytes",
                "SLH-DSA-SHA2-128f, because its signatures are the smallest",
                "Either one, because 's' and 'f' sets have equal signature sizes",
                "Neither, because SLH-DSA cannot sign binary files",
            ],
            "a",
            "The 's' sets trade signing speed for smaller signatures, which suits rare signing and wide "
            "distribution. Both sets of the same category have the same 32-byte public key and the same "
            "security claim.",
        ),
        _q(
            PQA + "-p3", PQA + "-4",
            "Why does SP 800-227 encourage key combiners that also take the ciphertexts, rather than KDF(K₁, K₂) "
            "alone?",
            [
                "Because the ciphertexts are secret and add entropy to the key",
                "Because KDFs cannot accept two inputs",
                "Because FIPS 140 validation forbids hashing keys",
                "Because without them the combined KEM can lose security against chosen-ciphertext attacks when "
                "one component is weak, whatever KDF is used",
            ],
            "d",
            "Ciphertexts are public; binding them (and a domain separator) ties the key to the exact exchange, "
            "which preserves IND-CCA security if at least one component KEM is IND-CCA. TLS achieves the same "
            "binding through its transcript.",
        ),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            _q(
                PQA + "-e1", PQA + "-2",
                "What are the public key and signature sizes of ML-DSA-65?",
                ["1312 and 2420 bytes", "1952 and 3309 bytes", "2592 and 4627 bytes", "32 and 17088 bytes"],
                "b",
                "FIPS 204 lists 1952-byte public keys and 3309-byte signatures for ML-DSA-65. 1312/2420 belong to "
                "ML-DSA-44, 2592/4627 to ML-DSA-87, and 32/17088 to SLH-DSA-SHA2-128f.",
            ),
            _q(
                PQA + "-e2", PQA + "-1",
                "Why does ML-KEM decapsulation re-encrypt the decrypted message and compare the ciphertexts?",
                [
                    "To compress the ciphertext before storing it",
                    "To check that the encapsulation key is in the right format",
                    "To detect ciphertexts that were not produced honestly; on a mismatch it returns a pseudorandom "
                    "key derived from z, which removes the validity oracle that chosen-ciphertext attacks need",
                    "To measure the error and correct it",
                ],
                "c",
                "This is the Fujisaki–Okamoto re-encryption check. It turns the passively secure K-PKE into an "
                "IND-CCA2 KEM, and implicit rejection means an attacker never sees whether a crafted ciphertext "
                "decrypted correctly.",
            ),
            _q(
                PQA + "-e3", PQA + "-3",
                "What must an operator of LMS or XMSS (SP 800-208) guarantee that SLH-DSA does not require?",
                [
                    "That no one-time key index is ever used twice, even after backups, restores or failover",
                    "That the hash function is SHA-3",
                    "That signatures are encrypted before they are sent",
                    "That the public key is longer than 64 bytes",
                ],
                "a",
                "Stateful hash-based signatures fail if a one-time key signs two messages. Keeping the counter "
                "correct across copies of the key is an operational burden; SLH-DSA's stateless design removes it.",
            ),
            _q(
                PQA + "-e4", PQA + "-4",
                "Which statement about FN-DSA and HQC is correct in December 2026?",
                [
                    "Both are final standards, published together with FIPS 203",
                    "FN-DSA replaces ML-DSA in NIST IR 8547",
                    "HQC was withdrawn after an attack in 2025",
                    "Both were selected by NIST, but their standards (FIPS 206 and FIPS 207) are not final, so "
                    "production systems should not depend on them yet",
                ],
                "d",
                "FN-DSA (from Falcon) and HQC (selected in March 2025 as a code-based alternative to ML-KEM) are "
                "still being standardized. Agile designs can add them once the final FIPS appear.",
            ),
            _q(
                PQA + "-e5", PQA + "-2",
                "A device's random number generator starts repeating values. Why is this less dangerous for ML-DSA "
                "in hedged mode than for ECDSA?",
                [
                    "ML-DSA does not use randomness at all",
                    "ML-DSA's hedged signing also hashes a secret key value and the message, so it degrades to the "
                    "secure deterministic variant, while an ECDSA nonce reused for two messages reveals the private key",
                    "ECDSA signatures are larger",
                    "ML-DSA verifiers reject signatures made with repeated randomness",
                ],
                "b",
                "In ML-DSA the per-signature mask comes from a hash of K, rnd and the message representative, so a "
                "repeated rnd with a new message still gives a fresh mask. ECDSA's nonce k must be unique and "
                "secret; two signatures with the same k leak the key by simple algebra.",
            ),
        ],
    },
    "sources": [
        {"title": "NIST FIPS 203: Module-Lattice-Based Key-Encapsulation Mechanism Standard",
         "url": "https://csrc.nist.gov/pubs/fips/203/final"},
        {"title": "NIST FIPS 204: Module-Lattice-Based Digital Signature Standard",
         "url": "https://csrc.nist.gov/pubs/fips/204/final"},
        {"title": "NIST FIPS 205: Stateless Hash-Based Digital Signature Standard",
         "url": "https://csrc.nist.gov/pubs/fips/205/final"},
        {"title": "NIST SP 800-227: Recommendations for Key-Encapsulation Mechanisms (September 2025)",
         "url": "https://csrc.nist.gov/pubs/sp/800/227/final"},
        {"title": "RFC 10024: Post-Quantum Traditional (PQ/T) Hybrid Key Agreement Mechanisms for TLS 1.3",
         "url": "https://www.rfc-editor.org/rfc/rfc10024"},
    ],
}


# ---------------------------------------------------------------------------------------------------
# Course 28 — Multi-Party Computation
# ---------------------------------------------------------------------------------------------------
MPCC = "crypto-multiparty-computation"

MPC = {
    "id": MPCC,
    "version": 1,
    "order": 28,
    "level": "expert",
    "category": "privacy",
    "title": "Multi-Party Computation",
    "summary": "Compute on private inputs without pooling them: the ideal/real security definition, additive "
               "and Shamir sharing, Beaver triples, Yao's garbled circuits with oblivious transfer, and the "
               "trust and output-leakage limits of real deployments.",
    "difficulty": "Advanced",
    "minutes": 100,
    "prerequisites": ["crypto-secret-sharing"],
    "objectives": [
        "Define secure computation with the ideal/real paradigm and tell semi-honest from malicious adversaries",
        "Compute sums and averages on additive and Shamir shares and explain why multiplication needs "
        "interaction or Beaver triples",
        "Explain how Yao's garbled circuits use oblivious transfer, point-and-permute and free-XOR",
        "Assess trust assumptions, collusion thresholds and output leakage before deploying an MPC workflow",
    ],
    "lessons": [
        {
            "id": MPCC + "-1",
            "title": "Secure multi-party computation foundations",
            "paragraphs": [
                "Secure multi-party computation (MPC) lets n parties with private inputs x₁ … xₙ compute an "
                "agreed function f(x₁, …, xₙ) so that each party learns the output and nothing else. Yao posed "
                "the question in 1982 with two millionaires who want to know who is richer, and general "
                "protocols for any function followed between 1986 and 1988. The running example of this course "
                "has three fictional clinics, Alder, Birch and Cedar, that want their average salary without "
                "showing anyone an individual salary. MPC replaces a trusted third party with a protocol: no "
                "central place ever collects all inputs, so there is no single database to breach or misuse.",
                "Security is defined with the ideal/real paradigm. In the ideal world, every party hands its "
                "input to an incorruptible trusted party, which computes f and returns the output. A real "
                "protocol is secure if, for every attack on it, some attack in the ideal world achieves the "
                "same. The proof builds a simulator: given only the corrupted parties' inputs and outputs, it "
                "must produce their view, meaning the messages and randomness they would see, so that it cannot "
                "be told apart from a real run. If such a simulator exists, the real messages teach the "
                "attackers nothing beyond the output. The definition also fixes which parties may be corrupted "
                "and when.",
                "Adversaries come in two main strengths. A semi-honest, or honest-but-curious, party follows the "
                "protocol and later studies everything it saw. A malicious party may deviate in any way: send "
                "inconsistent shares, change its input halfway or stop early. Protection against malicious "
                "parties needs extra machinery, such as message authentication codes on shares, zero-knowledge "
                "proofs or cut-and-choose, and usually costs several times more. Neither model stops a party "
                "from entering a false input, because the trusted party of the ideal world cannot check that "
                "either. MPC also leaves the output itself unprotected, so choosing f is part of the security "
                "design.",
            ],
            "example": "Ideal world: Alder -> 82000, Birch -> 95000, Cedar -> 72000 -> trusted party -> everyone receives 83000\n"
                       "Real world (lesson 2): each clinic sends out random-looking shares, adds what it holds and publishes one local sum\n"
                       "Simulator for Alder, given only 82000 and 83000: picks the shares Alder receives uniformly at random,\n"
                       "  computes Alder's own local sum, and picks the other two local sums at random so that all three add to 249000\n"
                       "The simulated view has the same distribution as the real one, so Alder learns only what the output implies:\n"
                       "  Birch + Cedar = 249000 − 82000 = 167000",
            "pitfall": "Assuming MPC hides everything about the inputs. It hides only what the output does not "
                       "reveal, and it does not stop a party from entering a false input; validate inputs and design "
                       "the released output with care.",
            "question": _q(
                MPCC + "-1-q", MPCC + "-1",
                "In the ideal/real paradigm, when is a protocol for the clinics' average called secure?",
                [
                    "When everything the corrupted parties see in the real protocol could be simulated from their "
                    "own inputs and the output alone, as if a trusted party had computed the average",
                    "When no party can compute anything at all from the output",
                    "When every message is encrypted with AES-256",
                    "When the protocol finishes in a single round of messages",
                ],
                "a",
                "The definition compares the real execution with an ideal one in which a trusted party computes "
                "f. If a simulator can produce the corrupted parties' view from their inputs and outputs, the "
                "protocol leaks nothing beyond the output. Encryption and round counts are separate properties.",
            ),
        },
        {
            "id": MPCC + "-2",
            "title": "Secret sharing in distributed computation",
            "paragraphs": [
                "Additive secret sharing splits a value x into n shares that add up to x modulo m: the dealer "
                "picks n − 1 shares uniformly at random and sets the last one to x minus their sum. Any n − 1 "
                "shares are uniformly random and independent of x, so only all n shares together reveal it. "
                "Linear operations work share by share without any messages. If parties hold shares of x and y, "
                "adding their own shares gives shares of x + y, multiplying by a public constant scales the "
                "secret, and one chosen party adds a public constant. This is enough for sums, averages and "
                "other weighted totals.",
                "The private average uses exactly this. Each clinic splits its salary into three shares, keeps "
                "one and sends one to each other clinic over a private, authenticated channel. Each clinic adds "
                "the three shares it holds into a local sum, which on its own looks random, and publishes it. "
                "The sum of the local sums modulo m is the total, and dividing by three in public gives the "
                "average. The modulus must exceed the largest possible total, or the result wraps without any "
                "warning. Shamir's scheme supports the same local additions: adding shares of degree-t "
                "polynomials gives shares of their sum, and any t + 1 parties can reconstruct it.",
                "Multiplication is different. The product of two additive sharings contains cross terms sᵢ·tⱼ "
                "held by different parties, and the product of two Shamir shares lies on a polynomial of degree "
                "2t, which needs 2t + 1 points and a resharing step to bring the degree back to t. Both need "
                "interaction. Beaver's 1991 technique moves most of the work to a preprocessing phase that "
                "produces shares of random triples (a, b, c) with c = a·b. Online, the parties open d = x − a "
                "and e = y − b, which reveal nothing because a and b are random and used once, and compute "
                "shares of x·y locally. Triples come from oblivious transfer, as in MASCOT, or from homomorphic "
                "encryption, as in SPDZ.",
            ],
            "example": "Additive shares mod 1000000 (row = clinic, column = party that receives the share)\n"
                       "               to Alder   to Birch   to Cedar   sum\n"
                       "Alder 82000    178378     613207     290415     1082000 -> 82000\n"
                       "Birch 95000    404551     912637     777812     2095000 -> 95000\n"
                       "Cedar 72000    905120     66044      100836     1072000 -> 72000\n"
                       "local sums:    1488049 -> 488049, 1591888 -> 591888, 1169063 -> 169063\n"
                       "total = 488049 + 591888 + 169063 = 1249000 -> 249000; average = 249000 / 3 = 83000\n"
                       "Beaver triple mod 97: x = 12, y = 30, (a, b, c) = (5, 7, 35) -> d = 7, e = 23\n"
                       "x·y = 35 + 7·7 + 23·5 + 7·23 = 360 = 69 (mod 97), and 12·30 = 360 as well",
            "pitfall": "Choosing a share modulus smaller than the largest possible total. The sum wraps modulo m "
                       "and the reconstructed average is wrong without any error message.",
            "question": _q(
                MPCC + "-2-q", MPCC + "-2",
                "Parties hold additive shares of x and y. Which result can they compute without exchanging any "
                "messages?",
                [
                    "Shares of x·y, by multiplying their own shares of x and y",
                    "Whether x is larger than y",
                    "Shares of x + y or of 3·x + 5, by adding and scaling their own shares, with one party adding "
                    "the constant",
                    "The value of x, from any single share",
                ],
                "c",
                "Addition and multiplication by public constants are linear, so each party applies them to its own "
                "shares, and one party adds a public constant. Products and comparisons need interaction, for "
                "example Beaver triples, and one share reveals nothing about x.",
            ),
            "checks": [
                {"fn": "math.mod", "args": ["1072000", "1000000"], "expect": "72000"},
                {"fn": "math.mod", "args": ["1488049", "1000000"], "expect": "488049"},
                {"fn": "math.mod", "args": ["1591888", "1000000"], "expect": "591888"},
                {"fn": "math.mod", "args": ["1169063", "1000000"], "expect": "169063"},
                {"fn": "math.mod", "args": ["1249000", "1000000"], "expect": "249000"},
                {"fn": "math.mod", "args": ["360", "97"], "expect": "69"},
            ],
        },
        {
            "id": MPCC + "-3",
            "title": "Garbled circuits and oblivious transfer",
            "paragraphs": [
                "Yao's garbled circuits let two parties compute a Boolean circuit. The garbler picks two random "
                "labels, for example 128-bit strings, for every wire: one stands for 0 and one for 1. For each "
                "gate it encrypts the correct output label under every pair of input labels, shuffles the four "
                "rows and sends these garbled tables together with the labels of its own input bits. The "
                "evaluator also needs one label per wire for its own inputs. It gets them through oblivious "
                "transfer (OT): the garbler offers both labels, the evaluator receives exactly the one for its "
                "bit, the garbler does not learn which, and the evaluator learns nothing about the other.",
                "The evaluator then works through the circuit gate by gate. With one label for each input wire "
                "it can open exactly one row of each table and obtain one output label, a random string that "
                "does not reveal which bit it encodes. A decoding table for the output wires turns the final "
                "labels into the result. The protocol needs a constant number of rounds whatever the circuit "
                "depth, but communication grows with the circuit size. OT extension, made practical by Ishai, "
                "Kilian, Nissim and Petrank in 2003, makes millions of OTs cheap: a few base OTs use public-key "
                "operations, and the rest need only symmetric cryptography.",
                "Optimizations make garbling practical. With point-and-permute, each label carries a random "
                "permute bit and the rows are ordered by these bits, so the evaluator decrypts only the indicated "
                "row and the bit reveals nothing about the value. With free-XOR, every 1-label equals the 0-label "
                "XOR a global secret offset R, so XOR gates need no table: the evaluator XORs its two labels. "
                "Half-gates reduce each AND gate to two ciphertexts, 32 bytes with 128-bit labels, which is why "
                "cost is counted in AND gates. Basic Yao is secure against a semi-honest garbler only; a "
                "malicious garbler could garble a different function, which cut-and-choose or authenticated "
                "garbling prevents.",
            ],
            "example": "Wire labels (random 128-bit strings, last bit = permute bit p): a: A0, A1   b: B0, B1   output: C0, C1\n"
                       "Row for inputs (a, b): H(A_a ‖ B_b ‖ gate id) ⊕ C_(a AND b), stored at position 2·p(A_a) + p(B_b)\n"
                       "Garbler's bit a = 1: it sends A1. Evaluator's bit b = 0: it receives B0 by oblivious transfer\n"
                       "Evaluator decrypts only row 2·p(A1) + p(B0) and gets C0; the decoding table maps C0 to 0\n"
                       "AND(1, 0) = 0, and the evaluator never sees A0, B1 or C1\n"
                       "Free-XOR: A1 = A0 ⊕ R and B1 = B0 ⊕ R, so an XOR gate outputs A_a ⊕ B_b with no table",
            "pitfall": "Reusing a garbled circuit or its wire labels for a second evaluation. The evaluator may then "
                       "hold both labels of a wire and decode intermediate values; garble a fresh circuit for every "
                       "run.",
            "question": _q(
                MPCC + "-3-q", MPCC + "-3",
                "What does oblivious transfer provide in Yao's protocol?",
                [
                    "It lets the garbler learn the evaluator's input bits",
                    "It gives the evaluator the label for each of its own input bits, without the garbler learning "
                    "the bits and without the evaluator learning the other labels",
                    "It encrypts the output decoding table",
                    "It removes the need for garbled tables",
                ],
                "b",
                "1-out-of-2 OT is the building block: the receiver gets exactly one of the sender's two messages "
                "and the sender does not learn which. Holding only one label per wire keeps every intermediate "
                "value hidden from the evaluator.",
            ),
        },
        {
            "id": MPCC + "-4",
            "title": "Secure computation protocols and trust assumptions",
            "paragraphs": [
                "Every MPC deployment rests on stated trust assumptions. The first is how many parties may "
                "collude. With an honest majority, at most t < n/2 corrupted parties, there are protocols with "
                "information-theoretic security, and with a broadcast channel the honest parties are even "
                "guaranteed to receive the output. With a dishonest majority, up to n − 1 corrupted parties, "
                "protocols need computational assumptions such as oblivious transfer and usually offer security "
                "with abort: a cheater can stop the protocol, possibly after seeing the output. The second "
                "assumption is the adversary model, semi-honest or malicious, and the third is that channels "
                "are private and authenticated, for example with TLS.",
                "A correct protocol still reveals its output, and the output can reveal inputs. With three "
                "clinics, each one learns the sum of the other two salaries, and two colluding clinics learn the "
                "third: 3 × 83000 − 82000 − 95000 = 72000. With two parties, the average reveals the other input "
                "completely. Repeated queries make this worse: comparing a result with and without one "
                "organization isolates its value, a differencing attack. Controls work on the function, not on "
                "the protocol: minimum group sizes, rounding or bucketing, noise from differential privacy added "
                "inside the computation, and limits on how many queries can be asked.",
                "Practical systems often use a few computation servers run by independent organizations, with "
                "inputs secret-shared among them, as in two-server deployments of the Prio system for private "
                "aggregate statistics. Non-collusion is then an organizational promise backed by contracts, separate "
                "infrastructure and audits, not a mathematical fact. Inputs need range checks, because a party "
                "that submits a salary of minus one million distorts the result undetected; Prio adds "
                "lightweight proofs for this. Plan for parties that drop out, record which software version ran, "
                "and use reviewed frameworks rather than custom code. NIST's multi-party threshold cryptography "
                "project, with its first call for threshold schemes in 2026, shows the standards side.",
            ],
            "example": "Exact average published: 83000 -> total = 3 × 83000 = 249000\n"
                       "Alder alone learns Birch + Cedar = 249000 − 82000 = 167000\n"
                       "Alder and Birch together learn Cedar = 249000 − 82000 − 95000 = 72000\n"
                       "With only two parties: other input = 2 × average − own input\n"
                       "Differencing: total with Cedar 249000, total of a second query without Cedar 177000 -> Cedar = 72000\n"
                       "Trust model to write down: n = 3, privacy against up to 2 semi-honest colluders, no protection of the output",
            "pitfall": "Treating 'non-colluding servers' as a technical guarantee. It is an organizational "
                       "assumption: if one company, cloud account or legal authority controls enough servers, the "
                       "privacy argument fails.",
            "question": _q(
                MPCC + "-4-q", MPCC + "-4",
                "Three clinics use a correct MPC protocol and publish their exact average salary. Alder and Birch "
                "compare notes afterwards. What can they learn?",
                [
                    "Nothing, because MPC hides all inputs",
                    "Only the average, which everyone knows",
                    "Cedar's shares, but not Cedar's salary",
                    "Cedar's salary, 3 × 83000 − 82000 − 95000 = 72000, from the output and their own inputs",
                ],
                "d",
                "Output leakage lies outside the protocol's protection: the ideal functionality itself reveals the "
                "sum. Larger groups, coarser outputs, differential-privacy noise or query limits reduce what the "
                "outputs reveal.",
            ),
        },
    ],
    "formulas": [
        {
            "title": "Additive sharing and the private sum",
            "equation": "x = s₁ + s₂ + … + sₙ mod m;  Lᵢ = Σⱼ s(j, i) mod m;  total = Σᵢ Lᵢ mod m",
            "symbols": "x: one party's input; s(j, i): the share of input j held by party i; Lᵢ: party i's local "
                       "sum; m: share modulus, larger than any possible total",
            "assumptions": "semi-honest parties and private, authenticated channels; any n − 1 shares of an input "
                           "are uniformly random",
            "example": "local sums 488049, 591888 and 169063 mod 1000000 -> total 249000, average 83000",
        },
        {
            "title": "Beaver multiplication",
            "equation": "d = x − a, e = y − b (both opened);  x·y = c + d·b + e·a + d·e mod p",
            "symbols": "(a, b, c) with c = a·b: a random triple, secret-shared in preprocessing; d, e: public "
                       "masked differences",
            "assumptions": "each triple is used for exactly one multiplication; the d·e term is added by one party",
            "example": "x = 12, y = 30, (a, b, c) = (5, 7, 35) mod 97 -> d = 7, e = 23, x·y = 360 = 69 mod 97",
        },
        {
            "title": "Shamir shares add locally",
            "equation": "share of a + b at point i = f(i) + g(i);  secret = Σᵢ λᵢ·yᵢ with λᵢ = Πⱼ≠ᵢ xⱼ / (xⱼ − xᵢ) mod p",
            "symbols": "f, g: degree-t sharing polynomials with f(0) = a, g(0) = b; (xᵢ, yᵢ): t + 1 shares; "
                       "λᵢ: Lagrange coefficients at 0",
            "assumptions": "products of shares have degree 2t and need 2t + 1 points plus resharing",
            "example": "f(x) = 20 + 7x, g(x) = 35 + 60x mod 97: share sums 25, 92, 62; parties 1 and 2: 2·25 − 92 = −42 = 55 = 20 + 35",
        },
    ],
    "lab": {
        "tool": "mpc",
        "preset": {"panel": "average", "salaries": "82000,95000,72000", "modulus": "4294967296", "seed": 4,
                   "collude": "none", "andA": 1, "andB": 0},
        "title": "Private salary average and a garbled AND gate",
        "brief": "Three fictional clinics, Alder, Birch and Cedar, compute their combined average salary from "
                 "additive shares without revealing any individual salary. Follow input sharing, local "
                 "computation, message exchange and reconstruction, inspect each party's view and what colluders "
                 "learn, then evaluate one garbled AND gate.",
    },
    "steps": [
        "On **Private average** keep the preset (**Salaries** 82000,95000,72000 and **Share modulus** 4294967296) "
        "and press **Step** to watch each clinic split its salary into three shares and send two of them away.",
        "Keep pressing **Step** through local computation, message exchange and reconstruction. Check that the "
        "local sums look random but add up to 249000 modulo the share modulus, which gives an average of 83000.",
        "Open each party's view and confirm that every share it received looks like a random number. Change "
        "**Seed** and press **Run**: all shares change, but the total and the average stay the same.",
        "Set **Collusion** to two and press **Run**. Read what Alder and Birch learn together: their own salaries "
        "and the output give Cedar's salary, 72000, although no protocol message contained it.",
        "Set **Share modulus** to 131072 and press **Run**. Each salary fits, but the total wraps to 249000 mod "
        "131072 = 117928 and the average is wrong; note why the modulus must exceed the largest possible total, then press **Reset**.",
        "Switch to **Garbled AND gate**, set **Input a** to 1 and **Input b** to 0, and press **Step**. Follow the "
        "four garbled rows, see the evaluator decrypt the one row chosen by the permute bits, and check that the "
        "output decodes to 0.",
    ],
    "expected": "With the preset, every party's shares and local sum look random, yet the published local sums add "
                "to 249000 modulo 4294967296 and the reconstructed average is 83000. A new seed changes every share "
                "but not the result. With collusion set to two, Alder and Birch learn Cedar's salary of 72000 from "
                "the output alone. The garbled AND gate with inputs 1 and 0 opens one row and outputs 0.",
    "challenge": {
        "task": "Design a privacy-preserving collaborative analytics workflow for four fictional regional "
                "hospitals, Fernhill, Oakridge, Pinebrook and Willowmere, that want monthly readmission rates by "
                "age group and the average length of stay without sharing patient-level records. Specify the "
                "computation, the parties and servers, the protocol family, the trust model, input validation and "
                "output controls, and explain what the design does not protect.",
        "acceptance": [
            "The exact functions and released outputs are specified, including their granularity and how often "
            "they are computed.",
            "The architecture names who runs each computation server, the sharing scheme or garbling approach, "
            "and how inputs reach the servers over authenticated channels.",
            "The trust model states the collusion threshold, semi-honest or malicious security, and what happens "
            "when a party aborts or drops out.",
            "Input validation (range checks or proofs) and output controls (minimum group sizes, rounding or "
            "differential privacy, query limits) are justified with a worked leakage example.",
            "Operations are covered: reviewed frameworks rather than custom primitives, version records, "
            "audits, and contracts that back the non-collusion assumption.",
            "Residual risks are listed honestly, including output leakage, false inputs and the cost of malicious "
            "security.",
        ],
    },
    "practice": [
        _q(
            MPCC + "-p1", MPCC + "-2",
            "Why does multiplying additive shares need extra machinery such as Beaver triples?",
            [
                "Because adding shares is not allowed in MPC",
                "Because shares must be encrypted before they can be multiplied",
                "Because multiplication is slower than addition on computers",
                "Because the product of two parties' own shares is not a share of x·y: the cross terms sᵢ·tⱼ held "
                "by different parties are missing",
            ],
            "d",
            "x·y = Σᵢ Σⱼ sᵢ·tⱼ contains products of shares held by different parties. A Beaver triple supplies "
            "shares of a random product c = a·b and lets the parties finish after opening two masked values.",
        ),
        _q(
            MPCC + "-p2", MPCC + "-1",
            "How does a malicious adversary differ from a semi-honest one?",
            [
                "It may deviate from the protocol, for example by sending inconsistent shares, changing its input "
                "or aborting, while a semi-honest party follows the protocol and only studies what it sees",
                "It only listens to network traffic and never takes part in the protocol",
                "It must control a majority of the parties",
                "It can break AES and SHA-256",
            ],
            "a",
            "Semi-honest security protects against curious parties that follow the rules. Malicious security "
            "needs extra checks, such as MACs on shares in SPDZ or cut-and-choose in garbling, and costs more.",
        ),
        _q(
            MPCC + "-p3", MPCC + "-3",
            "Why are XOR gates 'free' in free-XOR garbling?",
            [
                "Because XOR gates are removed from the circuit before garbling",
                "Because the garbler computes XOR gates in the clear and sends the results",
                "Because every 1-label equals its 0-label XOR a global secret offset R, so XORing the two input "
                "labels gives the correct output label without any garbled table",
                "Because the evaluator learns the input bits of XOR gates",
            ],
            "c",
            "With a common offset R, A_a ⊕ B_b = A0 ⊕ B0 ⊕ (a ⊕ b)·R, which is exactly the output label for "
            "a ⊕ b. Only AND gates need tables, which is why garbling cost is counted in AND gates.",
        ),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            _q(
                MPCC + "-e1", MPCC + "-1",
                "In a simulation-based security proof, what is the simulator given?",
                [
                    "The inputs of all parties",
                    "Only the corrupted parties' inputs and outputs",
                    "The honest parties' shares",
                    "Nothing at all, not even the output",
                ],
                "b",
                "If the corrupted parties' view can be produced from their own inputs and outputs alone, the real "
                "protocol leaks nothing more. Giving the simulator honest inputs would make the definition "
                "meaningless.",
            ),
            _q(
                MPCC + "-e2", MPCC + "-4",
                "Which measure reduces what published results reveal about one organization's input?",
                [
                    "Protecting the network links with TLS",
                    "Switching from additive to Shamir sharing",
                    "Choosing a larger share modulus",
                    "Releasing results only for groups above a minimum size, coarsening them or adding calibrated "
                    "noise inside the computation, and limiting repeated queries",
                ],
                "d",
                "TLS, the sharing scheme and the modulus protect the computation, not the output. Output leakage "
                "is controlled by what is computed and released: group sizes, rounding, differential privacy and "
                "blocking differencing queries.",
            ),
            _q(
                MPCC + "-e3", MPCC + "-2",
                "The clinics set the share modulus to 131072 for salaries 82000, 95000 and 72000. What happens?",
                [
                    "The total wraps to 249000 mod 131072 = 117928, so the reconstructed average is wrong and no "
                    "error is reported",
                    "The protocol becomes more secure because shares are shorter",
                    "Shares become shorter but the average is still exact",
                    "The protocol rejects the inputs automatically",
                ],
                "a",
                "Additive sharing computes sums modulo m. The modulus must exceed the largest possible total, here "
                "three times the largest valid salary, or the result silently wraps.",
            ),
            _q(
                MPCC + "-e4", MPCC + "-3",
                "What does point-and-permute achieve in a garbled gate?",
                [
                    "It hides which gate type is used",
                    "It lets the evaluator decrypt all four rows",
                    "A random permute bit in each label tells the evaluator which single row to decrypt, and the "
                    "bit reveals nothing about the wire's value",
                    "It removes the need for oblivious transfer",
                ],
                "c",
                "Rows are sorted by the labels' permute bits, which are random with respect to the values. The "
                "evaluator decrypts one row instead of trying four and learns nothing from the row position.",
            ),
            _q(
                MPCC + "-e5", MPCC + "-4",
                "A five-party protocol based on Shamir sharing assumes an honest majority. What does that mean, "
                "and what does it allow?",
                [
                    "At least one of the five parties is honest, and only security with abort is possible",
                    "At most two of the five parties are corrupted (t < n/2), which allows information-theoretic "
                    "protocols and, with a broadcast channel, guaranteed output delivery",
                    "All five parties must be honest for the protocol to work",
                    "Corrupted parties cannot read their own shares",
                ],
                "b",
                "With t < n/2, shared values can be multiplied and reshared without computational assumptions, and "
                "the honest parties can finish even if others misbehave. With a dishonest majority, protocols rely "
                "on OT or homomorphic encryption and usually give security with abort.",
            ),
        ],
    },
    "sources": [
        {"title": "Evans, Kolesnikov and Rosulek: A Pragmatic Introduction to Secure Multi-Party Computation (2018)",
         "url": "https://securecomputation.org/"},
        {"title": "Lindell: Secure Multiparty Computation (MPC), IACR ePrint 2020/300",
         "url": "https://eprint.iacr.org/2020/300"},
        {"title": "NIST Multi-Party Threshold Cryptography project",
         "url": "https://csrc.nist.gov/projects/threshold-cryptography"},
        {"title": "NIST IR 8214C: NIST First Call for Multi-Party Threshold Schemes",
         "url": "https://csrc.nist.gov/pubs/ir/8214/c/final"},
    ],
}


COURSES = [POST_QUANTUM, LATTICE, PQC_ALGORITHMS, MPC]
