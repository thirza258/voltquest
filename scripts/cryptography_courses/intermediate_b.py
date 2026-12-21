"""Cryptography Engineering Academy, intermediate level, courses 13-16 (docs/CRYPTOGRAPHY.md §5).

Every digest, tag, key and number below was computed with Python (hashlib, hmac, pyca/cryptography)
and checked against the published vectors it quotes (RFC 4231, RFC 5869, RFC 7914, RFC 9106, RFC 7748,
RFC 8032, RFC 3394 and NIST CAVP gcmEncryptExtIV256).
"""


def _question(qid, lesson_id, prompt, options, answer, explanation):
    return {
        "id": qid,
        "prompt": prompt,
        "options": [{"id": letter, "text": text} for letter, text in zip("abcd", options)],
        "answerId": answer,
        "explanation": explanation,
        "lessonId": lesson_id,
    }


# ---------------------------------------------------------------------------------------------------
# Course 13 — Message Authentication and Key Derivation
# ---------------------------------------------------------------------------------------------------

MAC = "crypto-mac-kdf"

MAC_KDF = {
    "id": MAC,
    "version": 1,
    "order": 13,
    "level": "intermediate",
    "category": "authentication",
    "title": "Message Authentication and Key Derivation",
    "summary": "Authenticate messages with HMAC, see why SHA-256(key ‖ message) falls to length extension, "
               "derive purpose-bound keys with HKDF, and store passwords with PBKDF2 or Argon2id at current "
               "OWASP and NIST settings.",
    "difficulty": "Intermediate",
    "minutes": 90,
    "prerequisites": ["crypto-hashing-introduction"],
    "objectives": [
        "Explain what a MAC guarantees and what it does not (secrecy, non-repudiation, freshness)",
        "Compute and verify HMAC-SHA-256 tags with a constant-time comparison",
        "Demonstrate why SHA-256(key ‖ message) is forgeable by length extension",
        "Derive independent keys from one secret with HKDF extract and expand",
        "Choose PBKDF2 or Argon2id parameters for password storage from OWASP and SP 800-63B-4",
    ],
    "lessons": [
        {
            "id": MAC + "-1",
            "title": "Message authentication codes",
            "paragraphs": [
                "A message authentication code (MAC) lets two parties who share a secret key detect any change "
                "to a message. The sender computes a short tag t = MAC(K, m) and sends it with m. The receiver "
                "recomputes the tag over the message it received and accepts only if the two tags are equal. A "
                "keyless hash cannot do this job. In the beginner capstone the attacker changed the message and "
                "simply recomputed its SHA-256 digest, because anyone can compute SHA-256. A MAC tag depends on "
                "the key, so an attacker who changes the message cannot produce the matching tag. MACs protect "
                "API requests, session cookies, webhook payloads, update manifests and every record of an "
                "encrypted channel.",
                "The standard security goal is existential unforgeability under chosen-message attack "
                "(EUF-CMA). The attacker may ask for valid tags on as many messages of its choice as it likes. "
                "It wins if it outputs a valid tag for any message it did not ask about, even a meaningless one. "
                "A good MAC keeps the attacker's chance close to blind guessing: about 2^−t per attempt for a "
                "t-bit tag. That is why tags are usually 128 to 256 bits long, and why protocols that truncate "
                "tags to 64 bits must also limit how many failed verifications a receiver tolerates. The key "
                "must be random and secret: at least 128 bits, and 256 bits for HMAC-SHA-256.",
                "A MAC proves less than it seems. It gives no confidentiality: the message may travel in clear. "
                "It gives no non-repudiation: both parties hold the same key, so either could have produced any "
                "tag, and a judge cannot tell which one did. Use digital signatures (course 12) when a third "
                "party must be convinced. It gives no freshness: an old message with its old tag verifies again "
                "tomorrow, so protocols put a counter, timestamp or nonce inside the authenticated data. "
                "Finally, a MAC only covers the bytes it is given. Every field the receiver acts on, such as "
                "headers, lengths and algorithm names, must be part of the MAC input.",
            ],
            "example": "Keyless digest used as an \"integrity tag\" (anyone can recompute it):\n"
                       "SHA-256(\"amount=100&to=alice\")   = 5dcb6d1ad0b99452f047a475ac313b27b1cc08410a20b8a6b3602ff302278067\n"
                       "The attacker edits the message and recomputes the digest:\n"
                       "SHA-256(\"amount=900&to=mallory\") = 26ce0bf11ab707ccc855907dfbf7a28446d34ad7f42c14b76250b3fa2324bcb5\n"
                       "-> the receiver accepts the edited message.\n\n"
                       "A MAC needs the key (RFC 4231 test case 2; the 4-byte key \"Jefe\" is a test value only):\n"
                       "HMAC-SHA-256(\"Jefe\", \"what do ya want for nothing?\") =\n"
                       "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843\n"
                       "Without the key, the attacker cannot compute the tag of an edited message.",
            "pitfall": "Treating a valid tag as proof that a message is new. Without a counter, timestamp or nonce "
                       "inside the MAC input, an attacker can replay yesterday's valid message and tag.",
            "question": _question(
                MAC + "-1-q", MAC + "-1",
                "Bob shows an auditor a payment order with a valid HMAC tag under the key he shares with Alice, "
                "and claims that Alice sent it. Why is the tag weak evidence for the auditor?",
                [
                    "HMAC tags can be recomputed by anyone who knows how SHA-256 works",
                    "Bob holds the same key, so he could have computed the tag himself",
                    "The tag does not cover the amount field of the order",
                    "HMAC verification succeeds only with a probability of about one half",
                ],
                "b",
                "A MAC key is shared, so every key holder can create valid tags. The tag shows that someone "
                "holding the key (Alice or Bob) produced the order, which convinces Bob but not a third party. "
                "Digital signatures give non-repudiation because only the signer holds the private key.",
            ),
            "checks": [
                {"fn": "hash.sha256", "args": ["amount=100&to=alice"],
                 "expect": "5dcb6d1ad0b99452f047a475ac313b27b1cc08410a20b8a6b3602ff302278067"},
                {"fn": "hash.sha256", "args": ["amount=900&to=mallory"],
                 "expect": "26ce0bf11ab707ccc855907dfbf7a28446d34ad7f42c14b76250b3fa2324bcb5"},
                {"fn": "hash.hmacSha256", "args": ["Jefe", "what do ya want for nothing?"],
                 "expect": "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"},
            ],
        },
        {
            "id": MAC + "-2",
            "title": "HMAC and the length-extension trap",
            "paragraphs": [
                "The obvious construction, tag = SHA-256(K ‖ m), is broken. SHA-256 follows the Merkle–Damgård "
                "design: it pads its input, processes it in 64-byte blocks, and its output is simply the "
                "internal state after the last block. An attacker who sees the tag therefore holds the state "
                "after K ‖ m ‖ padding. If the attacker also knows or guesses the length of K, it can load that "
                "state, hash more blocks and obtain SHA-256(K ‖ m ‖ padding ‖ extension) without the key. This "
                "length-extension attack works against SHA-256, SHA-512, SHA-1 and MD5. SHA-3 and the truncated "
                "SHA-512/256 resist it, but the right fix is a construction designed and analysed as a MAC.",
                "HMAC (RFC 2104, standardized for US federal use in FIPS 198-1) applies the hash twice: "
                "HMAC(K, m) = H((K′ ⊕ opad) ‖ H((K′ ⊕ ipad) ‖ m)). K′ is the key padded with zero bytes to the "
                "64-byte block size of SHA-256, or hashed first if it is longer; ipad is the byte 0x36 repeated "
                "and opad the byte 0x5c repeated. An attacker can still extend the inner hash, but its result is "
                "only an input to the outer hash under the secret outer key block, so it cannot be finished into "
                "a valid tag. HMAC is a pseudorandom function when the hash's compression function is one, and "
                "RFC 4231 publishes HMAC-SHA-256 test vectors for checking implementations.",
                "Verification needs the same care as computation. A comparison that stops at the first "
                "differing byte runs slightly longer when more leading bytes are right. An attacker who can "
                "measure that over many tries learns a valid tag one byte at a time (course 22 shows the "
                "attack). Compare tags in constant time: hmac.compare_digest in Python, crypto.timingSafeEqual "
                "in Node.js, or crypto.subtle.verify in Web Crypto, which compares internally. Compare the whole "
                "tag and check its length, verify before parsing or acting on the message, and return the same "
                "error for every kind of failure.",
            ],
            "example": "Key K = \"teaching-key\" (12 bytes), message m = \"amount=100&to=alice\" (19 bytes)\n"
                       "Naive tag SHA-256(K ‖ m) =\n"
                       "f2f301a2141e806da6a8feba4b0d5e94059a0ceaf2630add0ebac3cd0a5ad372\n"
                       "SHA-256 padding of the 31-byte K ‖ m: 80, 24 bytes of 00, 00000000000000f8 (248 bits) = 33 bytes\n"
                       "Forged message m′ = m ‖ padding ‖ \"&to=mallory\" (19 + 33 + 11 = 63 bytes)\n"
                       "Forged tag, computed from the naive tag without K:\n"
                       "177dea4e630db97d939e0ecdbc20c8af0fe151fd6b05b15173b4e56712475d72 = SHA-256(K ‖ m′) -> accepted\n\n"
                       "HMAC-SHA-256(K, m) =\n"
                       "93331b0b4ce9c2653c8c9bcfcb5221bec340662e5224beed5e0c7e4d1bb8b34e\n"
                       "HMAC-SHA-256(K, m′) =\n"
                       "fc5f9812ae7b9b7826dc0fb2c54e58cbf2cdba70e66a865ff89fa16b97c4922f -> unknown to the attacker",
            "pitfall": "Comparing tags with == or with a loop that returns at the first mismatch. The running time "
                       "reveals how many leading bytes are correct, which lets an attacker build a valid tag byte "
                       "by byte.",
            "question": _question(
                MAC + "-2-q", MAC + "-2",
                "Why does HMAC-SHA-256 resist the length-extension forgery that breaks SHA-256(K ‖ m)?",
                [
                    "HMAC hashes the key with SHA-3, which has no length extension",
                    "HMAC appends a fresh random nonce to every message before hashing it",
                    "The inner digest is hashed again under the secret outer key block, so an extended inner "
                    "hash cannot be finished into a valid tag",
                    "HMAC refuses messages that are longer than one 64-byte block",
                ],
                "c",
                "Length extension continues a hash from a known internal state. In HMAC the tag is the outer "
                "hash of K′ ⊕ opad and the inner digest, so extending the inner hash only changes an input that "
                "must still be hashed under the unknown outer key block. HMAC uses one hash function, no nonce "
                "and no length limit.",
            ),
            "checks": [
                {"fn": "hash.sha256", "args": ["teaching-keyamount=100&to=alice"],
                 "expect": "f2f301a2141e806da6a8feba4b0d5e94059a0ceaf2630add0ebac3cd0a5ad372"},
                {"fn": "hash.hmacSha256", "args": ["teaching-key", "amount=100&to=alice"],
                 "expect": "93331b0b4ce9c2653c8c9bcfcb5221bec340662e5224beed5e0c7e4d1bb8b34e"},
            ],
        },
        {
            "id": MAC + "-3",
            "title": "HKDF: extract, then expand",
            "paragraphs": [
                "Protocols rarely need just one key. A secure channel needs separate keys for each direction "
                "plus keys that protect the handshake; an encrypted file format may need an encryption key and "
                "a separate key for authentication. The raw secret that a key exchange produces is also not a "
                "uniform random string: a Diffie–Hellman or X25519 output has algebraic structure. A key "
                "derivation function (KDF) turns input keying material (IKM) into as many independent, "
                "random-looking keys as the application needs, each bound to its purpose. Using one key for two "
                "purposes is a classic design error, because a weakness in one use can then break the other.",
                "HKDF (RFC 5869) works in two steps. Extract: PRK = HMAC-Hash(salt, IKM) concentrates the "
                "entropy of the IKM into a 32-byte pseudorandom key. The salt is a non-secret, ideally random "
                "value; without one, HashLen zero bytes are used. Expand: T(1) = HMAC-Hash(PRK, info ‖ 0x01), "
                "T(i) = HMAC-Hash(PRK, T(i − 1) ‖ info ‖ i), and the output keying material (OKM) is the first L "
                "bytes of T(1) ‖ T(2) ‖ …, with L at most 255 × 32 = 8,160 bytes for SHA-256. The info string "
                "names the context: protocol, version, key purpose and parties. Different info values give "
                "independent keys. NIST SP 800-56C Rev. 2 specifies the same two-step method for key "
                "establishment.",
                "HKDF is everywhere. The TLS 1.3 key schedule (RFC 9846) is built from HKDF-Extract and "
                "HKDF-Expand-Label, and messaging protocols derive their chain and message keys with it. It also "
                "has limits. HKDF is fast by design, so it must never turn a password into a key: use PBKDF2 or "
                "Argon2id (lesson 4). Expand alone is acceptable only when the input is already a uniformly "
                "random key; a Diffie–Hellman output needs Extract first. The PRK is an internal value, not an "
                "output key. And two keys derived from the same IKM, salt and info are the same key, however "
                "differently the code names them.",
            ],
            "example": "RFC 5869 test case 1 (HKDF-SHA-256)\n"
                       "IKM  = 0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b (22 bytes)\n"
                       "salt = 000102030405060708090a0b0c (13 bytes)\n"
                       "info = f0f1f2f3f4f5f6f7f8f9 (10 bytes), L = 42\n"
                       "PRK  = HMAC-SHA-256(salt, IKM) =\n"
                       "077709362c2e32df0ddc3f0dc47bba6390b6c73bb50f9c3122ec844ad7c2b3e5\n"
                       "T(1) = HMAC-SHA-256(PRK, info ‖ 01) =\n"
                       "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf\n"
                       "T(2) = HMAC-SHA-256(PRK, T(1) ‖ info ‖ 02) =\n"
                       "34007208d5b887185865b4b0a85a993b89b9b65683d60f0106d28fff039d0b6f\n"
                       "OKM  = first 42 bytes of T(1) ‖ T(2) =\n"
                       "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865\n\n"
                       "Same IKM and salt, info ending in fa instead of f9 (L = 42):\n"
                       "bf122f37d10965c8455ecbd2bc73d5da5347d0ce772e54305d528295a64ffb7c567f5042e2d7e5803b40",
            "pitfall": "Deriving the encryption key and the MAC key with the same info string. HKDF then returns "
                       "identical bytes for both, so the code silently uses one key for two purposes.",
            "question": _question(
                MAC + "-3-q", MAC + "-3",
                "A service derives two keys from one X25519 shared secret with HKDF-SHA-256, one with info "
                "\"v1 client-to-server\" and one with info \"v1 server-to-client\". What does the info string "
                "achieve?",
                [
                    "It makes the two keys independent, so learning one tells an attacker nothing about the other",
                    "It adds secret entropy, so a weak shared secret becomes a strong key",
                    "It replaces the extract step, so no salt is needed",
                    "It encrypts the shared secret before the secret is stored",
                ],
                "a",
                "info is public context that the expand step mixes into every output block. Different info "
                "values give outputs that look unrelated, so each direction gets its own key. info adds no "
                "secrecy: the strength of both keys still comes from the shared secret.",
            ),
            "checks": [
                {"fn": "hash.hkdfSha256",
                 "args": ["0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b", "000102030405060708090a0b0c",
                          "f0f1f2f3f4f5f6f7f8f9", 42],
                 "expect": "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf34007208d5b887185865"},
                {"fn": "hash.hkdfSha256",
                 "args": ["0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b", "000102030405060708090a0b0c",
                          "f0f1f2f3f4f5f6f7f8f9", 32],
                 "expect": "3cb25f25faacd57a90434f64d0362f2a2d2d0a90cf1a5a4c5db02d56ecc4c5bf"},
                {"fn": "hash.hkdfSha256",
                 "args": ["0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b0b", "000102030405060708090a0b0c",
                          "f0f1f2f3f4f5f6f7f8fa", 42],
                 "expect": "bf122f37d10965c8455ecbd2bc73d5da5347d0ce772e54305d528295a64ffb7c567f5042e2d7e5803b40"},
            ],
        },
        {
            "id": MAC + "-4",
            "title": "Password hashing with PBKDF2 and Argon2id",
            "paragraphs": [
                "Passwords are the weakest secrets a system stores. Eight random lowercase letters carry only "
                "8 × log₂ 26 ≈ 37.6 bits, and passwords that people choose carry far less. When an attacker "
                "steals a password database, guessing happens offline at hardware speed; with one plain SHA-256 "
                "per password, a single graphics card tests billions of guesses per second. Password storage "
                "therefore needs two defences. A unique random salt per password (at least 32 bits under "
                "SP 800-63B-4; 16 bytes is common) makes precomputed tables useless and stops one guess from "
                "testing every account at once. A deliberately expensive function, tuned by a cost parameter, "
                "makes every guess slow while one login stays fast enough.",
                "PBKDF2 (RFC 8018, approved in NIST SP 800-132) iterates a pseudorandom function: "
                "U₁ = HMAC(P, S ‖ INT(i)), Uⱼ = HMAC(P, Uⱼ₋₁), and output block T(i) = U₁ ⊕ U₂ ⊕ … ⊕ U_c for c "
                "iterations. The OWASP Password Storage Cheat Sheet asks for at least 600,000 iterations of "
                "PBKDF2-HMAC-SHA-256, the usual choice where FIPS 140 validated algorithms are required. Each "
                "iteration costs two SHA-256 compressions, so one guess costs about 1.2 million compressions "
                "instead of one. PBKDF2 costs only computation, which graphics cards and custom chips run in "
                "parallel cheaply. Do not request more output than the hash length for password storage: each "
                "extra block costs the server another c iterations, while an attacker tests the first block "
                "alone.",
                "Argon2id (RFC 9106) is memory-hard. Each evaluation fills m KiB of memory and makes t passes "
                "over it in p parallel lanes, so every parallel guess also needs its own memory, which is "
                "expensive on attack hardware. It uses data-independent memory access in the first half pass, "
                "which resists side channels, and data-dependent access afterwards, which resists trade-off "
                "attacks. OWASP's minimum is m = 19 MiB (19,456 KiB), t = 2, p = 1. RFC 9106 recommends 2 GiB "
                "with t = 1, or 64 MiB with t = 3 when memory is tight. Store the result as a PHC string that "
                "records algorithm, version, parameters, salt and hash, so that the parameters can be raised "
                "later by rehashing at the next successful login.",
                "SP 800-63B-4 (July 2025) sets the rules around the hash. Passwords used as a single factor must "
                "have at least 15 characters (8 when used only within multi-factor authentication), at least 64 "
                "characters should be allowed, and composition rules and periodic forced changes are not "
                "allowed. New passwords are checked against a blocklist of common and compromised values, and "
                "online guessing is limited to at most 100 consecutive failures per account. The guideline also "
                "recommends an extra keyed step with a secret key (often called a pepper) that is stored apart "
                "from the database, ideally inside a hardware security module, so that a stolen database alone "
                "is not enough to start guessing.",
            ],
            "example": "Search space of 8 random lowercase letters: entropy.uniform(26, 8) = 37.60 bits\n"
                       "(26^8 = 208,827,064,576 candidates)\n\n"
                       "Plain SHA-256, one fast hash per guess (never store passwords like this):\n"
                       "SHA-256(\"correct horse battery staple\") =\n"
                       "c4bbcb1fbec99d65bf59d85c8cb62ee2db963f0fe106f483d9afa73bd4e39a8a\n\n"
                       "PBKDF2-HMAC-SHA-256, RFC 7914 §11 vector (P = \"Password\", S = \"NaCl\", c = 80000, 64 bytes):\n"
                       "4ddcd8f60b98be21830cee5ef22701f9641a4418d04c0414aeff08876b34ab56a1d425a1225833549adb841b51c9b3176a272bdebba1d078478f62b397f33c8d\n\n"
                       "Argon2id at the OWASP minimum as a PHC string\n"
                       "(fixed teaching salt \"0123456789abcdef\"; real salts are random):\n"
                       "$argon2id$v=19$m=19456,t=2,p=1$MDEyMzQ1Njc4OWFiY2RlZg$gy5SuVm5Z7Vw7keB9se9p87QGcomaseB/S2U1OhTsM0",
            "pitfall": "Storing SHA-256(salt ‖ password). The salt stops precomputed tables, but one fast hash per "
                       "guess still lets a single graphics card test billions of candidate passwords per second.",
            "question": _question(
                MAC + "-4-q", MAC + "-4",
                "A team stores PBKDF2-HMAC-SHA-256 hashes with 600,000 iterations and requests 64 bytes of "
                "output \"for extra security\". What is the problem?",
                [
                    "PBKDF2 cannot produce more than 32 bytes, so the call fails",
                    "The longer output makes a per-password salt unnecessary",
                    "A longer output lets the attacker skip the iterations entirely",
                    "Each extra 32-byte block costs the server another 600,000 iterations, while an attacker "
                    "can test guesses against the first block alone",
                ],
                "d",
                "PBKDF2 computes every output block with the full iteration count. The server pays twice for 64 "
                "bytes, but a guess is already confirmed or rejected by the first 32-byte block, so the "
                "attacker's cost per guess does not rise. Request the hash length (32 bytes) for password "
                "storage.",
            ),
            "checks": [
                {"fn": "entropy.uniform", "args": [26, 8], "expect": "37.60"},
                {"fn": "hash.sha256", "args": ["correct horse battery staple"],
                 "expect": "c4bbcb1fbec99d65bf59d85c8cb62ee2db963f0fe106f483d9afa73bd4e39a8a"},
                {"fn": "hash.pbkdf2Sha256", "args": ["Password", "NaCl", 80000, 64],
                 "expect": "4ddcd8f60b98be21830cee5ef22701f9641a4418d04c0414aeff08876b34ab56a1d425a1225833549adb841b51c9b3176a272bdebba1d078478f62b397f33c8d"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "HMAC",
            "equation": "HMAC(K, m) = H((K′ ⊕ opad) ‖ H((K′ ⊕ ipad) ‖ m))",
            "symbols": "H: the hash function (SHA-256); K′: the key padded with zero bytes to the 64-byte block, "
                       "or hashed first if longer; ipad: 64 bytes of 0x36; opad: 64 bytes of 0x5c; ‖: "
                       "concatenation; ⊕: bitwise XOR",
            "assumptions": "The compression function behaves as a pseudorandom function; K is secret and random, "
                           "32 bytes for HMAC-SHA-256",
            "example": "RFC 4231 test case 2: HMAC-SHA-256(\"Jefe\", \"what do ya want for nothing?\") = "
                       "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843",
        },
        {
            "title": "HKDF (RFC 5869)",
            "equation": "PRK = HMAC(salt, IKM); T(i) = HMAC(PRK, T(i − 1) ‖ info ‖ i); OKM = first L bytes of "
                        "T(1) ‖ T(2) ‖ …",
            "symbols": "IKM: input keying material; salt: optional non-secret random value; info: context "
                       "string; i: one-byte block counter from 1; T(0): empty; L: output length, at most "
                       "255 × 32 = 8,160 bytes for SHA-256",
            "assumptions": "The IKM contains enough entropy; every purpose uses its own info value",
            "example": "RFC 5869 test case 1: L = 42 needs ⌈42 / 32⌉ = 2 blocks, so OKM = T(1) ‖ the first 10 "
                       "bytes of T(2) = 3cb25f25…ecc4c5bf ‖ 34007208d5b887185865",
        },
        {
            "title": "Offline password-guessing time",
            "equation": "time ≈ N × w ÷ R",
            "symbols": "N: number of candidate passwords; w: hash compressions per guess; R: compressions per "
                       "second the attacker can afford",
            "assumptions": "The attacker holds the salt and hash and searches the whole space; computation, not "
                           "memory, is the bottleneck (true for SHA-256 and PBKDF2, not for Argon2id)",
            "example": "N = 26⁸ ≈ 2.09 × 10¹¹ and R = 10¹⁰ per second: plain SHA-256 (w = 1) ≈ 21 s; PBKDF2 with "
                       "600,000 iterations (w ≈ 1.2 × 10⁶) ≈ 2.5 × 10⁷ s ≈ 290 days",
        },
    ],
    "lab": {
        "tool": "mac-kdf",
        "preset": {"panel": "mac", "message": "amount=100&to=alice", "keyText": "teaching-key",
                   "extension": "&to=mallory"},
        "title": "Forge a naive MAC, then derive and stretch keys",
        "brief": "Forge a SHA-256(key ‖ message) tag with a length-extension attack and watch HMAC-SHA256 reject "
                 "the same forgery, derive keys step by step with HKDF (RFC 5869 test case 1), and compare plain "
                 "SHA-256, PBKDF2 and Argon2id password hashing by their cost to an attacker.",
    },
    "steps": [
        "On the **MAC** tab, keep **Message** `amount=100&to=alice` and **Key** `teaching-key` and press "
        "**Run**. Note the naive tag SHA-256(key ‖ message) and the HMAC-SHA256 tag.",
        "Press **Forge with length extension**. The attacker appends the SHA-256 padding and the **Extension** "
        "`&to=mallory`, then computes a new tag from the naive tag alone. Check that the naive check accepts the "
        "forged message and that HMAC rejects it.",
        "Open the **HKDF** tab. **Input keying material (hex)**, **Salt (hex)**, **Info (hex)** and **Output "
        "length** 42 hold RFC 5869 test case 1. Press **Run** and compare PRK and OKM with the values in "
        "lesson 3.",
        "Press **Compare** to pin this run, change the last byte of **Info (hex)** from f9 to fa and press "
        "**Run**. PRK stays the same, while the whole OKM changes.",
        "Open the **Password hashing** tab with **Password** `correct horse battery staple`, **PBKDF2 "
        "iterations** 600000, **Argon2id memory (KiB)** 19456 and **Argon2id passes** 2, and press **Run**. Then "
        "set **PBKDF2 iterations** to 1000, run again and compare the attacker's guesses per second.",
    ],
    "expected": "With the preset, the naive tag is "
                "f2f301a2141e806da6a8feba4b0d5e94059a0ceaf2630add0ebac3cd0a5ad372 and the HMAC-SHA256 tag is "
                "93331b0b4ce9c2653c8c9bcfcb5221bec340662e5224beed5e0c7e4d1bb8b34e. The length-extension forgery "
                "builds a 63-byte message (the 19-byte message, 33 bytes of SHA-256 padding ending in the bit "
                "length 0xf8 = 248, and the 11-byte extension) with the tag "
                "177dea4e630db97d939e0ecdbc20c8af0fe151fd6b05b15173b4e56712475d72. The naive check accepts it; "
                "HMAC-SHA256 rejects it.",
    "challenge": {
        "task": "Build a password verification demonstration for the fictional Larkspur Library members' "
                "portal with an established password-hashing implementation: Argon2id from pyca/cryptography or "
                "argon2-cffi, or PBKDF2-HMAC-SHA-256 from hashlib or Web Crypto. It must register users, verify "
                "logins, reject wrong passwords and upgrade stored hashes to stronger parameters.",
        "acceptance": [
            "Uses a library implementation of Argon2id (m ≥ 19,456 KiB, t ≥ 2, p = 1) or PBKDF2-HMAC-SHA-256 "
            "with at least 600,000 iterations; no hand-written hash or KDF",
            "Generates a unique salt of at least 16 bytes per password with a CSPRNG and stores algorithm, "
            "parameters, salt and hash together (for example as a PHC string)",
            "Verifies with the library's verify function or a constant-time comparison, and shows that a wrong "
            "password and a modified stored hash are both rejected",
            "Rehashes with stronger parameters at the next successful login and shows the old and new records",
            "Applies SP 800-63B-4: at least 15 characters for single-factor passwords, a blocklist check, no "
            "composition rules and a limit of 100 consecutive failed attempts",
            "Never logs or stores the plaintext password, and explains where an optional pepper key would be kept",
        ],
    },
    "practice": [
        _question(
            MAC + "-p1", MAC + "-2",
            "A webhook verifier compares the received HMAC with if (received === expected) in JavaScript. Which "
            "change fixes the weakness without changing the protocol?",
            [
                "Use crypto.subtle.verify, or crypto.timingSafeEqual on equal-length buffers, so that the "
                "comparison time does not depend on where the tags differ",
                "Truncate both tags to 8 bytes before comparing them",
                "Switch the tag to SHA-256(secret ‖ payload) so that no comparison is needed",
                "Compare the tags as Base64 strings instead of hex strings",
            ],
            "a",
            "=== on strings can stop at the first differing character, so the response time leaks how much of "
            "a forged tag is correct. A constant-time comparison, or Web Crypto's verify, removes that signal. "
            "Truncation weakens the tag, a new encoding leaks the same way, and SHA-256(secret ‖ payload) is "
            "forgeable by length extension.",
        ),
        _question(
            MAC + "-p2", MAC + "-3",
            "Which input to HKDF-SHA-256 normally has to be secret?",
            [
                "The salt",
                "The info string",
                "The output length L",
                "The input keying material (IKM)",
            ],
            "d",
            "All of HKDF's secrecy comes from the IKM, for example a Diffie–Hellman shared secret. The salt is a "
            "non-secret randomizer for the extract step, info is public context, and L is public too.",
        ),
        _question(
            MAC + "-p3", MAC + "-4",
            "An attacker with a stolen password database computes 10¹⁰ SHA-256 compressions per second. How long "
            "does a full search of all 26⁸ eight-letter lowercase passwords take with plain SHA-256 (one "
            "compression per guess) and with PBKDF2-HMAC-SHA-256 at 600,000 iterations (about 1.2 million "
            "compressions per guess)?",
            [
                "About 21 seconds for both, because the salt is stored next to the hash",
                "About 21 seconds with plain SHA-256 and about 290 days with PBKDF2",
                "About 290 days with plain SHA-256 and about 21 seconds with PBKDF2",
                "Longer than the age of the universe in both cases",
            ],
            "b",
            "26⁸ ≈ 2.09 × 10¹¹ guesses at 10¹⁰ per second take about 21 s with one compression each. Multiplying "
            "the work per guess by 1.2 million gives about 2.5 × 10⁷ s, roughly 290 days. The work factor buys "
            "time but cannot rescue short passwords, which is why SP 800-63B-4 asks for length.",
        ),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            _question(
                MAC + "-e1", MAC + "-1",
                "Which property does an HMAC tag provide on its own?",
                [
                    "Confidentiality of the message",
                    "Proof to a third party that the sender wrote the message",
                    "Detection of any change to the message by someone who does not hold the key",
                    "Protection against the replay of an old message",
                ],
                "c",
                "A MAC gives integrity and data-origin authentication between key holders. It hides nothing, "
                "convinces no third party because both sides hold the key, and accepts an old message again "
                "unless a counter or timestamp is part of the MAC input.",
            ),
            _question(
                MAC + "-e2", MAC + "-2",
                "An API authenticates requests with SHA-256(secret ‖ query) and accepts a request if the digest "
                "matches. What can an attacker who sees one authenticated query do?",
                [
                    "Recover the secret from the digest",
                    "Produce a valid digest for the query followed by SHA-256 padding and extra parameters of "
                    "its choice",
                    "Nothing, because SHA-256 is collision resistant",
                    "Replace the query with any other query of the same length",
                ],
                "b",
                "SHA-256's output is its internal state, so the attacker can continue hashing after the original "
                "query and its padding: a length-extension attack. Collision resistance does not prevent it, and "
                "the secret itself is never revealed. HMAC-SHA-256 is the fix.",
            ),
            _question(
                MAC + "-e3", MAC + "-3",
                "Why does HKDF run an extract step before expand when its input is a Diffie–Hellman shared "
                "secret?",
                [
                    "The shared secret is not uniformly random, and extract concentrates its entropy into a "
                    "pseudorandom key that expand can safely use",
                    "Extract makes HKDF slow enough to resist password guessing",
                    "Extract encrypts the shared secret so that it can be stored",
                    "Expand only accepts inputs of exactly 13 bytes",
                ],
                "a",
                "Expand assumes that its key is a uniformly random PRK. A Diffie–Hellman or ECDH output has "
                "algebraic structure, so HKDF first applies HMAC with a salt to turn it into a PRK. HKDF is fast "
                "by design and is not a password-hashing function.",
            ),
            _question(
                MAC + "-e4", MAC + "-4",
                "Which Argon2id setting meets the OWASP minimum cited in this course?",
                [
                    "m = 19,456 KiB, t = 1, p = 1",
                    "m = 4,096 KiB, t = 2, p = 1",
                    "m = 64 KiB, t = 2, p = 1",
                    "m = 19,456 KiB, t = 2, p = 1",
                ],
                "d",
                "OWASP's minimum Argon2id configuration is 19 MiB (19,456 KiB) of memory, 2 passes and 1 lane. "
                "With 19 MiB one pass is not enough; the cheat sheet's one-pass option needs 46 MiB. Less memory "
                "lets an attacker run more guesses in parallel on the same hardware.",
            ),
            _question(
                MAC + "-e5", MAC + "-4",
                "Which password policy follows SP 800-63B-4 for a single-factor login?",
                [
                    "At least 8 characters with one digit and one symbol, changed every 90 days",
                    "At least 12 characters, no blocklist and unlimited login attempts",
                    "At least 15 characters, at least 64 allowed, a blocklist check, no composition rules and no "
                    "periodic forced change",
                    "At least 15 characters, a forced change every 30 days and stored password hints",
                ],
                "c",
                "SP 800-63B-4 requires at least 15 characters for single-factor passwords, should allow at least "
                "64, forbids composition rules, periodic forced changes and hints, and requires a blocklist check "
                "and a limit on failed attempts.",
            ),
        ],
    },
    "sources": [
        {"title": "RFC 2104: HMAC: Keyed-Hashing for Message Authentication",
         "url": "https://www.rfc-editor.org/rfc/rfc2104"},
        {"title": "RFC 5869: HMAC-based Extract-and-Expand Key Derivation Function (HKDF)",
         "url": "https://www.rfc-editor.org/rfc/rfc5869"},
        {"title": "RFC 9106: Argon2 Memory-Hard Function for Password Hashing and Proof-of-Work Applications",
         "url": "https://www.rfc-editor.org/rfc/rfc9106"},
        {"title": "NIST SP 800-63B-4: Digital Identity Guidelines, Authentication and Authenticator Management",
         "url": "https://csrc.nist.gov/pubs/sp/800/63/b/4/final"},
        {"title": "OWASP Password Storage Cheat Sheet",
         "url": "https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html"},
    ],
}

# ---------------------------------------------------------------------------------------------------
# Course 14 — Secure Randomness and Key Management
# ---------------------------------------------------------------------------------------------------

KM = "crypto-key-management"

KEY_MANAGEMENT = {
    "id": KM,
    "version": 1,
    "order": 14,
    "level": "intermediate",
    "category": "key-management",
    "title": "Secure Randomness and Key Management",
    "summary": "Generate keys from a CSPRNG, protect them with key-encryption keys inside an HSM or KMS, rotate "
               "and revoke them through the SP 800-57 key states, and keep AES-GCM nonces unique within their "
               "limits.",
    "difficulty": "Intermediate",
    "minutes": 90,
    "prerequisites": ["crypto-randomness", "crypto-encryption-modes"],
    "objectives": [
        "Generate keys from an operating-system CSPRNG at the required security strength",
        "Design envelope encryption with data keys wrapped by a non-extractable key-encryption key",
        "Plan cryptoperiods, rotation and revocation with the SP 800-57 key states",
        "Calculate AES-GCM nonce budgets and choose between counter and random nonces",
    ],
    "lessons": [
        {
            "id": KM + "-1",
            "title": "Secure key generation",
            "paragraphs": [
                "A key is only as strong as the process that generated it. Its bits must be unpredictable to an "
                "attacker, so they must come from a cryptographically secure random bit generator (CSPRNG) "
                "seeded with real entropy, and there must be enough of them: 128 bits for AES-128, and 256 bits "
                "for AES-256 or an HMAC-SHA-256 key. In practice, use the operating system's generator: "
                "getrandom() on Linux, BCryptGenRandom on Windows, crypto.getRandomValues or "
                "crypto.subtle.generateKey in browsers and Node.js, secrets.token_bytes in Python, or the "
                "key-generation call of an HSM or KMS. NIST SP 800-90A Rev. 1, SP 800-90B and SP 800-90C "
                "specify the approved generators, entropy sources and constructions behind them.",
                "Key generation fails in quiet ways. General-purpose generators such as Math.random, Python's "
                "random module or a linear congruential generator are predictable from a few outputs (course "
                "6). A generator seeded from the clock or a process ID has only as many states as there are "
                "plausible seeds: in 2008 a Linux distribution shipped an OpenSSL patch that left the process ID "
                "as the only seed, so each key type, size and processor architecture had at most 32,768 "
                "possible keys. Devices that create keys at first boot, before the entropy pool is ready, have "
                "produced duplicate keys and RSA moduli that share a prime. Cloned virtual machines and forked "
                "processes can repeat a generator's state unless it reseeds.",
                "A key is more than its bits. Record metadata when it is created: a key identifier (kid), "
                "algorithm and length, purpose and allowed operations (encrypt, wrap, sign), owner, creation and "
                "activation dates, cryptoperiod and state. Give every key one purpose: never use the same key "
                "for encryption and for a MAC, or with two different algorithms. Generate private keys inside "
                "the boundary where they will be used, such as an HSM, a secure enclave or a non-extractable Web "
                "Crypto key, so that the key never exists in application memory. And never turn a password into "
                "a key with a plain hash; that needs a password-hashing function (course 13).",
            ],
            "example": "Python:  key = secrets.token_bytes(32)        # AES-256-GCM key from the OS CSPRNG\n"
                       "Browser: await crypto.subtle.generateKey({ name: \"AES-GCM\", length: 256 }, false,\n"
                       "                                         [\"encrypt\", \"decrypt\"])\n"
                       "         (extractable = false: scripts can use the key but cannot export it)\n\n"
                       "Strength of what was generated:\n"
                       "32 random bytes:            entropy.uniform(256, 32) = 256.00 bits\n"
                       "32 random hex characters:   entropy.uniform(16, 32) = 128.00 bits (only 16 bytes of key)\n"
                       "8 random lowercase letters: entropy.uniform(26, 8) = 37.60 bits (a search of minutes)",
            "pitfall": "Generating keys with Math.random or Python's random module. Their internal state can be "
                       "recovered from a few outputs, after which every \"random\" key is predictable.",
            "question": _question(
                KM + "-1-q", KM + "-1",
                "A developer creates an AES-256 key as SHA-256 of the current time in milliseconds. Why is this "
                "key weak?",
                [
                    "A 256-bit SHA-256 output is too long to be used as an AES key",
                    "SHA-256 is not collision resistant enough to produce keys",
                    "The key has only as much entropy as the attacker's uncertainty about the timestamp, a few "
                    "tens of bits, however long the hash output is",
                    "Hashing removes entropy, so the key has fewer than 256 possible values",
                ],
                "c",
                "Hashing cannot add entropy. If the attacker knows the creation day, there are only 86,400,000 "
                "candidate milliseconds, about 26 bits, and the attacker can hash every candidate and test it. "
                "Keys must come from a CSPRNG.",
            ),
            "checks": [
                {"fn": "entropy.uniform", "args": [256, 32], "expect": "256.00"},
                {"fn": "entropy.uniform", "args": [16, 32], "expect": "128.00"},
                {"fn": "entropy.uniform", "args": [26, 8], "expect": "37.60"},
            ],
        },
        {
            "id": KM + "-2",
            "title": "Key storage, wrapping and hardware boundaries",
            "paragraphs": [
                "Applications protect data with a key hierarchy. Data-encryption keys (DEKs) encrypt the data "
                "itself, often one per file, record or tenant. A key-encryption key (KEK, called a key-wrapping "
                "key in SP 800-57) encrypts the DEKs. This is envelope encryption: each ciphertext is stored "
                "with its wrapped DEK and the KEK's identifier, while the KEK stays inside a hardware security "
                "module (HSM) or a key management service (KMS) and never leaves it. To decrypt, the application "
                "asks the KMS to unwrap the DEK, uses it in memory and discards it. Bulk data never travels to "
                "the KMS, and rotating the KEK only means re-wrapping small DEKs.",
                "Wrapping must be authenticated; otherwise a modified wrapped key goes unnoticed and unwraps to "
                "garbage or to a key the attacker influenced. AES Key Wrap (AES-KW, RFC 3394, specified with its "
                "padded variant AES-KWP in NIST SP 800-38F) is a deterministic, authenticated wrap designed for "
                "keys; AES-GCM is also used. Bind metadata to the wrapped key: with AES-GCM, put the key "
                "identifier, purpose and tenant in the associated data, so that a wrapped key copied into "
                "another record or tenant fails to unwrap. Never keep a DEK in plaintext next to the data it "
                "protects, and never let one reach a cache, a log or a crash dump.",
                "HSMs, validated under FIPS 140-3, and cloud KMS services keep keys inside a protected boundary. "
                "Keys are generated inside, marked non-extractable and used through an API that enforces access "
                "control and writes an audit log. Good deployments separate duties, so that no single "
                "administrator can both use and export a key; they require several approvers for destructive "
                "operations and back up keys only by wrapping them under a backup KEK. In browsers, a Web Crypto "
                "key created with extractable set to false cannot be exported by script, although any script "
                "running in the page can still use it. Keys never belong in source code, container images, "
                "configuration files in version control, or logs.",
            ],
            "example": "Envelope encryption with AES Key Wrap (RFC 3394 §4.6 test vector)\n"
                       "KEK (256-bit, stays in the HSM)  = 000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f\n"
                       "DEK (256-bit, one per record)    = 00112233445566778899aabbccddeeff000102030405060708090a0b0c0d0e0f\n"
                       "AES-KW(KEK, DEK) = 28c9f404c4b810f4cbccb35cfb87f8263f5786e2d80ed326cbc7f0e71a99f43bfb988b9b7a02dd21\n"
                       "                   (40 bytes: the 32-byte key plus an 8-byte integrity check)\n\n"
                       "Stored record: { kid: \"kek-2026-1\", alg: \"A256KW\", wrappedDek: \"28c9f404…7a02dd21\",\n"
                       "                 nonce: \"…\", ciphertext: \"…\" }\n"
                       "One changed bit in wrappedDek -> unwrap fails its integrity check, no key is released.",
            "pitfall": "Encrypting data keys with an unauthenticated mode, or keeping a plaintext copy of each data "
                       "key \"for speed\". The KEK then protects nothing, and a tampered wrapped key goes unnoticed.",
            "question": _question(
                KM + "-2-q", KM + "-2",
                "Why does envelope encryption make rotating the key-encryption key cheap?",
                [
                    "Only the small wrapped data keys are re-wrapped under the new KEK; the bulk data stays "
                    "encrypted under its data keys",
                    "The KEK is derived from the data, so it never needs to change",
                    "Rotation deletes all old ciphertexts, so nothing has to be re-encrypted",
                    "The HSM re-encrypts all stored data automatically in hardware",
                ],
                "a",
                "The KEK only protects DEKs. Rotating it means unwrapping each DEK with the old KEK and wrapping "
                "it with the new one, a few dozen bytes per record, while the data encrypted under the DEKs stays "
                "untouched. Re-encrypting the data is needed only when a DEK itself may be exposed.",
            ),
        },
        {
            "id": KM + "-3",
            "title": "Cryptoperiods, rotation and revocation",
            "paragraphs": [
                "A cryptoperiod is the time during which a key may be used. NIST SP 800-57 Part 1 Rev. 5 is the "
                "current revision; Rev. 6 appeared as an initial public draft in December 2025. For symmetric "
                "keys it splits the cryptoperiod into an originator-usage period (OUP), when the key may apply "
                "protection such as encryption, and a recipient-usage period (RUP), when it may only process "
                "protected data, such as decrypting it. Its suggested values include an OUP of up to two years "
                "for a symmetric data-encryption key with an RUP ending at most three years after the OUP, one "
                "to three years for a private signature key, and a single transaction for an ephemeral "
                "key-agreement key. Shorter periods limit how much data one compromise exposes.",
                "SP 800-57 tracks every key through six states. Pre-activation: generated but not yet "
                "authorized. Active: may protect and process. Suspended: temporarily not used, for example "
                "during an investigation. Deactivated: no longer applies protection, but may still process data "
                "that is already protected, such as decrypting old records. Compromised: an unauthorized party "
                "may know it, so it never protects again. Destroyed: the key material is erased, while its "
                "metadata may be kept for audits. Rotation activates a new key version and deactivates the old "
                "one when its OUP ends. The old version keeps decrypting during its RUP and is destroyed once "
                "its data has been re-encrypted or has expired.",
                "Revocation is the response to compromise, and it must be planned before it is needed. Move the "
                "key to the compromised state at once, stop all protection with it, generate a replacement and "
                "re-protect the affected data. Re-wrapping is enough when only the KEK leaked; if the wrapped "
                "DEKs leaked as well, the attacker can unwrap them, so the data must be re-encrypted under new "
                "DEKs. Copies the attacker already holds stay readable, which is why fast detection and short "
                "cryptoperiods matter. Public keys are revoked by publishing the fact, for example in a "
                "certificate revocation list. A key inventory that records what each key protects makes all of "
                "this possible.",
            ],
            "example": "Policy: cryptoperiod (OUP) 90 days, retention (RUP) ends 365 days after activation\n"
                       "today = 2026-12-20\n\n"
                       "kid         activated   age  successor  compromised  action\n"
                       "orders-v1   2025-12-10  375  orders-v2  no           destroy (RUP over)\n"
                       "orders-v4   2026-09-06  105  orders-v5  no           decrypt-only\n"
                       "orders-v5   2026-12-05   15  none       no           use\n"
                       "reports-v1  2026-09-01  110  none       no           rotate (OUP over, no successor)\n"
                       "backup-v2   2026-11-02   48  none       yes          revoked",
            "pitfall": "Rotating the KEK but leaving the old version enabled for encryption, or destroying it before "
                       "every data key wrapped under it has been re-wrapped. The first defeats rotation; the second "
                       "makes data unreadable.",
            "question": _question(
                KM + "-3-q", KM + "-3",
                "Under SP 800-57, what may a deactivated symmetric data-encryption key still be used for?",
                [
                    "Encrypting new data until a successor key is ready",
                    "Nothing at all, because it must be destroyed immediately",
                    "Wrapping other keys for backup",
                    "Decrypting data that was encrypted during its originator-usage period",
                ],
                "d",
                "A deactivated key no longer applies protection, but it may still process protected data during "
                "its recipient-usage period, for example to decrypt old records until they are re-encrypted or "
                "expire. It is destroyed after that, not before.",
            ),
        },
        {
            "id": KM + "-4",
            "title": "Nonce and IV management",
            "paragraphs": [
                "AES-GCM needs a 96-bit nonce that is unique for every encryption under a key. If a nonce "
                "repeats, both messages were encrypted with the same keystream, so the XOR of the two "
                "ciphertexts equals the XOR of the two plaintexts (course 10). Worse, the two tags give the "
                "attacker equations that reveal the GHASH authentication key H, after which it can forge valid "
                "tags for messages of its choice under that key. NIST SP 800-38D therefore requires that the "
                "probability of any nonce repeating under one key stays at or below 2^−32, and it allows two ways "
                "to achieve this: deterministic nonces and random nonces.",
                "The deterministic construction (SP 800-38D §8.2.1) builds the nonce from a fixed field that "
                "identifies the device or context and an invocation field, a counter that never repeats for that "
                "key. With a 32-bit fixed field and a 64-bit counter, the counter cannot run out in practice, but "
                "it must survive restarts and must never be shared between processes without coordination; a "
                "counter that resets to zero after a crash repeats nonces. The random construction draws 96 bits "
                "from a CSPRNG for every message. By the birthday bound, q random nonces collide with probability "
                "about q²/2^97, so SP 800-38D §8.3 limits a key to 2^32 encryptions with random nonces. Count "
                "encryptions per key and rotate before the budget is spent.",
                "Some designs remove this single point of failure. AES-GCM-SIV (RFC 8452) is nonce-misuse "
                "resistant: it derives the encryption IV from the message and the nonce, so a repeated nonce "
                "only reveals whether the same message was encrypted twice and does not expose the "
                "authentication key. Deriving a fresh key for every message or session with HKDF also helps, "
                "because a key used once cannot repeat a nonce. Other modes have their own rules: a CBC IV must "
                "be unpredictable, not just unique, and CTR counter blocks must never overlap between messages. "
                "Nonces and IVs are not secret; they travel or are stored next to the ciphertext.",
            ],
            "example": "Random 96-bit nonces: at most 2^32 = 4,294,967,296 encryptions per key (SP 800-38D §8.3)\n"
                       "  1,000,000 messages per day:  4,294,967,296 / 1,000,000  ≈ 4,295 days (about 11.8 years)\n"
                       "  50,000,000 messages per day: 4,294,967,296 / 50,000,000 ≈ 85.9 days\n"
                       "                               -> rotate the key at least every 85 days\n"
                       "  Collision probability after q = 2^32 messages ≈ q² / 2^97 = 2^-33 ≈ 1.2 × 10^-10\n\n"
                       "Deterministic nonce (SP 800-38D §8.2.1): fixed field ‖ 64-bit counter\n"
                       "  device 1, message 5: 00000001 ‖ 0000000000000005 = 000000010000000000000005",
            "pitfall": "Drawing random 96-bit nonces without counting encryptions per key, or restarting a counter "
                       "at zero after a crash. Either way, a nonce eventually repeats under the same key.",
            "question": _question(
                KM + "-4-q", KM + "-4",
                "A service encrypts 50,000,000 messages per day with AES-GCM under one key and random 96-bit "
                "nonces. What does SP 800-38D require?",
                [
                    "Nothing, because 96-bit nonces never repeat in practice",
                    "Rotating the key before it reaches 2^32 encryptions, which happens after about 86 days",
                    "Switching to 64-bit random nonces to save space",
                    "Rotating the key once every two years, as for any data-encryption key",
                ],
                "b",
                "With random nonces, one key may perform at most 2^32 encryptions. At 50 million per day that "
                "budget is spent after about 85.9 days, long before a two-year cryptoperiod ends. A shorter "
                "cryptoperiod, a deterministic counter nonce or per-message keys solve it.",
            ),
        },
    ],
    "formulas": [
        {
            "title": "Random-nonce collision probability",
            "equation": "Pr[some nonce repeats] ≈ q² ÷ 2^(n + 1)",
            "symbols": "q: encryptions under one key; n: nonce length in bits (96 for AES-GCM)",
            "assumptions": "Nonces are drawn uniformly and independently from a CSPRNG, and q is much smaller "
                           "than 2^(n/2)",
            "example": "q = 2^32 and n = 96: Pr ≈ 2^64 ÷ 2^97 = 2^−33 ≈ 1.2 × 10^−10, inside the SP 800-38D bound "
                       "of 2^−32",
        },
        {
            "title": "Days until the random-nonce budget is spent",
            "equation": "d = 2^32 ÷ r",
            "symbols": "r: encryptions per day under one key; 2^32: the SP 800-38D §8.3 limit for random nonces",
            "assumptions": "A constant message rate and a single key version",
            "example": "r = 50,000,000: d = 4,294,967,296 ÷ 50,000,000 ≈ 85.9 days, so rotate at least every 85 "
                       "days",
        },
        {
            "title": "Key action from its age",
            "equation": "action = use if age < OUP; rotate or decrypt-only if OUP ≤ age < RUP; destroy if "
                        "age ≥ RUP; revoked if compromised",
            "symbols": "age: whole days since activation; OUP: originator-usage period (cryptoperiod); RUP: end "
                       "of the recipient-usage period (retention); rotate: no successor exists yet",
            "assumptions": "Dates are calendar days in UTC; compromise overrides every other rule",
            "example": "Activated 2026-09-01, today 2026-12-20: age = 110 ≥ 90 (OUP) and < 365 (RUP), no "
                       "successor → rotate",
        },
    ],
    "lab": {
        "tool": "key-lifecycle",
        "preset": {"scenario": "routine", "days": 365, "cryptoperiodDays": 90, "messagesPerDay": 1000000,
                   "nonceLimitExponent": 32, "rotate": "schedule", "rewrap": False},
        "title": "Run a key through its lifecycle",
        "brief": "Simulate a year of key versions moving through the SP 800-57 states, then break the policy on "
                 "purpose: stop rotating, compromise a key and exceed the random-nonce budget, and read the "
                 "findings that each change produces.",
    },
    "steps": [
        "Press **Run** with the preset: **Scenario** routine, **Simulated days** 365, **Cryptoperiod (days)** 90, "
        "**Messages per day** 1000000 and **Rotation** schedule. Follow one key version in the timeline and the "
        "metadata table from pre-activation to active to deactivated.",
        "Set **Rotation** to never and press **Run**. Read the finding about a key used past its cryptoperiod, "
        "and the number of encryptions the single key performed.",
        "Set **Scenario** to compromise, **Compromise on day** 200 and **Rotation** schedule, and press **Run**. "
        "Find the version that was active on day 200 in the compromised state, and the finding about data still "
        "protected only by that key.",
        "Press **Compare** to pin this run, then turn on **Re-wrap old data on rotation** and press **Run**. "
        "Explain which stored data is now protected by an uncompromised key, and why copies an attacker took "
        "before day 200 stay exposed.",
        "Set **Scenario** to nonce-budget, **Messages per day** 50000000 and **Random-nonce limit (2^n)** 32, "
        "and press **Run**. The budget runs out after about 86 days; lower **Cryptoperiod (days)** until the "
        "finding disappears.",
    ],
    "expected": "With the preset, a new key version becomes active every 90 days, so five versions are active "
                "in turn during the 365 days. Each version moves from pre-activation to active and is "
                "deactivated when its successor becomes active. No policy findings appear: no version is used "
                "past its cryptoperiod, none performs more than about 90 million encryptions (far below 2^32), "
                "and no key is compromised.",
    "challenge": {
        "task": "Design a secure key management workflow for the fictional Fernhill Health Portal, which stores "
                "patient documents encrypted with AES-256-GCM in object storage and runs in two regions. Write "
                "it as a short design document that another engineer could implement and audit.",
        "acceptance": [
            "A key inventory: each key's purpose, algorithm and length, owner, storage location (HSM, KMS or "
            "wrapped), OUP and RUP, and the SP 800-57 states it passes through",
            "Envelope encryption: per-document DEKs from a CSPRNG, wrapped by a non-extractable KEK in a KMS or "
            "HSM, with the key id and document metadata bound as associated data",
            "A rotation plan with reasons for each cryptoperiod, showing when old versions become decrypt-only "
            "and when they are destroyed",
            "A nonce strategy with numbers: counter or random nonces, the per-key budget (2^32 for random 96-bit "
            "nonces) and the rotation trigger it implies",
            "A compromise runbook: detection, revocation, re-encryption (not only re-wrapping) of affected data, "
            "notification and a schedule for rehearsing it",
            "Access control and audit: who can use, rotate, export and destroy keys, with separation of duties "
            "and logged key operations",
        ],
    },
    "practice": [
        _question(
            KM + "-p1", KM + "-2",
            "An attacker copies a wrapped data key from tenant A's record into tenant B's record. Which design "
            "makes the unwrap fail?",
            [
                "Encrypting the wrapped key a second time with the same KEK",
                "Wrapping with AES-GCM and putting the tenant id and key id in the associated data",
                "Storing the wrapped key in Base64 instead of hex",
                "Using a longer data key",
            ],
            "b",
            "Associated data is authenticated but not encrypted. If the tenant id is part of it, unwrapping in "
            "tenant B uses different associated data and the tag check fails. Encoding, key length and double "
            "encryption do not bind the key to its context.",
        ),
        _question(
            KM + "-p2", KM + "-1",
            "Which call is a correct way to create a 256-bit AES key in a browser?",
            [
                "Math.random() called 32 times, each result scaled to one byte",
                "SHA-256 of the user's email address and the current date",
                "crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])",
                "crypto.getRandomValues(new Uint8Array(16)) used as the key",
            ],
            "c",
            "generateKey draws the key from the browser's CSPRNG and, with extractable set to false, keeps the "
            "raw bytes away from scripts. Math.random is predictable, a hash of public data has no secret "
            "entropy, and 16 random bytes are a 128-bit key, not a 256-bit one.",
        ),
        _question(
            KM + "-p3", KM + "-3",
            "A KEK appears in a leaked backup together with all the wrapped data keys. What must the response "
            "include besides moving the KEK to the compromised state?",
            [
                "Re-encrypting the affected data under new data keys, because the attacker can unwrap the old "
                "ones",
                "Re-wrapping the old data keys under a new KEK, which fully restores protection",
                "Nothing more, because the data itself was not in the backup",
                "Extending the KEK's cryptoperiod so that the incident can be investigated",
            ],
            "a",
            "With the KEK and the wrapped DEKs, the attacker can recover every DEK. Re-wrapping only helps "
            "against someone who lacks the old wrapped keys, so the data must be re-encrypted under fresh DEKs. "
            "Copies the attacker already holds stay exposed.",
        ),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            _question(
                KM + "-e1", KM + "-1",
                "Why must keys come from a CSPRNG rather than a fast statistical generator such as a linear "
                "congruential generator (LCG)?",
                [
                    "A CSPRNG produces longer keys",
                    "LCG outputs are not uniformly distributed",
                    "A CSPRNG is faster for bulk key generation",
                    "A few observed LCG outputs let an attacker predict all later outputs, including keys",
                ],
                "d",
                "Statistical quality is not the issue: an LCG passes many statistical tests. Its state can be "
                "recovered from a few outputs, so future keys become predictable. A CSPRNG keeps its future "
                "outputs unpredictable even after an attacker has seen many earlier ones.",
            ),
            _question(
                KM + "-e2", KM + "-2",
                "What does marking a Web Crypto key as non-extractable protect against?",
                [
                    "Scripts exporting the raw key bytes, for example to send them to an attacker's server",
                    "Scripts on the same page using the key to decrypt data",
                    "Losing the key when the page reloads",
                    "Timing attacks on the AES implementation",
                ],
                "a",
                "A non-extractable CryptoKey cannot be exported with exportKey or wrapKey, so injected script "
                "cannot steal it. The same script can still call decrypt or sign with it while it runs in the "
                "page, which is why preventing script injection still matters.",
            ),
            _question(
                KM + "-e3", KM + "-3",
                "Which SP 800-57 state describes a key that has been generated but is not yet authorized for "
                "use?",
                [
                    "Suspended",
                    "Deactivated",
                    "Pre-activation",
                    "Destroyed",
                ],
                "c",
                "Pre-activation covers the time between generation and authorization, for example while a new "
                "key version is distributed before it becomes active. Suspended pauses an active key, "
                "deactivated keys only process data, and destroyed keys no longer exist.",
            ),
            _question(
                KM + "-e4", KM + "-4",
                "Why does a repeated AES-GCM nonce under one key break integrity, not only confidentiality?",
                [
                    "The tag of the second message becomes all zeros",
                    "Two tags under the same nonce let the attacker solve for the GHASH key H and then forge tags "
                    "for other messages",
                    "The receiver can no longer parse the associated data",
                    "GCM silently falls back to ECB mode",
                ],
                "b",
                "A GCM tag is a polynomial in H plus a mask derived from the nonce. Two messages with the same "
                "nonce share the mask, so combining their tags gives an equation in H alone. Once H is known, "
                "the attacker can compute valid tags for messages of its choice.",
            ),
            _question(
                KM + "-e5", KM + "-4",
                "A fleet of devices shares one AES-GCM key and builds each nonce from a 32-bit device id "
                "followed by a 64-bit message counter. What must hold for this deterministic construction to be "
                "safe?",
                [
                    "The counter must be random",
                    "Devices may share an id as long as their counters start at different values",
                    "The counter may restart at zero after a firmware update",
                    "Every device has a unique id, and its counter never repeats, even across restarts",
                ],
                "d",
                "SP 800-38D §8.2.1 requires a fixed field that is unique to each device under the key and an "
                "invocation field that never repeats within the device. A counter that restarts, or two devices "
                "with the same id, repeat nonces.",
            ),
        ],
    },
    "sources": [
        {"title": "NIST SP 800-57 Part 1 Rev. 5: Recommendation for Key Management, Part 1: General",
         "url": "https://csrc.nist.gov/pubs/sp/800/57/pt1/r5/final"},
        {"title": "NIST SP 800-38D: Galois/Counter Mode (GCM) and GMAC",
         "url": "https://csrc.nist.gov/pubs/sp/800/38/d/final"},
        {"title": "NIST SP 800-38F: Methods for Key Wrapping",
         "url": "https://csrc.nist.gov/pubs/sp/800/38/f/final"},
        {"title": "NIST SP 800-90A Rev. 1: Random Number Generation Using Deterministic Random Bit Generators",
         "url": "https://csrc.nist.gov/pubs/sp/800/90/a/r1/final"},
        {"title": "RFC 8452: AES-GCM-SIV: Nonce Misuse-Resistant Authenticated Encryption",
         "url": "https://www.rfc-editor.org/rfc/rfc8452"},
    ],
}

