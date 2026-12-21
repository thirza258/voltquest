# Cryptography Engineering Academy

`/cryptography` teaches cryptography from number representation to post-quantum and research topics in
**32 courses** over four levels, with one interactive lab per course and a cryptography sandbox at
`/sandbox?bench=cryptography`. This document is the binding contract for its content, engine, labs and
verification. Read it before editing `content/cryptography*.json`, `scripts/cryptography_courses/`,
`frontend/src/engine/cryptography/` or `frontend/src/features/cryptography/`.

## 1. Boundaries (read first)

- **Labels, always.** Every lab output carries one of four implementation labels (§9):
  `toy` (educational implementation with teaching parameters), `model` (simplified mathematical or
  timing model), `standard` (a standardized algorithm run by Web Crypto or a maintained open-source
  library cross-checked against published vectors and OpenSSL; `@noble/post-quantum` 0.8 is self-audited,
  not independently audited, and the lab says so), `production` (production-oriented library code that learners run on their own
  machine). A toy is never described as secure for real use.
- **No secrets leave the browser.** Labs never call the backend. Real keys (Web Crypto, `@noble/*`) are
  generated per run, kept in memory, never saved, exported or logged. Private Web Crypto keys are
  non-extractable. Saved and exported experiments contain settings and public outputs only.
- **Bounded.** Every lab validates input sizes and bounds its work (limits in §6). Expensive runs show
  progress or run on demand. No network requests, no host files (a file chosen for hashing is read
  locally and never uploaded), no shell, no arbitrary binaries.
- **Code execution.** Only JavaScript runs in the browser, in a terminating Web Worker with a time limit
  and no network APIs (§8). Python and C companions are downloadable and run on the learner's machine;
  the repository's tests execute them. There is no Rust toolchain in this repository, so no Rust source
  is shipped.
- **Not a credential.** Certificates describe an unproctored self-study pass. Expert projects are
  self-assessed evidence checklists, not graded research.

## 2. Routes