# ---------------------------------------------------------------------------------------------------
# Course 15 — Cryptographic Protocol Fundamentals
# ---------------------------------------------------------------------------------------------------

PR = "crypto-protocols"

PROTOCOLS = {
    "id": PR,
    "version": 1,
    "order": 15,
    "level": "intermediate",
    "category": "protocols",
    "title": "Cryptographic Protocol Fundamentals",
    "summary": "State protocol goals and attacker powers, run finite-field Diffie–Hellman and X25519, watch a "
               "man-in-the-middle swap key shares, and stop it with signatures over the transcript as in "
               "authenticated key exchange.",
    "difficulty": "Intermediate",
    "minutes": 90,
    "prerequisites": ["crypto-public-key"],
    "objectives": [
        "State the security goals, transcript and adversary model of a key-exchange protocol",
        "Compute Diffie–Hellman public values and shared secrets in a toy group",
        "Explain how X25519 (RFC 7748) performs elliptic-curve Diffie–Hellman",
        "Show how an active attacker breaks unauthenticated key exchange",
        "Design an authenticated key exchange with signatures over the transcript",
    ],
    "lessons": [
        {
            "id": PR + "-1",
            "title": "Goals, transcripts and attackers",
            "paragraphs": [
                "A protocol is a fixed sequence of messages plus the rules each party follows when it sends and "
                "receives them. Its security depends on every message and every rule, not only on the "
                "primitives inside. Before designing one, write down its goals. Typical goals of a key exchange "
                "are key secrecy (the session key looks random to everyone else), entity authentication (each "
                "side knows who is at the other end), key confirmation (each side knows the other holds the same "
                "key), forward secrecy (stealing long-term keys later does not expose past sessions), replay "
                "protection, and agreement on the negotiated parameters, which stops downgrade attacks.",
                "Next, write down the attacker. The standard network model, named after Dolev and Yao, gives the "
                "attacker the whole network: it reads every message, and it can drop, delay, replay, reorder, "
                "modify or inject messages. It can also run many sessions at once, including sessions with "
                "honest parties under its own name. A passive attacker only listens; an active attacker, the man "
                "in the middle, also changes traffic. The model usually treats the primitives as ideal, so that "
                "the analysis targets the protocol logic. Stronger models also let the attacker steal long-term "
                "keys or session state, which is how forward secrecy and post-compromise security are defined.",
                "The transcript is the ordered list of every message a party sent and received in one session. "
                "Binding the transcript means mixing its hash into the key derivation and into a signature or "
                "MAC, so that both sides confirm they saw exactly the same conversation. Any modified message, "
                "removed offer or substituted key share then makes the confirmation fail. TLS 1.3, now specified "
                "in RFC 9846 (July 2026, which obsoletes RFC 8446), works this way: CertificateVerify signs the "
                "transcript hash, and each Finished message is an HMAC over it. Protocols are also analysed with "
                "formal tools such as ProVerif and Tamarin (course 31).",
            ],
            "example": "A naive exchange (teaching protocol):\n"
                       "1. A -> B : \"hello\", g^a mod p\n"
                       "2. B -> A : g^b mod p\n"
                       "3. A -> B : AES-GCM_k(\"pay 100 to Carol\"), k = KDF(g^ab mod p)\n\n"
                       "Dolev–Yao attacker: reads 1-3, replays 3 tomorrow, replaces g^a, drops 2,\n"
                       "                    opens a parallel session with B under its own name.\n\n"
                       "Goal                    passive attacker   active attacker\n"
                       "key secrecy             holds              fails (it runs DH with each side)\n"
                       "entity authentication   fails              fails\n"
                       "replay protection       fails              fails\n"
                       "forward secrecy         holds if a and b are erased after the session",
            "pitfall": "Assuming that strong primitives make a strong protocol. A perfect cipher keyed by an "
                       "unauthenticated exchange still delivers the data to whoever ran the exchange.",
            "question": _question(
                PR + "-1-q", PR + "-1",
                "Which attacker capability is part of the Dolev–Yao network model?",
                [
                    "Breaking AES by brute force",
                    "Reading the memory of an honest party at will",
                    "Factoring 2048-bit RSA moduli",
                    "Intercepting, modifying, replaying and injecting any network message",
                ],
                "d",
                "The Dolev–Yao attacker controls the network but cannot break the primitives: it reads, blocks, "
                "replays, reorders and forges messages, and it runs sessions of its own. Reading a party's memory "
                "is a separate compromise capability that stronger models add explicitly.",
            ),
        },
        {
            "id": PR + "-2",
            "title": "Diffie–Hellman key exchange",
            "paragraphs": [
                "Diffie–Hellman (1976) lets two parties agree on a secret over a public channel. The public "
                "parameters are a prime p and a generator g. Alice picks a secret a and sends A = gᵃ mod p; Bob "
                "picks b and sends B = gᵇ mod p. Alice computes Bᵃ mod p and Bob computes Aᵇ mod p, and both "
                "equal g^(ab) mod p. An eavesdropper sees p, g, A and B. Recovering a from A is the discrete "
                "logarithm problem, and computing g^(ab) from A and B is the computational Diffie–Hellman "
                "problem; both are believed hard in well-chosen large groups. The shared value then goes through "
                "a KDF such as HKDF (course 13) and is never used directly as a key.",
                "The toy group p = 23, g = 5 shows the arithmetic. With a = 6 and b = 15, A = 5⁶ mod 23 = 8 and "
                "B = 5¹⁵ mod 23 = 19, and both sides compute 2. Square-and-multiply needs only about log₂ e "
                "multiplications per exponentiation, which is why exponents of hundreds of bits are cheap for "
                "Alice and Bob. The eavesdropper's job in this toy is trivial, because there are only 22 possible "
                "exponents. Real finite-field groups use primes of at least 2048 bits, such as the RFC 7919 "
                "groups ffdhe2048 to ffdhe8192, and 3072 bits for 128-bit security. Elliptic curves (lesson 3) "
                "reach the same strength with far smaller keys.",
                "The structure of the group matters, not only its size. The three toy generators of the lab "
                "(5 mod 23, 7 mod 2039 and 2 mod 1000003) are all primitive roots: each generates the full group "
                "of order p − 1. Because p − 1 is even, a public value leaks the parity of its secret: "
                "A^((p − 1)/2) mod p is 1 exactly when a is even. For p = 1000003, p − 1 = 2 × 3 × 166667, so "
                "the secret modulo 3 leaks too, and Pohlig–Hellman reduces the rest to a subgroup of prime order "
                "166667. Real groups work in a large prime-order subgroup, like the RFC 7919 safe primes with "
                "q = (p − 1)/2, and SP 800-56A Rev. 3 requires checking every received share: 1 < B < p − 1 and "
                "B^q mod p = 1.",
            ],
            "example": "p = 23, g = 5 (teaching values, never real keys)\n"
                       "Alice: a = 6    A = 5^6 mod 23 = 15625 mod 23 = 8\n"
                       "Bob:   b = 15   B = 5^15 mod 23 = 19\n"
                       "Alice: K = B^a = 19^6 mod 23 = 2\n"
                       "Bob:   K = A^b = 8^15 mod 23 = 2\n\n"
                       "Parity leak (g = 5 is a primitive root, (p − 1)/2 = 11):\n"
                       "A^11 mod 23 = 1  -> a is even\n"
                       "B^11 mod 23 = 22 -> b is odd\n\n"
                       "Group orders of the three lab groups:\n"
                       "p − 1 = 22 = 2 × 11\n"
                       "p − 1 = 2038 = 2 × 1019\n"
                       "p − 1 = 1000002 = 2 × 3 × 166667",
            "pitfall": "Using the raw shared value as an AES key, or accepting any received share. A share of 1 or "
                       "p − 1 forces the shared secret into {1, p − 1}, so validate shares and always pass the "
                       "result through a KDF.",
            "question": _question(
                PR + "-2-q", PR + "-2",
                "With p = 23 and g = 5, Alice's secret is a = 6 and Bob's public value is B = 19. Which shared "
                "secret does Alice compute?",
                ["8", "2", "19", "15"],
                "b",
                "Alice computes K = Bᵃ mod p = 19⁶ mod 23 = 2, and Bob gets the same value from "
                "Aᵇ = 8¹⁵ mod 23 = 2. The value 8 is Alice's public value A = 5⁶ mod 23, which travels in clear.",
            ),
            "checks": [
                {"fn": "math.modPow", "args": ["5", "6", "23"], "expect": "8"},
                {"fn": "math.modPow", "args": ["5", "15", "23"], "expect": "19"},
                {"fn": "math.modPow", "args": ["19", "6", "23"], "expect": "2"},
                {"fn": "math.modPow", "args": ["8", "15", "23"], "expect": "2"},
                {"fn": "math.modPow", "args": ["8", "11", "23"], "expect": "1"},
                {"fn": "math.modPow", "args": ["19", "11", "23"], "expect": "22"},
                {"fn": "math.factorize", "args": ["22"], "expect": "2 × 11"},
                {"fn": "math.factorize", "args": ["2038"], "expect": "2 × 1019"},
                {"fn": "math.factorize", "args": ["1000002"], "expect": "2 × 3 × 166667"},
            ],
        },
        {
            "id": PR + "-3",
            "title": "Elliptic-curve Diffie–Hellman with X25519",
            "paragraphs": [
                "Elliptic-curve Diffie–Hellman (ECDH) runs the same exchange in the group of points on an "
                "elliptic curve. A private key is a number k, the public key is the point k·G for a fixed base "
                "point G, and the shared secret is a·(b·G) = b·(a·G). The best known attacks on well-chosen "
                "curves are generic and need about √n group operations for a group of order n. Finite-field "
                "groups, in contrast, also face index-calculus attacks, which are much faster. So a 256-bit "
                "curve gives about 128-bit security, comparable to a 3072-bit finite-field group, with 32-byte "
                "keys and faster computation.",
                "X25519 (RFC 7748) is ECDH on Curve25519, a Montgomery curve over the prime 2^255 − 19. It uses "
                "only the u-coordinate of points and a Montgomery ladder that runs in constant time. A private "
                "key is 32 random bytes; before multiplying, the function clears the three lowest bits (making "
                "the scalar a multiple of the cofactor 8), clears the top bit and sets bit 254. Public keys are 32 "
                "bytes, and any 32-byte string is accepted as one, because the curve's design makes point "
                "validation unnecessary. A peer can still send a point of small order, which makes the shared "
                "secret all zeros, so RFC 7748 allows checking for that value and aborting. The secret then goes "
                "through HKDF together with both public keys.",
                "X25519 is the usual key exchange in TLS 1.3 (RFC 9846), SSH and modern messaging protocols; "
                "NIST SP 800-186 includes Curve25519, and Web Crypto implements X25519 in current browsers and "
                "Node.js. Like finite-field Diffie–Hellman, it falls to Shor's algorithm on a large quantum "
                "computer, and recorded traffic could be decrypted later. NIST IR 8547 (final, October 2026) "
                "deprecates quantum-vulnerable public-key algorithms after 2030 and disallows them after 2035. "
                "Deployments therefore combine X25519 with ML-KEM-768 (FIPS 203) in a hybrid key exchange that "
                "feeds both shared secrets into the KDF, so the session stays secret as long as either component "
                "holds.",
            ],
            "example": "RFC 7748 §6.1 test vector (X25519)\n"
                       "Alice's private key a = 77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a\n"
                       "Alice's public key X25519(a, 9) =\n"
                       "                        8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a\n"
                       "Bob's private key b   = 5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb\n"
                       "Bob's public key X25519(b, 9) =\n"
                       "                        de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f\n"
                       "Shared secret X25519(a, X25519(b, 9)) = X25519(b, X25519(a, 9)) =\n"
                       "                        4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742\n"
                       "(9 is the u-coordinate of the base point; all values are 32 bytes)",
            "pitfall": "Skipping the all-zero check and the KDF. A malicious peer that sends a small-order point "
                       "forces the shared secret to zero, so a session key taken directly from it is known to the "
                       "attacker.",
            "question": _question(
                PR + "-3-q", PR + "-3",
                "Why does X25519 reach about 128-bit security with 32-byte keys while finite-field "
                "Diffie–Hellman needs primes of about 3072 bits?",
                [
                    "Only generic attacks costing about √n operations are known for well-chosen curves, while "
                    "finite-field groups also face faster index-calculus attacks",
                    "X25519 keys are encrypted with AES before they are sent",
                    "Curve25519 is a secret curve known only to the two parties",
                    "X25519 uses a longer hash function than finite-field Diffie–Hellman",
                ],
                "a",
                "Discrete logarithms in finite fields can be attacked with index-calculus methods such as the "
                "number field sieve, which are far faster than generic methods, so the prime must be large. On "
                "well-chosen curves only generic attacks like Pollard's rho are known, costing about 2^126 "
                "operations for Curve25519's group.",
            ),
        },
        {
            "id": PR + "-4",
            "title": "Man-in-the-middle attacks and authenticated key exchange",
            "paragraphs": [
                "Plain Diffie–Hellman authenticates nobody. Mallory, sitting on the network, replaces Alice's A "
                "with her own M = gᵐ before it reaches Bob, and Bob's B with M before it reaches Alice. Alice "
                "computes Mᵃ, Bob computes Mᵇ, and Mallory computes both values from A and B with her secret m. "
                "She now shares one key with each side: she decrypts every message, reads or changes it, and "
                "re-encrypts it for the other side. Neither party sees anything unusual, because each completed "
                "a correct Diffie–Hellman exchange, just not with the intended peer. Diffie–Hellman defeats a "
                "passive eavesdropper, not an active attacker.",
                "Authenticated key exchange (AKE) binds each key share to a long-term identity that the peer "
                "already trusts. In the signed Diffie–Hellman pattern, often called SIGMA (sign and MAC), each "
                "side signs the transcript, meaning both ephemeral shares and both identities, with its "
                "long-term signing key, such as an Ed25519 key. The peer verifies the signature with a public key "
                "it obtained beforehand through a certificate, a pinned key or a compared safety number. Both "
                "sides then exchange MACs keyed from the new session secret to confirm the key. Mallory cannot "
                "sign her substituted share as Alice, so the exchange aborts. TLS 1.3 (RFC 9846) follows this "
                "pattern with CertificateVerify and Finished.",
                "Small details decide whether an AKE is secure. Sign the whole transcript, not only your own "
                "share; otherwise an attacker can splice a valid signature into another session and cause an "
                "unknown key-share attack, in which a party shares a key with someone other than the party it "
                "believes. Name both identities inside the signed data. Use fresh ephemeral keys and erase them "
                "after the session, for forward secrecy. Derive session keys with HKDF from the shared secret and "
                "the transcript hash, one key per direction, and confirm them before sending application data. "
                "Finally, trust has to start somewhere: getting genuine public keys to each party is the hardest "
                "part of every protocol.",
            ],
            "example": "p = 23, g = 5, a = 6, b = 15; Mallory's secret m = 3 (teaching values)\n"
                       "Mallory sends M = 5^3 mod 23 = 10 to both sides.\n"
                       "Alice: K_A = M^a = 10^6 mod 23 = 6     Mallory: A^m = 8^3 mod 23 = 6\n"
                       "Bob:   K_B = M^b = 10^15 mod 23 = 5    Mallory: B^m = 19^3 mod 23 = 5\n"
                       "-> Alice and Bob hold different keys (6 and 5), and Mallory holds both.\n\n"
                       "With signatures over the transcript:\n"
                       "Alice signs (Alice, Bob, her share 8, received share 10).\n"
                       "Bob's view is (Alice, Bob, received share 10, his share 19).\n"
                       "-> Bob's verification fails and he aborts; Mallory cannot sign as Alice.",
            "pitfall": "Signing only your own key share. An attacker can then reuse the signed share in a different "
                       "session (an unknown key-share attack), so every signature must cover both shares and both "
                       "identities.",
            "question": _question(
                PR + "-4-q", PR + "-4",
                "In the toy man-in-the-middle with p = 23, Alice ends with key 6 and Bob with key 5. Why does "
                "Mallory know both keys?",
                [
                    "She solved the discrete logarithms of A and B",
                    "She guessed the keys because the group is small",
                    "Each victim completed a Diffie–Hellman exchange with her share M = gᵐ, so she computes Aᵐ "
                    "and Bᵐ with her own secret m",
                    "Diffie–Hellman sends the shared secret in clear",
                ],
                "c",
                "Mallory needs no discrete logarithm. She replaced both public values with M = 5³ mod 23 = 10, "
                "so Alice computed 10⁶ mod 23 = 6 and Bob 10¹⁵ mod 23 = 5, while Mallory computed 8³ mod 23 = 6 "
                "and 19³ mod 23 = 5 herself. Only authenticating the shares stops this.",
            ),
            "checks": [
                {"fn": "math.modPow", "args": ["5", "3", "23"], "expect": "10"},
                {"fn": "math.modPow", "args": ["10", "6", "23"], "expect": "6"},
                {"fn": "math.modPow", "args": ["8", "3", "23"], "expect": "6"},
                {"fn": "math.modPow", "args": ["10", "15", "23"], "expect": "5"},
                {"fn": "math.modPow", "args": ["19", "3", "23"], "expect": "5"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Diffie–Hellman",
            "equation": "A = gᵃ mod p, B = gᵇ mod p, K = Bᵃ mod p = Aᵇ mod p = g^(ab) mod p",
            "symbols": "p: prime modulus; g: generator; a, b: secret exponents; A, B: public values; K: shared "
                       "secret",
            "assumptions": "The discrete logarithm and Diffie–Hellman problems are hard in the subgroup "
                           "generated by g, and the shares are authenticated",
            "example": "p = 23, g = 5, a = 6, b = 15: A = 8, B = 19, K = 19⁶ mod 23 = 8¹⁵ mod 23 = 2",
        },
        {
            "title": "Generic discrete-logarithm cost",
            "equation": "work ≈ √q group operations",
            "symbols": "q: prime order of the subgroup that the secret lives in",
            "assumptions": "Only generic algorithms apply (baby-step giant-step, Pollard's rho): true for "
                           "well-chosen elliptic curves, not for finite fields, where index calculus is faster",
            "example": "q = 166667 (p = 1000003 after Pohlig–Hellman): √q ≈ 408 steps; Curve25519's group "
                       "(q ≈ 2^252): √q ≈ 2^126",
        },
        {
            "title": "Parity leak of a primitive root",
            "equation": "A^((p − 1)/2) mod p = 1 if a is even, and p − 1 if a is odd",
            "symbols": "A = gᵃ mod p, where g generates the whole group of order p − 1",
            "assumptions": "g is a primitive root, which is why real protocols use a prime-order subgroup "
                           "instead",
            "example": "p = 23: 8¹¹ mod 23 = 1 (a = 6 is even); 19¹¹ mod 23 = 22 (b = 15 is odd)",
        },
    ],
    "lab": {
        "tool": "key-exchange",
        "preset": {"group": "p23", "a": "6", "b": "15", "attacker": "passive", "authenticate": False},
        "title": "Diffie–Hellman under passive and active attack",
        "brief": "Exchange keys in three toy groups, watch a passive observer brute-force the discrete logarithm "
                 "and an active attacker substitute the key shares, then sign the shares to detect the attack and "
                 "compare with a real X25519 exchange.",
    },
    "steps": [
        "Keep **Group** p23, **Alice's secret a** 6 and **Bob's secret b** 15 and press **Run**. Check that "
        "A = 8 and B = 19, and that both sides compute the shared secret 2.",
        "With **Attacker** passive, read how the observer recovers a secret exponent by brute force and then "
        "computes the same shared secret. Press **Compare** to pin this run, switch **Group** to p1000003 and "
        "press **Run**: the worst-case search metrics grow with the group (21 brute-force steps in p23, "
        "1,000,001 in p1000003, about a thousand for baby-step giant-step), yet all stay far below the "
        "2²⁴-step bound.",
        "Set **Attacker** to active and press **Run**. Alice and Bob now hold two different keys, and the "
        "attacker holds both of them.",
        "Turn on **Authenticate the key shares** and press **Run**. The signature check fails on the substituted "
        "share, and the exchange is rejected.",
        "Press **Run real X25519**. Both 32-byte shared secrets match. Explain why no brute-force search is "
        "offered for this exchange.",
    ],
    "expected": "With the preset, Alice sends A = 8 and Bob sends B = 19, and both compute the shared secret 2. "
                "The passive observer recovers a secret exponent by brute force (a = 6 from A = 8, or b = 15 from "
                "B = 19) and computes the same shared secret 2, so the toy group protects nothing against an "
                "eavesdropper.",
    "challenge": {
        "task": "Design an authenticated key exchange between the phone app and the server of the fictional "
                "Brightwater Courier service. Draw the message flow with identities, ephemeral X25519 shares, "
                "Ed25519 signatures over the transcript, HKDF key derivation and key confirmation, and explain "
                "why unauthenticated key exchange alone is insufficient.",
        "acceptance": [
            "A message sequence diagram that lists every field each message carries",
            "A man-in-the-middle walkthrough against the unauthenticated version, showing the two different keys "
            "the attacker shares with each side",
            "Signatures that cover both ephemeral shares and both identities, and an explanation of how each side "
            "obtains the other's genuine public key (certificate, pinned key or compared safety number)",
            "Key derivation with HKDF-SHA-256 over the shared secret and the transcript hash, one key per "
            "direction, and a key-confirmation step before application data",
            "Fresh ephemeral keys for every session, erased after use, with the forward secrecy this gives",
            "A note that X25519 is quantum-vulnerable (NIST IR 8547) and where a hybrid X25519 + ML-KEM-768 "
            "share would fit into the same flow",
        ],
    },
    "practice": [
        _question(
            PR + "-p1", PR + "-1",
            "Why do authenticated protocols such as TLS 1.3 put the hash of the whole transcript into their "
            "signatures and key derivation?",
            [
                "To compress the handshake messages before encryption",
                "To make the handshake faster",
                "So that any modified, removed or substituted handshake message makes authentication fail, which "
                "also stops downgrade attacks",
                "So that the client can skip certificate validation",
            ],
            "c",
            "If both sides sign or MAC the same transcript hash, an attacker who changes any message, for "
            "example by removing a strong option to force a weak one, produces two different transcripts, and "
            "the check fails on at least one side.",
        ),
        _question(
            PR + "-p2", PR + "-2",
            "In the lab group p = 1000003 with g = 2, what does p − 1 = 2 × 3 × 166667 mean for an "
            "eavesdropper?",
            [
                "The public value leaks the secret exponent modulo 2 and modulo 3, and the remaining discrete "
                "logarithm lives in a subgroup of order 166667",
                "The group is safe because 1000003 is prime",
                "The eavesdropper must try 2^1000003 exponents",
                "The shared secret is always even",
            ],
            "a",
            "With a primitive root, A^((p − 1)/q) mod p reveals a mod q for each small prime factor q of p − 1. "
            "Pohlig–Hellman combines these residues and leaves only the discrete logarithm in the subgroup of "
            "order 166667, about √166667 ≈ 408 steps with baby-step giant-step.",
        ),
        _question(
            PR + "-p3", PR + "-3",
            "An X25519 implementation receives a peer public key that is a point of small order. What should it "
            "do?",
            [
                "Reject every public key whose first byte is zero",
                "Multiply the point by 8 and continue",
                "Nothing, because every 32-byte string is a safe X25519 public key",
                "Detect the resulting all-zero shared secret and abort the exchange",
            ],
            "d",
            "Small-order inputs make X25519 output all zeros, a value the attacker knows. RFC 7748 allows "
            "checking for the all-zero result in constant time and aborting; deriving the keys with HKDF over the "
            "transcript adds a further layer of protection.",
        ),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            _question(
                PR + "-e1", PR + "-1",
                "Which goal does forward secrecy describe?",
                [
                    "Messages arrive in the order in which they were sent",
                    "Stealing a party's long-term key later does not reveal the keys of past sessions",
                    "A session key can be reused safely for future sessions",
                    "The server proves its identity before the client sends any data",
                ],
                "b",
                "Forward secrecy comes from ephemeral key exchange: each session key depends on fresh secrets "
                "that are erased afterwards, so a later theft of long-term signing keys cannot recompute it.",
            ),
            _question(
                PR + "-e2", PR + "-2",
                "Why must a Diffie–Hellman shared secret go through a KDF before it is used?",
                [
                    "The secret is too short to be stored",
                    "The KDF adds the authentication that Diffie–Hellman lacks",
                    "The KDF hides the secret from the peer",
                    "The secret is a structured group element, not a uniform bit string, and the protocol needs "
                    "several independent keys from it",
                ],
                "d",
                "g^(ab) mod p is an element of a group, so its bits are not uniformly random, and a protocol needs "
                "separate keys for each direction and purpose. HKDF extracts a uniform key and expands it with "
                "labels. It adds no authentication.",
            ),
            _question(
                PR + "-e3", PR + "-3",
                "Which statement about X25519 private keys is correct?",
                [
                    "They must be prime numbers",
                    "They are 64 bytes long",
                    "They are 32 random bytes that the function clamps: it clears the three lowest bits and the "
                    "top bit and sets bit 254",
                    "They are derived from the public key",
                ],
                "c",
                "RFC 7748 decodes a 32-byte scalar and clamps it. Clearing the three lowest bits makes it a "
                "multiple of the cofactor 8, and fixing the top bits gives every scalar the same length, which "
                "keeps the Montgomery ladder constant time.",
            ),
            _question(
                PR + "-e4", PR + "-4",
                "In a signed Diffie–Hellman exchange, what must each signature cover to prevent man-in-the-middle "
                "and unknown key-share attacks?",
                [
                    "Both ephemeral key shares and both party identities",
                    "Only the signer's own key share",
                    "Only the final session key",
                    "The current time, so that the signature expires",
                ],
                "a",
                "Covering both shares ties the signature to this exact exchange, and naming both identities stops "
                "it from being reused with another peer. Signing the session key would leak information about it, "
                "and a timestamp alone binds nothing.",
            ),
            _question(
                PR + "-e5", PR + "-4",
                "Why does authenticating key shares require trust that was established beforehand?",
                [
                    "Signatures cannot be verified without a shared secret key",
                    "A signature helps only if the verifier already holds the signer's genuine public key, from a "
                    "certificate, a pinned key or a compared fingerprint",
                    "Ephemeral keys must be registered with a server before use",
                    "Diffie–Hellman requires both sides to share a password",
                ],
                "b",
                "If Mallory can hand Bob her own public key labelled as Alice's, her signatures verify. "
                "Authentication moves the problem to distributing genuine public keys, which certificates, "
                "pinning or safety-number comparisons solve.",
            ),
        ],
    },
    "sources": [
        {"title": "RFC 7748: Elliptic Curves for Security", "url": "https://www.rfc-editor.org/rfc/rfc7748"},
        {"title": "NIST SP 800-56A Rev. 3: Pair-Wise Key-Establishment Schemes Using Discrete Logarithm "
                  "Cryptography",
         "url": "https://csrc.nist.gov/pubs/sp/800/56/a/r3/final"},
        {"title": "RFC 7919: Negotiated Finite Field Diffie-Hellman Ephemeral Parameters for TLS",
         "url": "https://www.rfc-editor.org/rfc/rfc7919"},
        {"title": "RFC 9846: The Transport Layer Security (TLS) Protocol Version 1.3",
         "url": "https://www.rfc-editor.org/rfc/rfc9846"},
        {"title": "NIST IR 8547: Transition to Post-Quantum Cryptography Standards",
         "url": "https://csrc.nist.gov/pubs/ir/8547/final"},
    ],
}

# ---------------------------------------------------------------------------------------------------
# Course 16 — Intermediate Cryptography Capstone
# ---------------------------------------------------------------------------------------------------

CAP = "crypto-intermediate-capstone"
_TRANSCRIPT = ("vq-msg-v1|alice|bob|8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a|"
               "de9edb7d7b7dc1b4d35b61c2ece435373f8343c85b78674dadfc7e146f882b4f")
_SHARED = "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"
_TH = "38249f19efcd37f436bb8823e6732053c3d7605742f500e95d20313b1cb254a1"

CAPSTONE = {
    "id": CAP,
    "version": 1,
    "order": 16,
    "level": "intermediate",
    "category": "capstone",
    "title": "Intermediate Cryptography Capstone",
    "summary": "Combine signed X25519 key establishment, HKDF, AES-256-GCM envelopes with counters and "
               "associated data, replay checks and key rotation into a documented messaging prototype, and see "
               "where it falls short of Signal or MLS.",
    "difficulty": "Intermediate",
    "minutes": 120,
    "prerequisites": ["crypto-encryption-modes", "crypto-digital-signatures", "crypto-mac-kdf",
                      "crypto-key-management", "crypto-protocols"],
    "objectives": [
        "Explain why messages need authenticated encryption and how AEAD binds a header as associated data",
        "Design message envelopes with counters that detect replay, reordering and tampering",
        "Establish session keys with signed ephemeral X25519, a transcript hash and HKDF",
        "Review a cryptographic prototype against a checklist and state what separates it from production "
        "protocols",
    ],
    "lessons": [
        {
            "id": CAP + "-1",
            "title": "Combining encryption and authentication",
            "paragraphs": [
                "Encryption alone does not protect a message against change. In CTR mode, flipping a ciphertext "
                "bit flips the same plaintext bit, so an attacker who guesses \"pay 100\" can turn it into "
                "\"pay 900\" without the key (course 10). In CBC mode, a server that reports whether the padding "
                "of a modified ciphertext was valid becomes a padding oracle, which decrypts whole messages one "
                "byte at a time. Every message format therefore needs integrity as well as confidentiality, and "
                "the receiver must check integrity before it acts on any decrypted byte or reveals any error "
                "detail.",
                "There are three classic ways to combine a cipher with a MAC. Encrypt-then-MAC computes the tag "
                "over the ciphertext; the receiver verifies the tag first and decrypts only valid messages. It is "
                "secure in general when the two keys are independent. MAC-then-encrypt, used by TLS 1.2 and "
                "earlier with CBC, decrypts before verifying and caused padding-oracle attacks such as Lucky "
                "Thirteen. Encrypt-and-MAC, used by SSH, tags the plaintext, and a deterministic MAC then reveals "
                "when two messages are equal. Today the composition comes built in: an AEAD scheme (authenticated "
                "encryption with associated data) does encrypt-then-MAC inside one primitive.",
                "An AEAD such as AES-GCM (SP 800-38D) or ChaCha20-Poly1305 (RFC 8439) takes a key, a nonce, the "
                "plaintext and associated data (AAD). It returns a ciphertext of the same length as the plaintext "
                "plus a 16-byte tag. The AAD is authenticated but not encrypted, which suits headers that routers "
                "and receivers must read: version, sender, recipient, counter. Decryption returns either the "
                "plaintext or a failure, never partial output. Signatures play a different role in messaging: "
                "parties sign the key-establishment handshake with long-term identity keys, and the session keys "
                "derived from it then authenticate each message with the AEAD tag, which is far cheaper than a "
                "signature per message.",
            ],
            "example": "AES-256-GCM known-answer test (NIST CAVP gcmEncryptExtIV256, Keylen 256, IVlen 96,\n"
                       "PTlen 128, AADlen 128, Count 0)\n"
                       "Key = 92e11dcdaa866f5ce790fd24501f92509aacf4cb8b1339d50c9c1240935dd08b\n"
                       "IV  = ac93a1a6145299bde902f21a\n"
                       "PT  = 2d71bcfa914e4ac045b2aa60955fad24\n"
                       "AAD = 1e0889016f67601c8ebea4943bc23ad6\n"
                       "CT  = 8995ae2e6df3dbf96fac7b7137bae67f   (same length as PT)\n"
                       "Tag = eca5aa77d51d4a0a14d9c51e1da474ab   (16 bytes)\n\n"
                       "Change one bit of CT, Tag, IV or AAD -> decryption fails, no plaintext is released.",
            "pitfall": "Decrypting first and verifying the tag afterwards, or returning different errors for bad "
                       "padding and bad tags. Either one turns the receiver into an oracle that helps the attacker.",
            "question": _question(
                CAP + "-1-q", CAP + "-1",
                "A message format puts the sender, recipient and counter in a clear-text header and encrypts the "
                "body with AES-GCM. Where should the header go?",
                [
                    "Inside the plaintext only, so that it is hidden from routers",
                    "Into a separate SHA-256 digest appended to the message",
                    "Into the associated data, so that it travels in clear but any change makes decryption fail",
                    "Nowhere: the nonce already authenticates the header",
                ],
                "c",
                "Associated data is authenticated by the GCM tag without being encrypted, so routers can read the "
                "header while any change to it, such as a new counter or another recipient, makes the tag check "
                "fail. A keyless digest can be recomputed by an attacker, and the nonce authenticates nothing.",
            ),
        },
        {
            "id": CAP + "-2",
            "title": "Secure message exchange: counters, replay and ordering",
            "paragraphs": [
                "A valid ciphertext stays valid forever, so an attacker can record a message and deliver it "
                "again, deliver messages out of order, or delete some of them. AEAD alone detects none of this. "
                "The fix is per-message state. The sender numbers its messages with a counter that starts at 0 "
                "for each key and direction, and it puts the counter in the authenticated header. The receiver "
                "remembers the highest counter it has accepted and rejects any message whose counter is not "
                "larger. A replayed message carries an old counter and is rejected, a reordered message arrives "
                "with a counter below the latest, and a gap in the numbers reveals a deleted message.",
                "The counter can also build the nonce, using the deterministic construction of SP 800-38D: a "
                "fixed field naming the direction or sender, followed by the 64-bit counter. Such nonces never "
                "repeat under one key, without any extra randomness, but the counter must never reset while the "
                "key is in use. Each direction needs its own key, or at least its own fixed field; otherwise "
                "Alice's message 0 and Bob's message 0 share a nonce, and an attacker can reflect Alice's own "
                "messages back to her. Bind everything the receiver relies on into the AAD: protocol version, "
                "sender, recipient, key epoch and counter.",
                "Strict ordering suits a single reliable connection. Networks that lose or reorder packets need "
                "a policy: accept counters within a sliding window and remember which ones were already used, as "
                "IPsec and DTLS do, or keep the keys of skipped messages for a while. The Double Ratchet "
                "specification limits how many skipped keys a receiver stores (MAX_SKIP), so that a malicious "
                "sender cannot make it compute and store unbounded state. Ciphertext lengths still reveal "
                "plaintext lengths, so pad messages to fixed buckets when length matters, and reject every bad "
                "message with the same generic error.",
            ],
            "example": "Envelope = header (AAD) ‖ ciphertext ‖ 16-byte tag; key k_ab for Alice -> Bob, epoch 0\n"
                       "(no key rotation in this example)\n"
                       "nonce = fixed field 00000000 (Alice -> Bob) ‖ 64-bit counter\n\n"
                       "counter  nonce                     plaintext           sealed bytes\n"
                       "0        000000000000000000000000  \"Hi Bob\" (6)         6 + 16 = 22\n"
                       "1        000000000000000000000001  \"Meet at 10\" (10)    10 + 16 = 26\n"
                       "2        000000000000000000000002  \"Bring the report\"   16 + 16 = 32\n\n"
                       "Bob's state: highest accepted counter = 2\n"
                       "Attacker resends envelope 1 -> counter 1 ≤ 2 -> rejected as a replay\n"
                       "Attacker edits the header counter 1 -> 3 -> tag check fails (the header is AAD)\n"
                       "Bob -> Alice uses k_ba and fixed field 00000001, so nonces never collide",
            "pitfall": "Using one key and the same nonce sequence for both directions. Alice's message 0 and Bob's "
                       "message 0 then share a nonce, and the attacker can also reflect a message to its own sender.",
            "question": _question(
                CAP + "-2-q", CAP + "-2",
                "Bob has accepted messages with counters 0, 1 and 2 under the current key. An attacker resends "
                "the valid envelope with counter 1, unchanged. What should Bob's receiver do, and why?",
                [
                    "Accept it, because its AES-GCM tag is valid",
                    "Reject it, because its counter is not larger than the highest counter already accepted",
                    "Accept it, but only if it arrives within one minute",
                    "Decrypt it and compare its plaintext with the earlier message",
                ],
                "b",
                "The envelope is authentic, so the tag verifies; only the receiver's counter state reveals the "
                "replay. Accepting the message, or decrypting it before the state check, would let the attacker "
                "repeat an instruction such as a payment.",
            ),
        },
        {
            "id": CAP + "-3",
            "title": "Secure key establishment and rotation",
            "paragraphs": [
                "The prototype establishes keys with the authenticated key exchange of course 15. Each party has "
                "a long-term Ed25519 identity key whose public half the other has verified beforehand, for "
                "example by comparing a safety number. For a session, each side generates an ephemeral X25519 "
                "key pair and sends its public key. Both sides build the same transcript (protocol label, both "
                "identities and both ephemeral public keys) and sign it with their identity keys, and each "
                "verifies the other's signature before continuing. The X25519 shared secret is then checked for "
                "the all-zero value, and the ephemeral private keys are erased after use, which gives forward "
                "secrecy.",
                "HKDF turns the shared secret into session keys. The transcript hash becomes the salt, and "
                "distinct info labels give one key for Alice to Bob, one for Bob to Alice and one for key "
                "confirmation. Each side then sends a MAC under the confirmation key over its own role name and "
                "the transcript (\"alice\" or \"bob\" first, so that a confirmation cannot be reflected), so that "
                "both know the other derived the same keys before any application data flows. Because the "
                "transcript enters the derivation, a man in the middle who changes any handshake value ends up "
                "with different keys from both parties, besides failing the signature checks.",
                "Keys should also change during a long session. A symmetric ratchet derives a new chain key and a "
                "message key from the current chain key with HMAC and constant inputs: the Double Ratchet "
                "specification suggests the byte 0x01 for the message key and 0x02 for the next chain key. Each "
                "old chain key is erased, so a key stolen today does not decrypt earlier messages. A symmetric "
                "ratchet cannot heal after a compromise, however: whoever steals the current chain key can compute "
                "all later ones. Post-compromise security needs fresh Diffie–Hellman (or ML-KEM) secrets mixed in "
                "regularly, which is what the Double Ratchet and MLS do. NIST IR 8547's deadlines (deprecation after "
                "2030, disallowed after 2035) push new designs toward post-quantum key establishment, and a "
                "hybrid X25519 + ML-KEM-768 exchange is a common way to get there.",
            ],
            "example": "Shared secret K = X25519 result of RFC 7748 §6.1 =\n"
                       + _SHARED + "\n"
                       "transcript = UTF-8 text \"vq-msg-v1|alice|bob|<A>|<B>\", where <A> and <B> are the RFC 7748\n"
                       "  §6.1 public keys as 64 lowercase hex digits each (8520f009…9b4e6a and de9edb7d…6f882b4f)\n"
                       "salt = SHA-256(transcript) =\n"
                       + _TH + "\n"
                       "k_ab    = HKDF(K, salt, \"vq-msg-v1 alice->bob\", 32) =\n"
                       "d56a677f0f419a39834179c4d874dadacb1e64a80404d4e411858d6ae7a8ab7e\n"
                       "k_ba    = HKDF(K, salt, \"vq-msg-v1 bob->alice\", 32) =\n"
                       "f937b15f6903c518f565092e1cc0733850734ba91b8332d107d252cf7eb3e8bf\n"
                       "k_conf  = HKDF(K, salt, \"vq-msg-v1 confirm\", 32) =\n"
                       "52d595743277a4f02141cec30fe4dff0cefddcc90ec2f9eb5c98ff4e576a7154\n\n"
                       "Symmetric ratchet from ck₀ = k_ab: mk₀ = HMAC(ck₀, 01), ck₁ = HMAC(ck₀, 02), erase ck₀",
            "pitfall": "Deriving one session key for both directions and never changing it. A single leak then "
                       "exposes the whole conversation, and the two directions can collide on nonces.",
            "question": _question(
                CAP + "-3-q", CAP + "-3",
                "The prototype rotates keys with a symmetric HMAC ratchet only. An attacker steals the current "
                "chain key. What can the attacker decrypt?",
                [
                    "Every later message of the session, because each next chain key is computed from the current "
                    "one, but no earlier message whose keys were erased",
                    "Every earlier message, because HMAC can be inverted",
                    "Nothing, because chain keys are erased after each message",
                    "Only messages that were sent before the handshake",
                ],
                "a",
                "HMAC cannot be run backwards, so erased earlier keys stay out of reach: forward secrecy. But the "
                "ratchet is deterministic, so the stolen chain key yields all later keys until fresh "
                "Diffie–Hellman or ML-KEM secrets are mixed in, which is what post-compromise security requires.",
            ),
            "checks": [
                {"fn": "hash.sha256", "args": [_TRANSCRIPT], "expect": _TH},
                {"fn": "hash.hkdfSha256", "args": [_SHARED, _TH, "76712d6d73672d763120616c6963652d3e626f62", 32],
                 "expect": "d56a677f0f419a39834179c4d874dadacb1e64a80404d4e411858d6ae7a8ab7e"},
                {"fn": "hash.hkdfSha256", "args": [_SHARED, _TH, "76712d6d73672d763120626f622d3e616c696365", 32],
                 "expect": "f937b15f6903c518f565092e1cc0733850734ba91b8332d107d252cf7eb3e8bf"},
                {"fn": "hash.hkdfSha256", "args": [_SHARED, _TH, "76712d6d73672d763120636f6e6669726d", 32],
                 "expect": "52d595743277a4f02141cec30fe4dff0cefddcc90ec2f9eb5c98ff4e576a7154"},
            ],
        },
        {
            "id": CAP + "-4",
            "title": "Reviewing a cryptographic implementation",
            "paragraphs": [
                "Most failures in deployed cryptography are implementation and integration errors, not broken "
                "algorithms. Review a prototype in a fixed order. Randomness: every key and random nonce comes "
                "from a CSPRNG. Keys: one purpose per key, non-extractable where possible, never logged, erased "
                "when no longer needed. Nonces: unique per key, with a counter or a budget. Verification: tags "
                "and signatures are checked before use, in constant time, with one generic error. Parsing: "
                "lengths and fields are validated before cryptography runs, and everything the receiver relies "
                "on is authenticated. Agility: versions are bound into the transcript, so that no downgrade is "
                "possible.",
                "Then test the attacks, not only the happy path. Flip a bit in each field of an envelope, replay "
                "and reorder messages, substitute a key share, present the wrong identity key and truncate the "
                "conversation, and check that every case fails closed. Run known-answer tests from the standards "
                "(RFC 7748, RFC 8032, RFC 5869, the NIST CAVP vectors) so that a library is wired correctly, and "
                "add property tests such as decrypt(encrypt(m)) = m. Use established libraries such as Web Crypto, "
                "libsodium or pyca/cryptography rather than writing primitives, and keep dependencies updated. A "
                "passing test suite still says nothing about properties that nobody tested.",
                "Be honest about what a prototype is. The capstone prototype is educational code: it has no "
                "asynchronous setup for offline recipients, no multi-device support, no Diffie–Hellman ratchet "
                "for post-compromise security, no protection of metadata such as who talks to whom, and no "
                "independent audit. Production designs solve these problems with years of analysis. The Signal "
                "protocol combines the PQXDH key agreement, the successor to X3DH, with the Double Ratchet and, in its current "
                "specifications, ML-KEM Braid for post-quantum continuous key agreement. MLS (RFC 9420) provides group key agreement with "
                "forward secrecy and post-compromise security for large groups. Point to them; never claim that a "
                "prototype is equivalent.",
            ],
            "example": "Review of a fictional prototype (Kestrel Chat, educational build)\n\n"
                       "finding                                            severity  fix\n"
                       "nonce = random 12 bytes, no count per key          medium    counter nonce or 2^32 budget\n"
                       "header (sender, counter) not in the AAD            high      pass the header as AAD\n"
                       "tag compared with == on hex strings                high      let decrypt() verify the tag\n"
                       "one key for both directions                        high      HKDF labels per direction\n"
                       "receiver keeps no counter state                    high      reject counter ≤ last accepted\n"
                       "identity key accepted on first use, never checked  medium    safety-number comparison\n"
                       "session key printed in debug log                   high      remove; never log keys\n\n"
                       "Status line in the README: \"Educational prototype, not reviewed, not for real data.\"",
            "pitfall": "Calling a prototype \"as secure as Signal\" because it uses the same primitives. Security "
                       "comes from the whole protocol, its analysis and its implementation, not from the algorithm "
                       "names.",
            "question": _question(
                CAP + "-4-q", CAP + "-4",
                "Which statement may honestly appear in the README of the capstone prototype?",
                [
                    "\"Uses the same algorithms as Signal, so it offers the same security.\"",
                    "\"End-to-end encrypted and safe for confidential data, because AES-256 cannot be broken.\"",
                    "\"Provides post-compromise security because keys rotate every two messages.\"",
                    "\"Educational prototype built on vetted libraries; it lacks the analysis, audits and features "
                    "of production protocols such as Signal or MLS (RFC 9420).\"",
                ],
                "d",
                "The prototype uses standard primitives, but security depends on the protocol design, its "
                "analysis and its implementation. A symmetric rotation does not give post-compromise security, and "
                "no claim of equivalence with an analysed production protocol is justified.",
            ),
        },
    ],
    "formulas": [
        {
            "title": "Deterministic AES-GCM nonce",
            "equation": "nonce = fixed field (32 bits) ‖ counter (64 bits)",
            "symbols": "fixed field: identifies the direction or sender under this key; counter: message number "
                       "for this key and direction, starting at 0",
            "assumptions": "The counter never repeats or resets while the key is in use (SP 800-38D §8.2.1)",
            "example": "Alice -> Bob, message 2: 00000000 ‖ 0000000000000002 = 000000000000000000000002",
        },
        {
            "title": "Session keys from the handshake",
            "equation": "k = HKDF-SHA-256(IKM = X25519(a, B), salt = SHA-256(transcript), info = label, L = 32)",
            "symbols": "a: own ephemeral private key; B: peer's ephemeral public key; transcript: label, "
                       "identities and both public keys; label: one value per direction or purpose",
            "assumptions": "Both identity signatures over the transcript verified, and the shared secret is not "
                           "all zeros",
            "example": "RFC 7748 §6.1 shared secret with label \"vq-msg-v1 alice->bob\" gives k_ab = "
                       "d56a677f…e7a8ab7e",
        },
    ],
    "lab": {
        "tool": "secure-messaging",
        "preset": {"messages": "Hi Bob|Meet at 10|Bring the report", "tamper": "replay", "rotateEvery": 2},
        "title": "Attack a secure messaging prototype",
        "brief": "Run a signed X25519 handshake, send three AES-GCM envelopes with counters and rotating keys, and "
                 "watch the receiver reject replayed, reordered, modified and impersonated traffic.",
    },
    "steps": [
        "Press **Run** with the preset. Read the signed handshake: both identity signatures over the key shares "
        "verify before any message is sent.",
        "Inspect the three envelopes for the **Messages** `Hi Bob|Meet at 10|Bring the report`: counter, nonce, "
        "ciphertext and tag. Find where the keys rotate with **Rotate keys every** 2.",
        "With **Attack** replay, find the replayed envelope in the receiver's verdicts and the reason it is "
        "rejected although its tag is valid.",
        "Set **Attack** to ciphertext and press **Run**, press **Compare** to pin that run, then set **Attack** "
        "to reorder and press **Run**. Note which check rejects each attack: the AEAD tag or the counter state.",
        "Set **Attack** to impersonate and press **Run**. The handshake signature fails, and no session keys are "
        "derived. Use **Explain** to connect each verdict to lessons 2 and 3.",
    ],
    "expected": "With the preset, the handshake signatures verify and the receiver accepts the three messages "
                "in order. Each envelope shows its counter, nonce, ciphertext and 16-byte tag, and the keys rotate "
                "once, after the second message. The attacker's replayed copy of an already delivered envelope is "
                "rejected because its counter was already accepted, and no plaintext is released for it.",
    "challenge": {
        "task": "Develop a documented end-to-end secure messaging prototype for the fictional Kestrel Chat club "
                "app with established libraries (Web Crypto, libsodium or pyca/cryptography): identity keys, a "
                "signed ephemeral key exchange, HKDF, AEAD envelopes and key rotation. It must clearly separate "
                "educational code from production-ready security.",
        "acceptance": [
            "Ed25519 identity keys with an explicit verification step (safety number or fingerprint comparison) "
            "and a signed ephemeral X25519 handshake over the full transcript",
            "Session keys from HKDF-SHA-256 with the transcript hash as salt, one key per direction, a "
            "key-confirmation MAC and erasure of ephemeral private keys",
            "AES-256-GCM or ChaCha20-Poly1305 envelopes with counter-based nonces, the header bound as associated "
            "data, and keys and nonces from a CSPRNG or a KDF only",
            "Tests that show rejection of modified ciphertexts, headers and tags, replayed and reordered "
            "messages, and an impersonated handshake, plus RFC 7748 and RFC 5869 known-answer tests",
            "A key-rotation policy (symmetric ratchet or re-handshake) with its forward-secrecy and "
            "post-compromise limits stated",
            "A README that labels the code as an educational prototype, lists what it lacks compared with the "
            "Signal protocol and MLS (RFC 9420), and makes no claim of equivalence",
        ],
    },
    "practice": [
        _question(
            CAP + "-p1", CAP + "-1",
            "Why is encrypt-then-MAC preferred to MAC-then-encrypt when an AEAD mode is not available?",
            [
                "It produces shorter ciphertexts",
                "It needs only one key for both operations",
                "It hides the length of the message",
                "The receiver verifies the tag before decrypting, so modified ciphertexts never reach the "
                "decryption and padding code",
            ],
            "d",
            "With encrypt-then-MAC, forged or modified ciphertexts are rejected by the MAC check before any "
            "decryption happens, which removes padding oracles. It needs two independent keys and does not hide "
            "lengths.",
        ),
        _question(
            CAP + "-p2", CAP + "-2",
            "Two directions of a conversation use the same AES-GCM key, and both start their nonce counters at "
            "0. What goes wrong?",
            [
                "Alice's message n and Bob's message n share a nonce under one key, which breaks confidentiality "
                "and integrity",
                "Nothing, because the messages have different plaintexts",
                "The messages become too long to send",
                "Decryption becomes slower for the second direction",
            ],
            "a",
            "Different plaintexts make it worse, not better: a repeated nonce under one key reveals the XOR of "
            "the plaintexts and lets the attacker recover the GHASH key. Separate keys per direction, or distinct "
            "fixed fields, prevent the collision.",
        ),
        _question(
            CAP + "-p3", CAP + "-3",
            "Why does the prototype use the transcript hash as the HKDF salt?",
            [
                "To make HKDF slow enough to resist guessing",
                "So that the session keys depend on every handshake value, and a substituted key share gives the "
                "two parties different keys",
                "Because HKDF fails without a salt",
                "To encrypt the transcript for storage",
            ],
            "b",
            "Mixing the transcript into the derivation binds the keys to exactly this handshake. A man in the "
            "middle who changes any value causes key confirmation to fail, in addition to the signature checks. "
            "HKDF works without a salt, and it is fast by design.",
        ),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            _question(
                CAP + "-e1", CAP + "-1",
                "What does AES-GCM decryption return when the tag does not match?",
                [
                    "The plaintext with a warning flag",
                    "The first block of the plaintext",
                    "A failure and no plaintext at all",
                    "The plaintext XORed with the tag",
                ],
                "c",
                "AEAD decryption is all or nothing: if the tag over the ciphertext and associated data does not "
                "verify, the implementation releases no plaintext. Web Crypto rejects the promise with an "
                "OperationError.",
            ),
            _question(
                CAP + "-e2", CAP + "-2",
                "A receiver accepts any counter inside a window of 64 to tolerate reordering. What else must it "
                "store to stop replays?",
                [
                    "Nothing, because the window already prevents replays",
                    "Which counters inside the window have already been accepted",
                    "A copy of every plaintext received",
                    "The sender's long-term private key",
                ],
                "b",
                "A sliding window must remember which counters in it were used (a bitmap, as in IPsec and DTLS); "
                "otherwise a replayed message inside the window would be accepted again. Plaintexts and the "
                "sender's private key are not needed and must not be stored.",
            ),
            _question(
                CAP + "-e3", CAP + "-3",
                "Which step gives the prototype forward secrecy?",
                [
                    "Signing the transcript with long-term Ed25519 keys",
                    "Putting the counter in the associated data",
                    "Using AES-256 instead of AES-128",
                    "Erasing the ephemeral X25519 private keys and old chain keys after use",
                ],
                "d",
                "Forward secrecy means that a later theft of long-term keys cannot recover past session keys. "
                "That holds only because the ephemeral secrets and old chain keys no longer exist. Signatures "
                "give authentication, and the AAD gives integrity of the header.",
            ),
            _question(
                CAP + "-e4", CAP + "-3",
                "In the prototype's handshake, what does the key-confirmation MAC add to the identity signatures?",
                [
                    "It proves that the peer derived the same session keys before any application data is sent",
                    "It encrypts the identity keys",
                    "It replaces the X25519 exchange",
                    "It lets the server skip signature verification",
                ],
                "a",
                "Signatures show who took part; the confirmation MAC, keyed from the new session secret, shows "
                "that both sides computed the same keys from the same transcript. A mismatch stops the session "
                "before any message is encrypted.",
            ),
            _question(
                CAP + "-e5", CAP + "-4",
                "Which feature does the capstone prototype lack compared with the Signal protocol or MLS (RFC "
                "9420)?",
                [
                    "Authenticated encryption of each message",
                    "Signatures over the handshake transcript",
                    "Post-compromise security from ratcheting fresh Diffie–Hellman or KEM secrets into the keys",
                    "Separate keys for each direction",
                ],
                "c",
                "The prototype rotates keys with a symmetric ratchet, which gives forward secrecy but cannot heal "
                "after a compromise. Signal's ratchets and MLS mix in fresh Diffie–Hellman or KEM secrets, which "
                "locks a past intruder out again.",
            ),
        ],
    },
    "sources": [
        {"title": "RFC 9420: The Messaging Layer Security (MLS) Protocol", "url": "https://www.rfc-editor.org/rfc/rfc9420"},
        {"title": "Signal Protocol specifications (X3DH, PQXDH, Double Ratchet)", "url": "https://signal.org/docs/"},
        {"title": "NIST SP 800-38D: Galois/Counter Mode (GCM) and GMAC",
         "url": "https://csrc.nist.gov/pubs/sp/800/38/d/final"},
        {"title": "RFC 5869: HMAC-based Extract-and-Expand Key Derivation Function (HKDF)",
         "url": "https://www.rfc-editor.org/rfc/rfc5869"},
        {"title": "RFC 7748: Elliptic Curves for Security", "url": "https://www.rfc-editor.org/rfc/rfc7748"},
    ],
}

COURSES = [MAC_KDF, KEY_MANAGEMENT, PROTOCOLS, CAPSTONE]