| Route | Page |
| --- | --- |
| `/cryptography` | Academy landing: hero, level cards, progress, roadmap, featured lab, next course, badges, reference library |
| `/cryptography/beginner` · `/intermediate` · `/advanced` · `/expert` | One level's curriculum |
| `/cryptography/:courseId` | One course |
| `/sandbox?bench=cryptography` | The laboratory (`&tool=<toolId>` opens a tool, `&lesson=<courseId>` opens a course's lab preset) |

All routes support the language prefixes of CONTRACTS §38 (`/ja/cryptography/crypto-tls`, …). Level
slugs are checked before course ids, so no course id may equal a level id.

## 3. Levels, progression and badges

| Level | `level` | Platform `difficulty` | Courses | Theme |
| --- | --- | --- | --- | --- |
| Beginner | `beginner` | `Fundamental` | 1–8 | Understand cryptography |
| Intermediate | `intermediate` | `Intermediate` | 9–16 | Implement cryptography |
| Advanced | `advanced` | `Advanced` | 17–24 | Analyze cryptography |
| Expert | `expert` | `Advanced` | 25–32 | Research and engineer cryptographic systems |

`difficulty` stays on the platform's three-step scale (`Fundamental`, `Intermediate`, `Advanced`) that
search, the catalogue and certificates share; the four-step `level` is the academy's own field.

**Unlocking.** Beginner is available immediately. A level is *unlocked* when every course of the level
before it, its capstone included, has a passing exam (80%). Level status (completed, available, locked)
is shown on the landing and level pages and on each course page. It is advisory: course pages, exams and
certificates stay open (platform rule PRD 3.1-AC7: the catalogue is never gated). Ordered credit is
enforced where the platform enforces it, in the `cryptography-engineer` learning path
(`content/paths.json`): modules `beginner` → `intermediate` → `advanced` → `expert` → `capstone`, each
requiring the one before; a pass in a locked module counts once the module unlocks (CONTRACTS §35). A
level is only shown *completed* when it is unlocked and all its exams are passed, so a level can never be
completed out of order.

**Badges** are derived from course progress on every render; they are not stored and grant no XP.

| Badge | Earned when these exams are passed |
| --- | --- |
| Cipher Apprentice | `crypto-classical-ciphers`, `crypto-cryptanalysis-basics` |
| Math Explorer | `crypto-mathematics`, `crypto-number-theory` |
| Hash Guardian | `crypto-hashing-introduction`, `crypto-mac-kdf` |
| Key Architect | `crypto-public-key`, `crypto-digital-signatures`, `crypto-key-management` |
| Protocol Engineer | `crypto-protocols`, `crypto-tls`, `crypto-formal-verification` |
| Security Analyst | `crypto-security-models`, `crypto-side-channels`, `crypto-implementation-security` |
| Quantum Pathfinder | `crypto-post-quantum`, `crypto-lattice`, `crypto-pqc-algorithms` |
| Cryptography Researcher | `crypto-expert-capstone` |

**Applied challenges** are self-assessed: the learner ticks each acceptance criterion (the expert
courses call it a project rubric) and, where the challenge has an exact answer (§4.1 `check`), the
answer box must match. The state is `vq.crypto.challenges.v1` in this browser only
(`features/cryptography/challenges.js`); level pages show the count next to the exams, but only exams
(graded again on the server) decide level status, badges and certificates.

**XP.** The shared learning rewards apply unchanged (LEARNING_REWARDS.md): 10 XP per section read,
5 XP per fully correct practice set, 50 XP for a first exam pass (+25 for a first 100%). PRD §9.3 proposed
different amounts (20 per experiment, 30 per challenge, 150 per capstone); experiments and challenges
are not rewarded, because the shared reward rules only count verified course events.

## 4. Content files

Content is authored in `scripts/cryptography_courses/` and generated by
`python3 scripts/generate_cryptography_json.py`, which validates every rule below and writes:

- `content/cryptography.json` — `{ title, reviewedAt, levels, badges, library, courses }` (studios and
  tools live in the frontend registry, `features/cryptography/lab/registry.js`).
  Registered in `content/course-catalog.json` (CONTRACTS §32), so the backend grades its exams and issues
  certificates. It holds no runnable code.
- `content/cryptography-code.json` — `{ exercises: { <courseId>: Exercise }, companions: { <courseId>:
  [Companion] } }`, loaded only when a course's code section or the sandbox playground opens.

### 4.1 Course

```text
id            "crypto-…", from the list in §5 (lowercase, hyphenated)
version       1
order         1–32
level         beginner | intermediate | advanced | expert
category      short slug (foundations, mathematics, symmetric, public-key, protocols, …)
title         from §5
summary       one or two sentences, 120–260 characters; it is also the page's meta description
difficulty    Fundamental | Intermediate | Advanced (from the level, §3)
minutes       45–120
prerequisites course ids from §5 (may be empty)
objectives    3–5 strings, each starting with a verb ("Compute …", "Explain …")
lessons       exactly 4 Lesson
formulas      0–3 Formula (math-bearing courses need at least 1)
lab           { tool, preset, title, brief }  — tool id from §6; preset keys ⊆ that tool's parameters
steps         4–6 guided-experiment steps, naming the tool's controls exactly as §6 spells them
expected      what the learner observes with the preset (must be true)
challenge     { task, acceptance: [3–6 strings], check?: Check }
practice      exactly 3 Question
exam          { passPercent: 80, questions: exactly 5 Question }
sources       2–5 { title, url } — official standards/RFC pages, the textbook's official site, a project's own site
```

**Lesson:** `{ id: "<courseId>-<n>", title, paragraphs: [2–4 strings of 50–170 words], example,
pitfall, question: Question, checks?: [Check] }`. `example` is a concrete worked example shown in a
monospace block (numbers, a transcript, a short snippet). `pitfall` names one common mistake.

**Question:** `{ id, prompt, options: [{ id: "a"|"b"|"c"|"d", text }] (4 options), answerId,
explanation (≥ 40 characters, says why), lessonId }`. Ids: `<courseId>-<n>-q` for lesson checkpoints,
`<courseId>-p1…p3` for practice, `<courseId>-e1…e5` for the exam. `lessonId` names the lesson that
teaches the answer. Spread correct answers over a–d; no "all of the above".

**Formula:** `{ title, equation, symbols, assumptions, example }`. Plain Unicode mathematics (no LaTeX):
`c ≡ mᵉ (mod n)`, `φ(n) = (p − 1)(q − 1)`. `example` is a worked calculation whose numbers are right.

**Check** (lesson `checks` and challenge `check`):

- Lesson check: `{ fn, args, expect }`. The content test calls the engine function `fn` (§7.2) with
  `args`, converts the result with `String()` and requires it to equal `expect`; `expect` must also appear
  verbatim in the lesson's `example`. Add a check for every number or ciphertext the example derives with
  a function listed in §7.2.
- Challenge check: `{ type: "text" | "number", answer, normalize?: "letters" | "trim" | "lower" , hint }`.
  The lab offers an answer box and reports match / no match. Only for challenges with one exact answer.

### 4.2 Exercise (`cryptography-code.json`)

```text
title        short
prompt       what to implement (2–5 sentences)
entry        name of the function the tests call
async        true when entry returns a Promise (Web Crypto)
starter      guided-mode source: a working skeleton with TODO comments (must fail ≥ 1 test)
template     independent-mode source: only the function signature and a comment
solution     reference solution (must pass every test and hidden test)
hints        2–4 strings
tests        3–6 { name, args, expect }      visible tests
hiddenTests  2–4 { name, args, expect }      challenge-mode tests, shown only as pass/fail
```

Exercises run in the playground (§8): plain JavaScript functions with no imports. Available globals:
`crypto.getRandomValues`, `crypto.subtle`, `TextEncoder`, `TextDecoder`, `BigInt`, `Math`, `JSON`,
`Uint8Array` and friends, `console.log`. Arguments and `expect` are JSON values; a BigInt result is
compared as its decimal string and a `Uint8Array`/`ArrayBuffer` result as lowercase hex. Results must be
deterministic: for randomized operations test a property (decrypt(encrypt(x)) === x → `true`).

### 4.3 Companion (`cryptography-code.json`)

`{ file, language: "python" | "c", requires, run, content }`. Every course has exactly one Python
companion `<courseId>.py`: production-oriented code using the standard library (`hashlib`, `hmac`,
`secrets`) and/or `cryptography` ≥ 50 (pyca; it provides AES-GCM, Ed25519, X25519, HKDF, PBKDF2, Argon2id,
ML-KEM-768/1024 and ML-DSA) for real operations, plus self-checks against published test
vectors (asserts). It prints `PASS <courseId>` as its last line, runs in under 5 s, needs no network and
writes no files. A C companion `<courseId>.c` is added for `crypto-number-theory`,
`crypto-symmetric-encryption` and `crypto-side-channels` only; it compiles with
`cc -std=c11 -O2 -Wall -Wextra -Werror`, runs without arguments and prints `PASS <courseId>` last.
Toy code in a companion says so in a comment at the top.

### 4.4 Writing rules

- Accuracy over flourish. Every number is computed (Python/Node), not recalled. Standards are cited by
  their current revision (§10).
- Explain *why* (the attack, the assumption) as well as *what*. Never present a toy as secure, never
  recommend rolling your own primitive for production.
- Plain English for an international audience: short sentences, terms defined at first use. Keep
  algorithm names, standard identifiers, code and formulas exactly as written (they are not translated).
- No vendor marketing, no real people's names other than the inventors of algorithms and authors of the
  cited standards/books, no real organizations' systems as attack targets. Fictional organizations only.

## 5. Courses

| # | Id | Title | Level | Tool (§6) | Prerequisites |
| --- | --- | --- | --- | --- | --- |
| 1 | `crypto-introduction` | Introduction to Cryptography | beginner | `compare` | — |
| 2 | `crypto-mathematics` | Mathematical Foundations | beginner | `workbench` | 1 |
| 3 | `crypto-classical-ciphers` | Classical Encryption Algorithms | beginner | `ciphers` | 1 |
| 4 | `crypto-cryptanalysis-basics` | Frequency Analysis and Cryptanalysis Fundamentals | beginner | `frequency` | 3 |
| 5 | `crypto-number-theory` | Number Theory for Cryptography | beginner | `number-theory` | 2 |
| 6 | `crypto-randomness` | Randomness and Probability | beginner | `randomness` | 2 |
| 7 | `crypto-hashing-introduction` | Hashing Fundamentals | beginner | `hashing` | 2 |
| 8 | `crypto-beginner-capstone` | Beginner Cryptography Capstone | beginner | `toolkit` | 4, 5, 6, 7 |
| 9 | `crypto-symmetric-encryption` | Symmetric Encryption | intermediate | `aes` | 2 |
| 10 | `crypto-encryption-modes` | Block Cipher Modes and Authenticated Encryption | intermediate | `modes` | 9 |
| 11 | `crypto-public-key` | Public-Key Cryptography | intermediate | `rsa` | 5 |
| 12 | `crypto-digital-signatures` | Digital Signatures | intermediate | `signatures` | 7, 11 |
| 13 | `crypto-mac-kdf` | Message Authentication and Key Derivation | intermediate | `mac-kdf` | 7 |
| 14 | `crypto-key-management` | Secure Randomness and Key Management | intermediate | `key-lifecycle` | 6, 10 |
| 15 | `crypto-protocols` | Cryptographic Protocol Fundamentals | intermediate | `key-exchange` | 11 |
| 16 | `crypto-intermediate-capstone` | Intermediate Cryptography Capstone | intermediate | `secure-messaging` | 10, 12, 13, 14, 15 |
| 17 | `crypto-elliptic-curves` | Elliptic Curve Cryptography | advanced | `elliptic-curves` | 11 |
| 18 | `crypto-security-models` | Formal Cryptographic Security | advanced | `security-games` | 10 |
| 19 | `crypto-zero-knowledge` | Zero-Knowledge Proofs | advanced | `zero-knowledge` | 15 |
| 20 | `crypto-secret-sharing` | Secret Sharing and Threshold Cryptography | advanced | `secret-sharing` | 5 |
| 21 | `crypto-tls` | Authenticated Network Protocols and TLS | advanced | `tls` | 12, 15 |
| 22 | `crypto-side-channels` | Side-Channel Security | advanced | `side-channel` | 9 |
| 23 | `crypto-implementation-security` | Secure Cryptographic Implementation | advanced | `code-review` | 13, 14 |
| 24 | `crypto-advanced-capstone` | Advanced Cryptography Capstone | advanced | `document-exchange` | 17, 18, 21, 22, 23 |
| 25 | `crypto-post-quantum` | Post-Quantum Cryptography Foundations | expert | `pq-compare` | 11, 17 |
| 26 | `crypto-lattice` | Lattice-Based Cryptography | expert | `lattice` | 25 |
| 27 | `crypto-pqc-algorithms` | Modern Post-Quantum Algorithms | expert | `pqc-algorithms` | 26 |
| 28 | `crypto-multiparty-computation` | Multi-Party Computation | expert | `mpc` | 20 |
| 29 | `crypto-homomorphic` | Homomorphic Encryption | expert | `homomorphic` | 11 |
| 30 | `crypto-advanced-constructions` | Advanced Cryptographic Constructions | expert | `constructions` | 7, 19 |
| 31 | `crypto-formal-verification` | Formal Verification and Cryptographic Research | expert | `protocol-analysis` | 18, 21 |
| 32 | `crypto-expert-capstone` | Expert Cryptography Research Capstone | expert | `research` | 27, 28, 29, 30, 31 |

The PRD's topics, labs and challenges for each course (PRD §3–§6) are the course outline: lesson 1–4
follow the PRD's four topics in order.

## 6. Studios and tools

Eight studios (PRD §7.1) group 32 tools, one per course. A tool is `{ id, studio, title, summary,
implementation, defaults, limits, run(params) → result, View }`; its parameters are plain JSON (never key
material). The host (course lab and sandbox) provides the experiment controls **Run**, **Step**,
**Reset**, **Compare**, **Save**, **Load**, **Export** and **Explain** (PRD §7.3). Control labels below
are the exact visible labels; guided steps must use them.

### 6.1 Tool interface

The registry (`features/cryptography/lab/registry.js`) lists studios and tools (id, studio, course,
title, implementation labels) and lazy-loads `lab/studios/<studio>.jsx`, whose `TOOLS` object maps each
tool id to its definition:

```text
params     { name: Field }   Field = { type, label, default, hint?, when?(params), wide?, mono? ,
                                       min?, max?, integer? (number), options? (select | tabs),
                                       maxLength?, pattern?, required? (text | textarea), rows? }
           type: text | textarea | number | select | tabs | checkbox | mapping
validate?  (params) → error string | null      cross-field checks (field bounds are checked by the host)
actions?   [{ id, label, when?(params) }]      extra buttons; run receives ctx.action = id
autoRun?   false for tools that generate real keys or do long work (default: re-run on every change)
run        (params, ctx) → Result | Promise<Result>
           ctx = { action, subtle (Web Crypto or null), randomBytes(n), pause() }
View?      React component ({ result, params, step, setParam, lab }) for the tool's own visualization
explain    [paragraph, …] (2+), shown by Explain
formulas?  [{ title, equation }]
```

```text
Result = {
  summary    one or two sentences (required)
  labels?    implementation labels of this run (default: the registry's)
  metrics?   [{ label, value, unit?, tone?: good | bad | warn, secret? }]
  outputs?   [{ label, value, mono?, tone?, secret? }]
  findings?  [{ tone: good | warn | bad | info, title, detail? }]    security observations
  tables?    [{ title, columns, rows, highlight? }]
  bars?      { title, items: [{ label, value, tone? }], unit?, reference?: [{ value }], referenceLabel? }
  trace?     [{ title, detail?, table? }]   Step walks these one at a time
  visual?    anything the View needs (CryptoKey objects allowed); never saved or exported
  secrets?   [string]   secret values of this run (hex); tests assert none reaches an export
  exportData? replaces the default export of summary, metrics, outputs, findings and tables
}
```

Items with `secret: true` (a private key, a shared secret) are shown with a "secret · never exported"
tag and are dropped from exports; `visual` is never exported; Save stores parameters only. Every tool
must pass `lab/tools.test.js`: defaults valid, run and every action succeed, the export holds none of
`secrets` and no private-key markers, and every course preset is valid for its tool.

### A. Classical Cipher Studio (`classical`)

**`compare`** — Encoding, encryption and hashing (course 1). `toy` + `standard` (SHA-256).
Parameters: `text` ("MEET ME AT NOON", ≤ 200 chars), `shift` (3, 0–25), `columnKey` ("ZEBRA", 2–10 letters).
Controls: **Message**, **Caesar shift**, **Transposition key**, **Try the wrong key**, **Decode Base64**.
Shows side by side: Base64 and hex encodings (reversible without a key), Caesar ciphertext, columnar
transposition ciphertext (substitution vs transposition), SHA-256 digest (fixed 64 hex digits, one-way).
Step walks the Caesar transformation character by character.

**`ciphers`** — Classical cipher playground (course 3). `toy`.
Parameters: `algorithm` (`caesar` | `affine` | `vigenere` | `columnar` | `railfence`), `mode`
(`encrypt` | `decrypt`), `text` ("ATTACK AT DAWN"), `shift` (3), `a` (5), `b` (8), `key` ("LEMON"),
`columnKey` ("ZEBRA"), `rails` (3, 2–8).
Controls: **Algorithm**, **Mode**, **Text**, **Shift**, **Multiplier a**, **Offset b**, **Keyword**,
**Column key**, **Rails**, **Compare all algorithms**.
Rules: Caesar, affine and Vigenère shift the letters A–Z and a–z, keep each letter's case and leave
every other character unchanged; the Vigenère key (letters only, case-insensitive) advances on letters
only. Affine encryption is E(x) = (a·x + b) mod 26 and decryption D(y) = a⁻¹·(y − b) mod 26. Columnar
and rail fence first keep only the letters, uppercased; columnar writes them row by row under the key,
pads the last row with `X`, and reads the columns in alphabetical order of the key letters (ties left to
right); rail fence writes a zigzag over `rails` rows and reads the rows top to bottom. Affine requires gcd(a, 26) = 1 and names the valid values.
Shows the plain/cipher alphabet (Caesar, affine), the per-letter key shift (Vigenère) or the grid
(transpositions). Step highlights one character's transformation.

**`frequency`** — Frequency analysis (course 4). `toy`.
Parameters: `sample` (`caesar` | `vigenere` | `substitution` | `custom`), `ciphertext` (fixture text or
the learner's, ≤ 5,000 chars), `cipher` (`caesar` | `vigenere` | `substitution`), `ngram` (1 | 2 | 3),
`keyLength` (0 = automatic, 1–12), `mapping` (substitution overrides, e.g. `{"Q":"E"}`).
Controls: **Sample**, **Ciphertext**, **Cipher type**, **N-gram size**, **Key length**, **Assume**
(ciphertext letter → plaintext letter), **Clear assumptions**.
Shows a letter histogram against English, index of coincidence (English ≈ 0.066, uniform ≈ 0.038),
chi-squared score, top n-grams; for Caesar all 26 shifts ranked by chi-squared; for Vigenère the average
column IoC for lengths 1–12 and the key recovered column by column; for substitution a frequency-rank
starting mapping and the partial plaintext (unknown letters shown as `·`). Supports challenge checks.

**`toolkit`** — Beginner toolkit (course 8). `toy` + `standard` (SHA-256, CSPRNG).
Parameters: `message` ("TRANSFER 100 TO ALICE"), `cipher` (`caesar` | `vigenere`), `key` ("KEY"),
`attacker` (`none` | `modify` | `modify-and-rehash`).
Controls: **Message**, **Cipher**, **Key**, **Generate random key** (CSPRNG letters), **Attacker**.
Pipeline: encrypt → SHA-256 of the ciphertext as an integrity tag → transmit → attacker → receiver
verification → frequency attack on the ciphertext → generated "Security limitations" list. Shows that a
keyless hash detects accidental change but not an attacker who recomputes it (motivates HMAC, course 13).

### B. Mathematical Workbench (`math`)

**`workbench`** — Mathematical workbench (course 2). `toy`.
Parameters: `panel` (`convert` | `modular` | `primes` | `gcd` | `inverse`), `value` ("2026"), `fromBase`
(2 | 8 | 10 | 16), `a` ("17"), `b` ("5"), `m` ("26"), `op` (`add` | `sub` | `mul` | `pow` | `div`),
`limit` (100, ≤ 10,000), `n` ("97"). Integers up to 2¹²⁸ (BigInt).
Controls: tabs **Convert**, **Modular arithmetic**, **Primes**, **GCD**, **Inverse**; fields **Value**,
**From base**, **a**, **b**, **Modulus m**, **Operation**, **Sieve limit**, **n**.
Shows conversions (binary, octal, decimal, hex, bytes), the modular result with its steps (division
uses the inverse and fails without one), a sieve and a Miller–Rabin primality verdict with witnesses,
the Euclidean table (a, b, q, r), the extended Euclidean table (q, r, s, t) with Bézout's identity, and
the inverse or "no inverse because gcd(a, m) ≠ 1".

**`number-theory`** — Number theory explorer (course 5). `toy`.
Parameters: `panel` (`factor` | `totient` | `modpow` | `fermat` | `euler` | `crt`), `n` ("3120"),
`base` ("7"), `exponent` ("560"), `modulus` ("561"), `residues` ("2,3,2"), `moduli` ("3,5,7").
Controls: tabs **Factor**, **Totient**, **Modular power**, **Fermat test**, **Euler's theorem**, **CRT**;
fields **n**, **Base**, **Exponent**, **Modulus**, **Residues**, **Moduli**.
Factorization by trial division (n ≤ 10¹⁵), φ(n) from the factorization, the square-and-multiply table
(bit, square, multiply, value), Fermat test aⁿ⁻¹ mod n (Carmichael numbers such as 561 fool it), Euler's
theorem check and the inverse via a^(φ(n)−1), and CRT with its steps.

**`randomness`** — Randomness lab (course 6). `toy` + `standard` (CSPRNG).
Parameters: `generator` (`lcg` | `time-seeded` | `middle-square` | `xorshift` | `csprng`), `seed` (42),
`samples` (4096, ≤ 65,536), `lcgA` (1103515245), `lcgC` (12345), `lcgM` (2147483648),
`clockStart` (1767225600), `clockWindow` (3600, ≤ 86,400).
Controls: **Generator**, **Seed**, **Samples**, **LCG multiplier a**, **LCG increment c**,
**LCG modulus m**, **Predict next outputs**, **Recover the seed**.
Shows a 16-bin byte histogram, Shannon entropy estimate (bits per byte), chi-squared against uniform,
longest run, cycle/repeat detection, the LCG's lowest-bit pattern; prediction of the next five outputs
from one observed LCG output; a brute-force search of the time window that recovers a time-based seed
from two outputs. CSPRNG output uses `crypto.getRandomValues`, is not reproducible and is never saved.

### C. Symmetric Encryption Studio (`symmetric`)

**`aes`** — AES round visualizer (course 9). `toy` (educational AES, verified against FIPS 197).
Parameters: `keyHex` ("2b7e151628aed2a6abf7158809cf4f3c"), `plaintextHex`
("3243f6a8885a308d313198a2e0370734"), `flipBit` (−1 = off, 0–127).
Controls: **Key (hex)**, **Plaintext (hex)**, **Flip plaintext bit**.
AES-128/192/256 from the key length. Shows the 4×4 state after every step (initial AddRoundKey; rounds
with SubBytes, ShiftRows, MixColumns, AddRoundKey; final round without MixColumns), the expanded round
keys, the ciphertext, and with a flipped bit the number of differing state bits after each round.
The default is FIPS 197 Appendix B (ciphertext `3925841d02dc09fbdc118597196a0b32`).

**`modes`** — Block cipher modes (course 10). `toy` (ECB/CBC/CTR with the educational AES and a fixed,
displayed teaching key) + `standard` (AES-GCM by Web Crypto with a fresh non-extractable key).
Parameters: `demo` (`ecb-image` | `cbc-flip` | `ctr-reuse` | `gcm-tamper`), `image` (`logo` | `stripes` |
`checker`), `message` ("ATTACK AT DAWN. RETREAT AT DUSK."), `message2` ("MEET AT THE OLD MILL BY NOON!!!!"),
`flipByte` (3, 0–31), `crib` ("ATTACK"), `tamper` (`none` | `ciphertext` | `aad` | `tag` | `nonce`),
`aad` ("header:v1").
Controls: **Demonstration**, **Image**, **Message**, **Second message**, **Flip ciphertext byte**,
**Crib**, **Tamper with**, **Associated data**.
Shows ECB/CBC/CTR ciphertext of a 32×32 image (ECB keeps the outline), CBC bit-flip propagation
(the flipped block is garbled, the same bit flips in the next block), CTR keystream reuse
(c₁ ⊕ c₂ = p₁ ⊕ p₂ and crib dragging), and GCM authentication (any tampering → decryption fails, no
plaintext released).

**`mac-kdf`** — MACs and key derivation (course 13). `toy` + `standard`.
Parameters: `panel` (`mac` | `hkdf` | `password`), `message` ("amount=100&to=alice"), `keyText`
("teaching-key"), `extension` ("&to=mallory"), `ikmHex`, `saltHex`, `infoHex`, `length` (42) — the HKDF
defaults are RFC 5869 test case 1 —, `password` ("correct horse battery staple"), `iterations`
(600000, 1–2,000,000), `argonMemoryKiB` (19456, 8–65,536), `argonTime` (2, 1–4), `argonParallelism` (1).
Controls: tabs **MAC**, **HKDF**, **Password hashing**; fields **Message**, **Key**, **Extension**,
**Input keying material (hex)**, **Salt (hex)**, **Info (hex)**, **Output length**, **Password**,
**PBKDF2 iterations**, **Argon2id memory (KiB)**, **Argon2id passes**, **Forge with length extension**.
MAC: the naive tag SHA-256(key ‖ message) is forged for message ‖ padding ‖ extension without the key
(SHA-256 length extension); HMAC-SHA256 resists the same forgery. HKDF: PRK and OKM step by step.
Passwords: plain SHA-256, PBKDF2-HMAC-SHA256 (Web Crypto) and Argon2id (`@noble/hashes`), each timed,
with the attacker's guesses per second they imply.

**`key-lifecycle`** — Key lifecycle simulator (course 14). `model`.
Parameters: `scenario` (`routine` | `compromise` | `nonce-budget`), `days` (365, ≤ 1,095),
`cryptoperiodDays` (90, 1–730), `messagesPerDay` (1000000), `nonceLimitExponent` (32),
`compromiseDay` (200), `rotate` (`schedule` | `never`), `rewrap` (false).
Controls: **Scenario**, **Simulated days**, **Cryptoperiod (days)**, **Messages per day**,
**Random-nonce limit (2^n)**, **Compromise on day**, **Rotation**, **Re-wrap old data on rotation**.
A deterministic timeline of key versions through the SP 800-57 states (pre-activation, active,
deactivated, compromised, destroyed), an event log, a metadata table (kid, algorithm, dates, state,
encryptions) and policy findings (key used past its cryptoperiod, nonce budget exceeded, data still
protected only by a compromised key).

### D. Public-Key Studio (`publickey`)

**`rsa`** — RSA workbench (course 11). `toy` + `standard` (RSA-OAEP by Web Crypto).
Parameters: `p` ("61"), `q` ("53"), `e` ("17"), `message` ("65"), `attack` (`none` | `deterministic` |
`malleability` | `small-e`), `bits` (16, 8–64, for **Generate primes**).
Controls: **Prime p**, **Prime q**, **Public exponent e**, **Message m**, **Generate primes**,
**Textbook RSA weakness**, **Run real RSA-OAEP**.
Shows n, φ(n), gcd(e, φ(n)), d with the extended-Euclid trace, c = mᵉ mod n with square-and-multiply,
decryption, CRT parameters, the selected textbook weakness, and a real 2048-bit RSA-OAEP run (two
encryptions of the same message differ; 256-byte ciphertexts).

**`signatures`** — Digital signatures (course 12). `standard` (Ed25519, ECDSA P-256 by Web Crypto) +
`toy` (hash-then-sign RSA with teaching numbers).
Parameters: `algorithm` (`Ed25519` | `ECDSA-P256` | `RSA-toy`), `message` ("I owe Bob 10 coins"),
`tamper` (`none` | `message` | `signature` | `public-key`).
Controls: **Algorithm**, **Message**, **Tamper with**, **Sign again**.
Shows the public key, signature (hex, length), verification result, and the effect of tampering; signing
twice shows ECDSA's randomized signatures and Ed25519's deterministic ones.

**`elliptic-curves`** — Elliptic curves (course 17). `toy` + `standard` (X25519/P-256 by Web Crypto).
Parameters: `p` (97, prime ≤ 1,009), `a` (2), `b` (3), `px` (3), `py` (6), `qx` (80), `qy` (10), `k` (7),
`aliceSecret` (13), `bobSecret` (29), `view` (`field` | `real`).
Controls: **Field prime p**, **a**, **b**, **P**, **Q**, **Scalar k**, **Alice's secret**,
**Bob's secret**, **View**, **Run real ECDH**.
Shows the curve's points over F_p (and the group order), P + Q and 2P with the slope λ, kP by
double-and-add, the order of P, a toy ECDH, the real-number curve with the chord/tangent picture, and a
real X25519 and P-256 ECDH with matching shared secrets.

### E. Hashing Studio (`hashing`)

**`hashing`** — Hash functions (course 7). `toy` (traced SHA-256 and SHA3-256, verified) + `standard`
(Web Crypto SHA-256 for files).
Parameters: `message` ("abc", ≤ 1,000 chars), `algorithm` (`SHA-256` | `SHA3-256`), `flipBit` (0),
`collisionBits` (16, 8–24).
Controls: **Message**, **Algorithm**, **Flip input bit**, **Truncated collision bits**,
**Search for a collision**, **Choose a file**, **Expected digest**.
Shows the digest, padded blocks, SHA-256 schedule and per-round working variables (Step), the avalanche
bit map (≈ half the 256 bits differ), a birthday search on a truncated digest (about 2^(bits/2)
attempts) and local file verification (the file never leaves the browser).

**`constructions`** — Merkle trees, commitments, OT, verifiable computation (course 30). `toy`.
Parameters: `panel` (`merkle` | `commitment` | `ot` | `freivalds`), `leaves` (lines of text),
`leafIndex` (2), `tamperIndex` (−1), `commitValue` ("heads"), `salted` (true), `otMessages`
("left secret|right secret"), `otChoice` (0 | 1), `size` (3, 2–6), `rounds` (10, 1–30), `injectError` (true),
`seed` (12).
Controls: tabs **Merkle tree**, **Commitment**, **Oblivious transfer**, **Freivalds check**; fields
**Leaves**, **Prove leaf**, **Tamper with leaf**, **Value**, **Use a salt**, **Sender messages**,
**Receiver choice**, **Matrix size**, **Rounds**, **Inject an error**.
Merkle trees use domain separation (leaf = SHA-256(0x00 ‖ data), node = SHA-256(0x01 ‖ left ‖ right)).

### F. Protocol Simulator (`protocols`)

**`key-exchange`** — Diffie–Hellman and MITM (course 15). `toy` + `standard` (X25519, Ed25519).
Parameters: `group` (`p23` (p = 23, g = 5) | `p2039` (p = 2039, g = 7) | `p1000003` (p = 1000003, g = 2)),
`a` ("6"), `b` ("15"), `attacker` (`none` | `passive` | `active`), `authenticate` (false).
Controls: **Group**, **Alice's secret a**, **Bob's secret b**, **Attacker**,
**Authenticate the key shares**, **Run real X25519**.
Shows public values, both shared secrets, the passive observer's brute-force discrete log (bounded to
2²⁴ steps, succeeds for toy groups), the active attacker's substituted shares (two different keys), and
detection when key shares are signed.

**`secure-messaging`** — Secure messaging prototype (course 16). `standard` (Web Crypto: Ed25519,
X25519, HKDF-SHA-256, AES-GCM).
Parameters: `messages` ("Hi Bob|Meet at 10|Bring the report"), `tamper` (`none` | `ciphertext` |
`replay` | `reorder` | `impersonate`), `rotateEvery` (2, 1–10).
Controls: **Messages**, **Attack**, **Rotate keys every**.
Shows the signed handshake, per-message envelopes (counter, nonce, ciphertext, tag), the receiver's
verdicts and key rotations.

**`security-games`** — IND-CPA and IND-CCA games (course 18). `model` (educational AES/HMAC inside).
Parameters: `game` (`ind-cpa` | `ind-cca`), `scheme` (`deterministic` | `randomized` | `ctr-no-mac` |
`encrypt-then-mac`), `adversary` (`guess` | `query-compare` | `bit-flip`), `trials` (200, ≤ 2,000),
`seed` (7).
Controls: **Game**, **Scheme**, **Adversary**, **Trials**, **Seed**.
Shows trials, wins, the advantage estimate 2·|Pr[win] − ½| with a 95% interval, and the first trials'
transcripts (challenger, oracle queries, guess).

**`tls`** — TLS 1.3 handshake (course 21). `model` + `toy` (key schedule computed with the educational
HKDF and checked against RFC 8448).
Parameters: `panel` (`handshake` | `key-schedule` | `config`), `remove` (`none` | `certificate-verify` |
`finished` | `key-share`), `config` (`modern` | `legacy` | `misconfigured`).
Controls: tabs **Handshake**, **Key schedule**, **Configuration review**; fields **Remove a message**,
**Server configuration**.
Shows the 1-RTT message flow (ClientHello … Finished, application data) with what each message
authenticates, the key schedule from RFC 8448's simple 1-RTT handshake (early, handshake and master
secrets, traffic secrets) and findings for fictional server configurations.

**`side-channel`** — Side channels (course 22). `model` (synthetic, seeded data only).
Parameters: `attack` (`timing` | `power`), `comparison` (`early-exit` | `constant-time`), `secret`
("7f3a9c"), `noise` (2, 0–20 ns), `samples` (50, ≤ 500), `traces` (400, ≤ 2,000), `keyByte` ("2b"),
`powerNoise` (1, 0–4), `seed` (11).
Controls: **Attack**, **Comparison**, **Secret**, **Timing noise (ns)**, **Samples per guess**,
**Traces**, **Key byte**, **Power noise**, **Seed**.
Timing: byte-by-byte recovery from mean times, Welch's t-test (|t| > 4.5 flags leakage). Power:
correlation power analysis on Hamming-weight leakage of the first-round S-box output recovers the key
byte; constant-time comparison and noise change the outcome.

**`code-review`** — Cryptographic code review (course 23). `model` (rule-based review of fixtures).
Parameters: `sample` (`token-service` | `file-vault` | `password-store` | `webhook-verifier`),
`source` (editable; the sample's code by default).
Controls: **Sample**, **Source**, **Review**, **Restore sample**.
Rules: hard-coded secret, non-cryptographic randomness for secrets, ECB mode, static or reused IV/nonce,
MD5/SHA-1 for passwords or signatures, fast unsalted password hash, non-constant-time tag comparison,
encryption without authentication, disabled certificate verification, RSA below 2048 bits, PBKDF2 below
600,000 iterations. Each finding has line, severity, explanation and fix; the webhook sample also runs its
HMAC against RFC 4231 test vectors.

**`document-exchange`** — Secure document exchange (course 24). `standard` (Web Crypto).
Parameters: `document` ("Quarterly report v3"), `recipientKeyVersion` (1 | 2), `rotate` (false),
`tamper` (`none` | `header` | `ciphertext` | `signature` | `sender-key`).
Controls: **Document**, **Recipient key version**, **Rotate the recipient key**, **Tamper with**.
Ed25519 sender identity, X25519 recipient keys with key ids, ephemeral X25519 + HKDF-SHA-256 (info binds
kid, sender and recipient) + AES-256-GCM, an Ed25519 signature over header and ciphertext, rotation with
decrypt-only old keys, and an automatic check of the eight required capabilities.

### G. Post-Quantum Studio (`postquantum`)

**`pq-compare`** — Classical vs post-quantum (course 25). `model` (sizes from FIPS 203/204/205 and the
classical standards, checked against OpenSSL in tests).
Parameters: `view` (`sizes` | `threats` | `mosca`), `family` (`kem` | `signature`), `shelfLife` (10),
`migrationYears` (5), `threatYears` (12).
Controls: tabs **Sizes**, **Quantum threats**, **Migration timing**; fields **Family**,
**Data shelf life x (years)**, **Migration time y (years)**, **Years until a quantum threat z**.
Mosca's inequality: x + y > z means data is at risk.

**`lattice`** — Lattices and LWE (course 26). `toy`.
Parameters: `panel` (`lattice` | `lwe`), `b1` ("5,1"), `b2` ("6,2"), `target` ("7.3,4.6"), `reduce`
(false), `n` (8, 2–16), `q` (97, ≤ 3,329), `errorBound` (2), `samples` (16, ≤ 64), `bits` (16, ≤ 64),
`seed` (5).
Controls: tabs **Lattice**, **Learning with errors**; fields **Basis vector b1**, **Basis vector b2**,
**Target point**, **Reduce the basis**, **Dimension n**, **Modulus q**, **Error bound**, **Samples m**,
**Bits to encrypt**, **Seed**.
2-D lattice plot, fundamental parallelogram, Lagrange–Gauss reduction, Hadamard ratio, Babai rounding
with the given and reduced bases; toy Regev LWE encryption of bits with the decryption-failure rate.

**`pqc-algorithms`** — ML-KEM, ML-DSA, SLH-DSA (course 27). `standard` (`@noble/post-quantum`, checked
against OpenSSL in tests).
Parameters: `algorithm` (`ML-KEM-512` | `ML-KEM-768` | `ML-KEM-1024` | `ML-DSA-44` | `ML-DSA-65` |
`ML-DSA-87` | `SLH-DSA-SHA2-128f`), `message` ("pq hello"), `tamper` (false), `hybrid` (false),
`iterations` (3, 1–10).
Controls: **Algorithm**, **Message**, **Tamper with the ciphertext or signature**, **Hybrid with X25519**,
**Runs**.
Real key generation, encapsulation/decapsulation or signing/verification; measured sizes and median
times; ML-KEM's implicit rejection (a tampered ciphertext yields a different key, not an error); the
X25519 + ML-KEM-768 hybrid combined with HKDF-SHA-256.

### H. Advanced Research Studio (`research`)

**`zero-knowledge`** — Schnorr identification (course 19). `toy`.
Parameters: `p` ("2039"), `q` ("1019"), `g` ("4"), `x` ("567"), `rounds` (10, 1–40), `challengeBits`
(1, 1–10), `prover` (`honest` | `cheating`), `reuseNonce` (false), `seed` (3).
Controls: **Prime p**, **Subgroup order q**, **Generator g**, **Secret x**, **Rounds**,
**Challenge bits**, **Prover**, **Reuse the commitment nonce**, **Seed**.
Transcripts (t, c, s, verified), a cheating prover's success (2^(−bits·rounds)), simulated transcripts
without x, and key extraction from a reused nonce.

**`secret-sharing`** — Shamir's secret sharing (course 20). `toy`.
Parameters: `secret` ("1234"), `prime` ("7919"), `threshold` (3, 2–8), `shares` (5, threshold–12),
`coefficients` ("" = seeded random), `seed` (9), `selected` ("1,3,5").
Controls: **Secret**, **Prime field**, **Threshold k**, **Shares n**, **Coefficients**, **Seed**,
**Shares used**.
The polynomial, the shares, Lagrange interpolation with the chosen shares, and with k − 1 shares a
consistent polynomial for every candidate secret.

**`mpc`** — Secure multi-party computation (course 28). `toy`.
Parameters: `panel` (`average` | `garbled`), `salaries` ("82000,95000,72000"), `modulus` ("4294967296"),
`seed` (4), `collude` (`none` | `two`), `andA` (1), `andB` (0).
Controls: tabs **Private average**, **Garbled AND gate**; fields **Salaries**, **Share modulus**,
**Seed**, **Collusion**, **Input a**, **Input b**.
Additive shares, the message log, local sums, the reconstructed average, each party's view, what
colluders learn; a garbled AND gate with point-and-permute.

**`homomorphic`** — Homomorphic encryption (course 29). `toy` + `model`.
Parameters: `panel` (`paillier` | `noise`), `p` ("293"), `q` ("433"), `m1` ("42"), `m2` ("58"), `k` ("3"),
`ops` ("add,mul,mul,mul"), `secretBits` (24), `noiseBits` (4), `seed` (8), `refresh` (false, a checkbox
on the noise panel).
Controls: tabs **Paillier**, **Noise growth**; fields **Prime p**, **Prime q**, **m₁**, **m₂**,
**Scalar k** (applies to E(m₁)), **Operations**, **Secret size (bits)**, **Fresh noise (bits)**,
**Seed** (also draws Paillier's r), **Refresh**.
Paillier addition and scalar multiplication on ciphertexts; an integer (DGHV-style) bit scheme whose
noise grows with each operation until decryption fails; **Refresh** is a labelled simulation of what
bootstrapping achieves, not bootstrapping.

**`protocol-analysis`** — Protocol analysis (course 31). `model` (bounded symbolic search).
Parameters: `protocol` (`nspk` | `nsl` | `challenge-response` | `challenge-response-nonce`),
`maxDepth` (8, 4–10).
Controls: **Protocol**, **Search depth**, **Find an attack**.
A Dolev–Yao attacker search over two sessions: finds Lowe's man-in-the-middle attack on
Needham–Schroeder, none for Needham–Schroeder–Lowe within the bound ("not a proof"), a replay on the
challenge-response without a nonce. Downloads Tamarin and ProVerif model files (not run here).

**`research`** — Research capstone planner (course 32). `model` (self-assessed).
Parameters: `project` (`A` | `B` | `C` | `D` | `E`).
Controls: **Project**, deliverable checkboxes, **Notes**, **Export plan**.
The deliverables of PRD §6 course 32, the rubric, and links to the studio tools each project uses.

## 7. Engine (`frontend/src/engine/cryptography/`)

Plain JavaScript that runs in Node: no DOM, no timers, no `Math.random`. Integers are BigInt.
Randomness for toy tools comes from `random.js` `seeded(seed)` (deterministic); real randomness comes
from an injected `crypto.getRandomValues`. Web Crypto and `@noble/*` are used only by the tools that need
them, through dynamic imports, so neither lands in the initial bundle.

### 7.1 Modules

| Module | Contents |
| --- | --- |
| `bytes.js` | hex/UTF-8/Base64 conversion, XOR, concatenation, constant-time equality, bit counts |
| `random.js` | `seeded(seed)` (mulberry32-based), LCG, middle-square, xorshift, statistics (entropy, chi-squared, runs, cycles), LCG prediction, time-seed recovery |
| `math.js` | `mod`, `gcd`, `egcd` (with steps), `modInverse`, `modPow` (with steps), `isProbablePrime` (Miller–Rabin), `factorize`, `totient`, `crt`, `sieve`, `toBase` |
| `classical.js` | Caesar, affine, Vigenère, columnar, rail fence, with per-character traces |
| `analysis.js` | frequencies, English reference, IoC, chi-squared, n-grams, Caesar/Vigenère cracking, substitution helpers |
| `sha256.js`, `sha3.js` | traced SHA-256 (FIPS 180-4) and SHA3-256 (FIPS 202); SHA-256 length extension |
| `mac.js` | HMAC-SHA-256 (RFC 2104/4231), HKDF (RFC 5869), PBKDF2-HMAC-SHA-256 (RFC 8018), bounded |
| `aes.js` | AES-128/192/256 with per-step traces (FIPS 197), GF(2⁸) arithmetic |
| `modes.js` | ECB, CBC, CTR over `aes.js`; image fixtures; CTR reuse and crib dragging |
| later modules | one per tool family (`rsa.js`, `ecc.js`, `dh.js`, `lifecycle.js`, `games.js`, `tls13.js`, `sidechannel.js`, `review.js`, `lattice.js`, `pq.js`, `zk.js`, `shamir.js`, `mpc.js`, `homomorphic.js`, `merkle.js`, `protocol.js`) |

### 7.2 Check functions (`checks.js`)

Content `checks` may call only these names. Arguments are JSON; integers may be given as strings (use
strings above 2⁵³). Results are compared as strings: integers in decimal, booleans as `true`/`false`.
`mode` defaults to `encrypt`.

| Name | Returns |
| --- | --- |
| `classical.caesar(text, shift, mode)` | ciphertext/plaintext (`mode` = `encrypt`/`decrypt`) |
| `classical.affine(text, a, b, mode)` | text |
| `classical.vigenere(text, key, mode)` | text |
| `classical.columnar(text, key, mode)` | text |
| `classical.railFence(text, rails, mode)` | text |
| `encode.base64(text)` / `encode.hex(text)` | UTF-8 encoding |
| `math.mod(a, m)`, `math.gcd(a, b)`, `math.modInverse(a, m)`, `math.modPow(b, e, m)` | integer |
| `math.isPrime(n)` | `true`/`false` |
| `math.factorize(n)` | `"2^4 × 3 × 5 × 13"` |
| `math.totient(n)` | integer |
| `math.crt(residues, moduli)` | integer (arrays of integers) |
| `math.toBase(n, base)` | digits (lowercase hex) |
| `hash.sha256(text)`, `hash.sha3_256(text)` | lowercase hex of the UTF-8 text's digest |
| `hash.hmacSha256(keyText, messageText)` | lowercase hex |
| `hash.hkdfSha256(ikmHex, saltHex, infoHex, length)` | lowercase hex |
| `hash.pbkdf2Sha256(password, salt, iterations, length)` | lowercase hex (iterations ≤ 100,000 in checks) |
| `aes.encryptBlock(keyHex, plaintextHex)` | lowercase hex |
| `random.lcg(a, c, m, seed, count)` | `X₁,…,X_count` (comma-separated, no spaces) where X₀ = seed and Xₙ₊₁ = (a·Xₙ + c) mod m |
| `entropy.uniform(symbols, length)` | length × log₂(symbols) with two decimals, e.g. `entropy.uniform(26, 8)` = `37.60` |
| `pqc.size(algorithm, field)` | bytes; `field` = `publicKey` \| `secretKey` \| `ciphertext` \| `sharedSecret` \| `signature` |

## 8. Code playground

`features/cryptography/playground/`. Three modes (PRD §8): **Guided** (the exercise's `starter`,
hints), **Independent** (`template`) and **Challenge** (hidden tests reported pass/fail only). The
learner's code runs in a module Web Worker created per run (`runner.js`, `runner.worker.js`): the
worker first removes `fetch`, `XMLHttpRequest`, `WebSocket`, `WebSocketStream`, `EventSource`,
`WebTransport`, `importScripts`, `indexedDB`, `caches`, `BroadcastChannel`, nested `Worker` and
`SharedWorker` from its global scope, then defines the code with `new Function` in strict mode and calls
`entry` for each test. Sources with `import`/`export` statements or `import()` are refused. Without
Worker support the playground does not run code at all. The page terminates the worker after 4 s (infinite loops included), caps
console output at 200 lines / 20 kB, and never sends code anywhere. The same harness
(`playground/harness.js`) runs in vitest, which proves every `solution` passes and every `starter` fails.
This is a time-and-API boundary for learners' own code in their own browser, not an OS sandbox.
Downloads: the current source (`<courseId>.js`) and the course's companions. Drafts are kept per course
and mode in `vq.crypto.code.v1`; "Compare with the solution" shows a line diff.

**Sandbox bench layout** (`CryptoBench.jsx`, PRD §7.2): catalogue of studios and tools (left; a select
below 1024 px), the tool's parameters, controls and results (centre), the explanation panel with
formulas, labels and security observations (right from 1440 px; the Explain control opens it below),
and a collapsible bottom panel with **Code** (the playground for the tool's course), **Console** (runs
and errors of this visit) and **Notebook** (the last 100 runs: tool, settings and summary in
`vq.crypto.notebook.v1`, with restore, export, import and clear). Unsaved settings register with the
sandbox rail's leave guard (`benchGuard.js`).

## 9. Implementation labels and secret handling

| Label | Meaning | Examples |
| --- | --- | --- |
| `toy` | Educational implementation; teaching parameters | Caesar, toy RSA (p = 61), traced AES, toy LWE |
| `model` | Simplified model of a system or attack | key lifecycle, timing traces, TLS configuration review |
| `standard` | Standardized algorithm in Web Crypto or a maintained library checked against published vectors | Web Crypto AES-GCM/Ed25519/X25519/PBKDF2, `@noble/post-quantum` ML-KEM |
| `production` | Production-oriented library code run outside the browser | Python companions with `cryptography` |

Toy values (small primes, classical keys, seeds) are lab settings: they may be saved and exported, and
are labelled "teaching value — never a real key". Real keys never appear in parameters, saved
experiments or exports; tests assert that exports of the `standard` tools contain no private key
material.

## 10. Standards status (checked 2026-12-20)

| Topic | Current reference | Note |
| --- | --- | --- |
| SHA-2 | FIPS 180-4 | |
| SHA-3 | FIPS 202 | |
| AES | FIPS 197 (updated May 2023) | |
| Modes | SP 800-38A (ECB/CBC/CTR, 2001), SP 800-38D (GCM, 2007) | 800-38D Rev. 1 is in pre-draft (2026) |
| Key establishment | SP 800-56A Rev. 3, SP 800-56B Rev. 2, SP 800-56C Rev. 2, SP 800-227 (KEMs, Sept 2025) | |
| Key management | SP 800-57 Part 1 Rev. 5 | Rev. 6 initial public draft Dec 2025 |
| Passwords/authentication | SP 800-63B-4 (2025) | supersedes 800-63B (2017/2020) |
| Password storage practice | OWASP Password Storage Cheat Sheet | Argon2id m = 19 MiB, t = 2, p = 1; PBKDF2-HMAC-SHA-256 600,000 iterations |
| Signatures | FIPS 186-5 (ECDSA, EdDSA), RFC 8032 (EdDSA) | |
| Curves | SP 800-186, RFC 7748 (X25519/X448), RFC 9380 (hash to curve) | |
| HMAC / HKDF / PBKDF2 / Argon2 | RFC 2104 + FIPS 198-1, RFC 5869, RFC 8018 + SP 800-132, RFC 9106 | |
| Random bits | SP 800-90A Rev. 1, SP 800-90B, SP 800-90C | |
| PQC | FIPS 203 (ML-KEM), FIPS 204 (ML-DSA), FIPS 205 (SLH-DSA), Aug 2024 | FN-DSA (FIPS 206) and HQC (FIPS 207) not final |
| PQC transition | NIST IR 8547 (final Oct 2026) | quantum-vulnerable public-key algorithms deprecated after 2030, disallowed after 2035 |
| TLS 1.3 | RFC 9846 (July 2026) | obsoletes RFC 8446; RFC 8448 example traces still apply |
| Hybrid TLS key agreement | RFC 10024 (Aug 2026) | X25519MLKEM768 (codepoint 0x11EC), client share 1216 bytes, server share 1120 bytes |

## 11. Verification

- Engine: official test vectors (FIPS 197 Appendix B/C, FIPS 180-4 examples, FIPS 202 examples,
  RFC 4231, RFC 5869, RFC 8018/7914 PBKDF2, RFC 8448, RFC 9106) and cross-checks against Node's `crypto`
  (OpenSSL 3.6); never an implementation against itself.
- Content (`cryptographyContent.test.js` and `generate_cryptography_json.py`): structure, ids, question
  rules, every lesson check replayed, every lab preset valid for its tool, every exercise solution passing
  and starter failing.
- Companions (`backend/tests/test_cryptography_content.py`): every Python companion runs with the backend
  virtual environment; C companions compile and run.
