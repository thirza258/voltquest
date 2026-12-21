"""Cryptography Engineering Academy, beginner level, courses 1-4 (docs/CRYPTOGRAPHY.md §5).

Every number, ciphertext and digest below was computed with Python and Node using the rules of
docs/CRYPTOGRAPHY.md §6 and §7.2, not recalled. Lesson checks replay those values on the engine.
"""

INTRODUCTION = {
    "id": "crypto-introduction",
    "version": 1,
    "order": 1,
    "level": "beginner",
    "category": "foundations",
    "title": "Introduction to Cryptography",
    "summary": (
        "What cryptography protects and how: plaintext, keys and ciphertext, its history from the Caesar "
        "cipher to post-quantum standards, the four security goals, and when to use symmetric or "
        "asymmetric cryptography."
    ),
    "difficulty": "Fundamental",
    "minutes": 60,
    "prerequisites": [],
    "objectives": [
        "Explain the roles of plaintext, ciphertext, key and algorithm, and why only the key must stay secret",
        "Distinguish encoding, encryption and hashing by what each needs and what each can undo",
        "Describe the main steps in the history of cryptography from the Caesar cipher to post-quantum standards",
        "Match confidentiality, integrity, authentication and non-repudiation to the mechanisms that provide them",
        "Compare symmetric and asymmetric cryptography and explain why real protocols combine them",
    ],
    "lessons": [
        {
            "id": "crypto-introduction-1",
            "title": "What is cryptography?",
            "paragraphs": [
                "Cryptography is the study and practice of protecting information when an adversary may read, "
                "change or forge it. The message to protect is the plaintext. An encryption algorithm, also "
                "called a cipher, combines the plaintext with a key and produces ciphertext, which should tell "
                "nothing useful to anyone without the key. Decryption reverses the process with the right key. "
                "Cryptanalysis is the study of breaking such systems, and cryptology covers both sides. Today "
                "cryptography runs, mostly unseen, in web connections (TLS 1.3, RFC 9846), messaging apps, disk "
                "encryption, software updates and payment cards. Its job is wider than secrecy: it also detects "
                "tampering and shows who sent a message.",
                "Kerckhoffs's principle (1883) says that a cipher must stay secure even when the adversary knows "
                "everything about it except the key. Modern standards follow it: AES (FIPS 197) and SHA-256 "
                "(FIPS 180-4) are public, have been studied for decades, and the only secret is the key. "
                "Security then depends on the size of the key space and on the absence of shortcuts. A Caesar "
                "cipher has 26 keys, so an attacker simply tries them all. AES-128 has 2^128 ≈ 3.4 × 10^38 keys, "
                "far beyond any exhaustive search. A large key space is necessary but not sufficient: a simple "
                "substitution alphabet has 26! ≈ 4.0 × 10^26 keys and still falls quickly to frequency analysis.",
                "Three ideas are often confused. Encoding (hex, Base64, UTF-8) changes how data is written so "
                "that systems can store or transmit it. It uses no key, and anyone can undo it. Encryption hides "
                "the content, and undoing it requires the key. Hashing maps any input to a fixed-size digest, "
                "32 bytes for SHA-256. It uses no key and cannot be undone, but anyone can recompute it. So "
                "Base64 is never protection, and a hash is not encryption: there is nothing to decrypt. A hash "
                "of a guessable value, such as a four-digit PIN, is found by hashing every candidate and "
                "comparing.",
            ],
            "example": (
                "plaintext     MEET ME AT NOON\n"
                "key           Caesar shift 3 (A→D, B→E, …, Z→C)\n"
                "ciphertext    PHHW PH DW QRRQ\n"
                "decrypt, 3    MEET ME AT NOON\n"
                "decrypt, 4    LDDS LD ZS MNNM        wrong key: unreadable\n"
                "Base64        TUVFVCBNRSBBVCBOT09O   encoding: anyone can decode it"
            ),
            "pitfall": (
                "Treating Base64 or hex as protection. Encoding has no key, so anyone can reverse it in a "
                "second: an 'encoded' password or token in a URL, a log or a configuration file is as exposed "
                "as plain text."
            ),
            "question": {
                "id": "crypto-introduction-1-q",
                "prompt": "An API returns a session token as Base64 text and the team calls it 'encrypted'. Which statement is correct?",
                "options": [
                    {"id": "a", "text": "It is encrypted, because Base64 output is unreadable to people"},
                    {"id": "b", "text": "It is hashed, so the original token can never be recovered"},
                    {"id": "c", "text": "It is protected as long as the Base64 alphabet stays secret"},
                    {"id": "d", "text": "It is only encoded: anyone can decode Base64 without a key, so it gives no confidentiality"},
                ],
                "answerId": "d",
                "explanation": (
                    "Base64 is a public, keyless way to write bytes as text. Decoding needs no secret, so it "
                    "hides nothing. Confidentiality needs encryption with a secret key."
                ),
                "lessonId": "crypto-introduction-1",
            },
            "checks": [
                {"fn": "classical.caesar", "args": ["MEET ME AT NOON", 3], "expect": "PHHW PH DW QRRQ"},
                {"fn": "classical.caesar", "args": ["PHHW PH DW QRRQ", 3, "decrypt"], "expect": "MEET ME AT NOON"},
                {"fn": "classical.caesar", "args": ["PHHW PH DW QRRQ", 4, "decrypt"], "expect": "LDDS LD ZS MNNM"},
                {"fn": "encode.base64", "args": ["MEET ME AT NOON"], "expect": "TUVFVCBNRSBBVCBOT09O"},
            ],
        },
        {
            "id": "crypto-introduction-2",
            "title": "History of cryptography and its evolution",
            "paragraphs": [
                "Written ciphers are ancient. The Roman historian Suetonius records that Julius Caesar replaced "
                "each letter with the one three places later in the alphabet. Simple substitutions like this "
                "lost their protection once al-Kindi, a 9th-century scholar in Baghdad, described frequency "
                "analysis: some letters are much more common than others, and a substitution keeps that "
                "pattern. Polyalphabetic ciphers answered by changing the substitution from letter to letter. "
                "Giovan Battista Bellaso described a keyword version in 1553. It was later credited to Blaise de "
                "Vigenère and still carries his name. It kept a reputation for strength for about three "
                "centuries, until Friedrich Kasiski published a general attack in 1863 that finds the key length "
                "from repeated fragments of ciphertext.",
                "The telegraph and radio made interception easy and pushed designers toward systems that survive "
                "capture. In 1883 Auguste Kerckhoffs wrote that a military cipher must stay secure even if it "
                "falls into enemy hands. In 1917 Gilbert Vernam built a teleprinter cipher that combined each "
                "message bit with a key bit. With a truly random key that is used only once, this becomes the "
                "one-time pad, which Claude Shannon proved in 1949 to have perfect secrecy. Rotor machines such "
                "as Enigma automated polyalphabetic substitution. Polish and later British cryptanalysts read "
                "Enigma traffic before and during the Second World War, helped by operating mistakes and "
                "guessed plaintext as much as by mathematics.",
                "Computers turned cryptography into an open science. DES became a US federal standard in 1977 "
                "with a 56-bit key; in 1998 a purpose-built machine found a DES key by exhaustive search in under "
                "three days. Whitfield Diffie and Martin Hellman published public-key key agreement in 1976, and "
                "Rivest, Shamir and Adleman described RSA in 1977, so strangers could agree on keys and sign "
                "messages without meeting first. AES, chosen in an open international competition, became FIPS "
                "197 in 2001. The newest step answers the threat of quantum computers: NIST published ML-KEM, "
                "ML-DSA and SLH-DSA (FIPS 203, 204 and 205) in August 2024, and NIST IR 8547 (October 2026) "
                "deprecates quantum-vulnerable public-key algorithms after 2030 and disallows them after 2035.",
            ],
            "example": (
                "Key space in bits = log2(number of keys)\n"
                "1st c. BC  Caesar shift (Suetonius)   26 keys                   4.70 bits\n"
                "1553       Bellaso, 5-letter keyword  26^5 = 11,881,376 keys    5 × log2(26) = 23.50 bits\n"
                "1863       Kasiski: key length from repeats, then letter statistics per position\n"
                "1977       DES                        2^56 ≈ 7.2 × 10^16 keys   56 bits\n"
                "1998       a DES key found by exhaustive search in under three days\n"
                "2001       AES-128                    2^128 ≈ 3.4 × 10^38 keys  128 bits\n"
                "2024       FIPS 203, 204, 205: the first post-quantum standards"
            ),
            "pitfall": (
                "Judging a cipher by its key space alone. A substitution alphabet has 26! ≈ 2^88 keys, yet "
                "frequency analysis breaks it without trying keys; a cipher is only as strong as the best known "
                "attack on it."
            ),
            "question": {
                "id": "crypto-introduction-2-q",
                "prompt": "Why did the Vigenère cipher eventually fall, even though it defeats simple letter counting?",
                "options": [
                    {"id": "a", "text": "Its keyword repeats, so letters one key length apart share one Caesar shift and each group falls to frequency analysis"},
                    {"id": "b", "text": "Computers made it possible to try all 26 shifts of the whole message quickly"},
                    {"id": "c", "text": "Its algorithm had been kept secret and was eventually leaked"},
                    {"id": "d", "text": "Its keys were longer than the messages, which made them impossible to share"},
                ],
                "answerId": "a",
                "explanation": (
                    "Kasiski's method finds the key length from repeated ciphertext fragments. The letters at the "
                    "same position modulo that length were all shifted by the same key letter, so each group is a "
                    "Caesar cipher that letter frequencies break."
                ),
                "lessonId": "crypto-introduction-2",
            },
            "checks": [
                {"fn": "entropy.uniform", "args": [26, 1], "expect": "4.70"},
                {"fn": "entropy.uniform", "args": [26, 5], "expect": "23.50"},
            ],
        },
        {
            "id": "crypto-introduction-3",
            "title": "Confidentiality, integrity, authentication and non-repudiation",
            "paragraphs": [
                "Cryptography serves four main goals. Confidentiality means that only authorized parties can "
                "read the content. Integrity means that any unauthorized change, insertion, deletion or "
                "reordering of data is detected. Authentication means that you can verify who you are talking "
                "to (entity authentication) or who produced a message (data origin authentication). "
                "Non-repudiation means that the author of a message cannot later deny it, because a third party "
                "can check the evidence. Availability, meaning that a service works when it is needed, is also "
                "a security goal, but cryptography can do little for it: an attacker who cuts a cable or floods "
                "a server wins whatever cipher is used.",
                "No single mechanism gives all four goals. Encryption alone gives confidentiality only. With a "
                "stream cipher or AES-CTR, flipping a ciphertext bit flips the same plaintext bit, so an attacker "
                "who knows the message format can turn PAY 100 into PAY 900 without reading it. Such encryption "
                "is called malleable. An unkeyed hash such as SHA-256 detects accidental corruption, but an "
                "attacker who changes a message simply computes the new hash. A message authentication code "
                "(HMAC) or an authenticated cipher (AES-GCM, ChaCha20-Poly1305) adds integrity and "
                "authentication between parties who share a key. Because both parties hold the same key, either "
                "one could have made a tag, so a MAC cannot show a third party which of them did.",
                "Non-repudiation needs digital signatures. Only the holder of a private key can sign, and anyone "
                "with the matching public key can verify, as with Ed25519 or ML-DSA (FIPS 204). The evidence is "
                "only as strong as the protection of the private key: if it is stolen, a signature no longer "
                "shows who acted, so real systems add protected key storage, timestamps and revocation. "
                "Practical protocols combine mechanisms. TLS 1.3 uses a signature to authenticate the server, a "
                "key agreement to create fresh keys, and an authenticated cipher to give each record both "
                "confidentiality and integrity.",
            ],
            "example": (
                "Message          SHA-256 digest (64 hex digits = 32 bytes)\n"
                "MEET ME AT NOON  e85ea7bb0d445c21b965b22af1f2f306d9310472f9dab8f5ae4a7178d3a00b85\n"
                "MEET ME AT NOOM  03f4f2d9fb3d41a26a713551a581a09f4f9dfab942f37661253fb8f7ca17e5c1\n"
                "\n"
                "Mechanism          Confidentiality  Integrity        Authentication  Non-repudiation\n"
                "SHA-256 (no key)   no               accidental only  no              no\n"
                "AES-CTR (no tag)   yes              no               no              no\n"
                "HMAC-SHA-256       no               yes              shared key      no\n"
                "AES-GCM            yes              yes              shared key      no\n"
                "Ed25519 signature  no               yes              yes             yes"
            ),
            "pitfall": (
                "Assuming that encryption also protects integrity. Encryption without a tag (AES-CTR, AES-CBC "
                "without a MAC, any XOR stream) lets an attacker change ciphertext in predictable ways; use an "
                "authenticated mode such as AES-GCM or ChaCha20-Poly1305."
            ),
            "question": {
                "id": "crypto-introduction-3-q",
                "prompt": (
                    "Two departments of the fictional Larkspur Savings bank share one HMAC key. A disputed "
                    "transfer order carries a valid HMAC tag. What does the tag prove?"
                ),
                "options": [
                    {"id": "a", "text": "That the order came from the sending department, in a way a court can check"},
                    {"id": "b", "text": "That the order was not changed and was made by a holder of the shared key, but not which department"},
                    {"id": "c", "text": "That the order was encrypted, so nobody else could read it"},
                    {"id": "d", "text": "Nothing, because HMAC only detects accidental transmission errors"},
                ],
                "answerId": "b",
                "explanation": (
                    "An HMAC tag gives integrity and data origin authentication among the key holders. Both "
                    "departments hold the key, so either could have made the tag: there is no non-repudiation. "
                    "A digital signature would be needed for that."
                ),
                "lessonId": "crypto-introduction-3",
            },
            "checks": [
                {"fn": "hash.sha256", "args": ["MEET ME AT NOON"], "expect": "e85ea7bb0d445c21b965b22af1f2f306d9310472f9dab8f5ae4a7178d3a00b85"},
                {"fn": "hash.sha256", "args": ["MEET ME AT NOOM"], "expect": "03f4f2d9fb3d41a26a713551a581a09f4f9dfab942f37661253fb8f7ca17e5c1"},
            ],
        },
        {
            "id": "crypto-introduction-4",
            "title": "Symmetric versus asymmetric cryptography",
            "paragraphs": [
                "In symmetric cryptography both parties use the same secret key, to encrypt and decrypt or to "
                "create and verify a MAC. AES (FIPS 197) and ChaCha20 are symmetric ciphers. They are fast, "
                "often several gigabytes per second on modern processors, and with 128-bit or 256-bit keys no "
                "practical attack on them is known. The hard part is key distribution. The key must reach the "
                "other party secretly and authentically before the first protected message, and every pair of "
                "users needs its own key. A group of n users therefore needs n(n − 1)/2 keys, which grows "
                "quickly and makes adding or removing a user expensive.",
                "In asymmetric (public-key) cryptography each user has a key pair: a public key that can be "
                "shared with anyone and a private key that never leaves its owner. Key establishment schemes "
                "(Diffie–Hellman, X25519, ML-KEM in FIPS 203) let two parties create a shared secret over an "
                "open channel. Signature schemes (Ed25519, ML-DSA) let anyone verify who signed. Public-key "
                "operations are much slower than symmetric ones and use larger keys. They also need authentic "
                "public keys: an active attacker who replaces a public key with their own can sit in the "
                "middle and read everything. Certificates and checked key fingerprints exist to stop this.",
                "Real systems are hybrid. They use public-key cryptography to authenticate and to agree on "
                "fresh symmetric keys, then a fast authenticated cipher for the data. TLS 1.3 (RFC 9846) works "
                "this way. Quantum computers change the balance. Shor's algorithm would break RSA, finite-field "
                "Diffie–Hellman and elliptic-curve cryptography, which is why NIST IR 8547 deprecates these "
                "algorithms after 2030 and disallows them after 2035, and why deployments are moving to ML-KEM "
                "and ML-DSA, often combined with X25519 in a hybrid. Symmetric ciphers are much less affected: "
                "Grover's algorithm gives at most a square-root speed-up for key search, one reason AES-256 is "
                "chosen for long-lived data.",
            ],
            "example": (
                "Keys needed for n users\n"
                "  symmetric, one key per pair    n(n − 1)/2   n = 10 → 45    n = 1,000 → 499,500\n"
                "  asymmetric, one pair per user  n            n = 10 → 10    n = 1,000 → 1,000\n"
                "\n"
                "Toy Diffie–Hellman (teaching values, never real keys): p = 23, g = 5\n"
                "  Ana keeps a = 6 secret    sends A = 5^6 mod 23 = 8\n"
                "  Ben keeps b = 15 secret   sends B = 5^15 mod 23 = 19\n"
                "  Ana computes B^a = 19^6 mod 23 = 2\n"
                "  Ben computes A^b = 8^15 mod 23 = 2    same shared secret; a and b never travel"
            ),
            "pitfall": (
                "Trusting a public key because it arrived over the network. Without a certificate or a checked "
                "fingerprint, an active attacker can swap in their own key and read every message "
                "(a man-in-the-middle attack)."
            ),
            "question": {
                "id": "crypto-introduction-4-q",
                "prompt": (
                    "A messaging service for 1,000 users wants every pair of users to talk privately. Why do "
                    "real designs use public-key cryptography for setup and symmetric ciphers for messages?"
                ),
                "options": [
                    {"id": "a", "text": "Public-key algorithms are faster than symmetric ones for bulk data"},
                    {"id": "b", "text": "Symmetric keys cannot be longer than 128 bits"},
                    {"id": "c", "text": "Key pairs avoid distributing 499,500 shared secrets in advance, and a symmetric cipher then encrypts messages quickly"},
                    {"id": "d", "text": "Symmetric ciphers cannot detect changes to a message"},
                ],
                "answerId": "c",
                "explanation": (
                    "With symmetric keys alone, 1,000 users need 1,000 × 999 / 2 = 499,500 pre-shared keys. "
                    "Public-key agreement creates each pair's key on demand, and the fast symmetric cipher "
                    "(with a tag, for integrity) protects the messages."
                ),
                "lessonId": "crypto-introduction-4",
            },
            "checks": [
                {"fn": "math.modPow", "args": ["5", "6", "23"], "expect": "8"},
                {"fn": "math.modPow", "args": ["5", "15", "23"], "expect": "19"},
                {"fn": "math.modPow", "args": ["19", "6", "23"], "expect": "2"},
                {"fn": "math.modPow", "args": ["8", "15", "23"], "expect": "2"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Caesar cipher",
            "equation": "c = (p + k) mod 26,   p = (c − k) mod 26",
            "symbols": "p: plaintext letter index (A = 0 … Z = 25); c: ciphertext letter index; k: shift, the key (0–25)",
            "assumptions": "Only letters are shifted; other characters pass unchanged. There are only 26 keys, so exhaustive search is instant.",
            "example": "M = 12, k = 3: (12 + 3) mod 26 = 15 = P.  Y = 24: (24 + 3) mod 26 = 1 = B",
        },
        {
            "title": "One-time pad",
            "equation": "c = m ⊕ k,   m = c ⊕ k",
            "symbols": "m: message bytes; k: key bytes, as long as m; c: ciphertext bytes; ⊕: bitwise XOR",
            "assumptions": (
                "Perfect secrecy only if k is truly random, at least as long as m, secret and never reused. "
                "Reuse leaks c₁ ⊕ c₂ = m₁ ⊕ m₂. There is no integrity: flipping a ciphertext bit flips the same message bit."
            ),
            "example": "m = 0x48 ('H'), k = 0xe3: c = 0x48 ⊕ 0xe3 = 0xab, and 0xab ⊕ 0xe3 = 0x48",
        },
        {
            "title": "Pairwise symmetric keys",
            "equation": "K(n) = n(n − 1)/2",
            "symbols": "n: number of users; K(n): number of different shared keys so that every pair has its own",
            "assumptions": "Every pair needs its own secret key and there is no trusted key server or public-key setup.",
            "example": "K(10) = 10 × 9 / 2 = 45;  K(1,000) = 1,000 × 999 / 2 = 499,500",
        },
    ],
    "lab": {
        "tool": "compare",
        "preset": {"text": "MEET ME AT NOON", "shift": 3, "columnKey": "ZEBRA"},
        "title": "Encoding, encryption and hashing side by side",
        "brief": (
            "Encrypt and decrypt one message with a Caesar shift and a columnar transposition, and compare "
            "the results with Base64 and hex encodings and a SHA-256 digest. Find out which outputs need a "
            "key, which can be reversed, and how each one reacts to a one-letter change."
        ),
    },
    "steps": [
        "Check the preset: **Message** is MEET ME AT NOON, **Caesar shift** is 3 and **Transposition key** is "
        "ZEBRA. Press **Run** and read the five outputs side by side.",
        "Press **Decode Base64**. The message comes back without any key, which shows that encoding gives no "
        "confidentiality. The hex output is the same bytes written in base 16.",
        "Press **Step** several times to follow the Caesar shift one character at a time: letters move three "
        "places and spaces pass through unchanged. Then press **Try the wrong key** and confirm that a wrong "
        "shift gives unreadable text.",
        "Change the last letter of the **Message** so that it reads MEET ME AT NOOM, and press **Run**. One "
        "Caesar letter changes and one transposition letter changes, but the whole SHA-256 digest changes.",
        "Set **Transposition key** to KEY and press **Run**. The transposition output still holds exactly "
        "the letters of the message in a new order, while the Caesar output replaced every letter. Press "
        "**Reset** to return to the preset.",
    ],
    "expected": (
        "With the preset, Base64 shows TUVFVCBNRSBBVCBOT09O and hex shows 4d454554204d45204154204e4f4f4e, "
        "both reversible without a key. Caesar shift 3 gives PHHW PH DW QRRQ with the spaces kept. The ZEBRA "
        "transposition gives MOXETXEANTNXMEO: the 12 letters plus three padding X, read column by column. "
        "SHA-256 shows the 64 hex digits e85ea7bb0d445c21b965b22af1f2f306d9310472f9dab8f5ae4a7178d3a00b85."
    ),
    "challenge": {
        "task": (
            "Design a simple messaging system for two fictional users, Ana and Ben of the fictional Kestrel "
            "Ferry Company, who exchange timetable changes over the public internet. An attacker can read, "
            "change, replay and inject messages. Describe how keys are created and shared, what each message "
            "carries, and which security properties your design provides and which it does not."
        ),
        "acceptance": [
            "A threat list names what the attacker can do (read, modify, replay, impersonate) and what is out of scope.",
            "Confidentiality, integrity, authentication and non-repudiation are each marked as provided or not, with the mechanism that provides it (for example AES-GCM, HMAC-SHA-256 or Ed25519).",
            "Key setup never sends a secret key in the clear, and the design explains how Ana checks that a public key really belongs to Ben.",
            "Replayed messages are rejected, for example with a counter or timestamp that the authentication tag covers.",
            "The limits are stated honestly: availability, metadata such as who talks to whom and when, and a stolen device or private key.",
        ],
    },
    "practice": [
        {
            "id": "crypto-introduction-p1",
            "prompt": "Which property separates a hash function such as SHA-256 from encryption?",
            "options": [
                {"id": "a", "text": "A hash needs a secret key and encryption does not"},
                {"id": "b", "text": "A hash output is always longer than its input"},
                {"id": "c", "text": "A hash hides the message from anyone who does not know the algorithm"},
                {"id": "d", "text": "A hash has a fixed-size output and cannot be reversed, while encryption is reversed with the key"},
            ],
            "answerId": "d",
            "explanation": (
                "SHA-256 maps any input to 32 bytes with no key and no inverse; anyone can recompute it. "
                "Encryption is keyed and reversible by design, so the key holder recovers the plaintext."
            ),
            "lessonId": "crypto-introduction-1",
        },
        {
            "id": "crypto-introduction-p2",
            "prompt": "An attacker cannot read an AES-CTR ciphertext but flips some of its bits on the way. What happens?",
            "options": [
                {"id": "a", "text": "Decryption fails with an error, so the attack is detected"},
                {"id": "b", "text": "The whole decrypted message turns into random characters"},
                {"id": "c", "text": "The same bits flip in the decrypted plaintext, and nothing detects it without a MAC or AEAD tag"},
                {"id": "d", "text": "The attacker learns the key from the receiver's reply"},
            ],
            "answerId": "c",
            "explanation": (
                "CTR mode XORs the plaintext with a keystream, so a flipped ciphertext bit flips exactly the same "
                "plaintext bit. Without an authentication tag the receiver accepts the changed message."
            ),
            "lessonId": "crypto-introduction-3",
        },
        {
            "id": "crypto-introduction-p3",
            "prompt": "Why was the 1998 exhaustive search of a DES key significant?",
            "options": [
                {"id": "a", "text": "It showed that a 56-bit key was too small for the computing power of the time, which motivated a successor"},
                {"id": "b", "text": "It proved that DES contained a hidden backdoor"},
                {"id": "c", "text": "It showed that every block cipher can be broken by exhaustive search"},
                {"id": "d", "text": "It was the first attack to use letter frequencies"},
            ],
            "answerId": "a",
            "explanation": (
                "The attack used no weakness in the algorithm: it simply tried keys. 2^56 keys had become "
                "searchable, while AES-128 has 2^128 keys, about 4.7 × 10^21 times more."
            ),
            "lessonId": "crypto-introduction-2",
        },
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            {
                "id": "crypto-introduction-e1",
                "prompt": "A cipher has 2^40 keys and one machine tests one key per microsecond. About how long does an exhaustive search take?",
                "options": [
                    {"id": "a", "text": "About one hour"},
                    {"id": "b", "text": "About 13 days"},
                    {"id": "c", "text": "About 13 years"},
                    {"id": "d", "text": "Longer than the age of the universe"},
                ],
                "answerId": "b",
                "explanation": (
                    "2^40 ≈ 1.1 × 10^12 microseconds ≈ 1.1 × 10^6 seconds ≈ 12.7 days, and on average the key "
                    "is found halfway. Many machines in parallel make it faster still, so 40-bit keys are far too small."
                ),
                "lessonId": "crypto-introduction-1",
            },
            {
                "id": "crypto-introduction-e2",
                "prompt": "Which development first let two parties who had never met agree on a secret key over a public channel?",
                "options": [
                    {"id": "a", "text": "The Vigenère cipher (1553)"},
                    {"id": "b", "text": "The one-time pad (1917)"},
                    {"id": "c", "text": "AES (2001)"},
                    {"id": "d", "text": "Diffie–Hellman key agreement (1976)"},
                ],
                "answerId": "d",
                "explanation": (
                    "Diffie and Hellman showed in 1976 that public values exchanged in the open can produce a "
                    "shared secret. All the other systems are symmetric and need a key shared in advance."
                ),
                "lessonId": "crypto-introduction-2",
            },
            {
                "id": "crypto-introduction-e3",
                "prompt": (
                    "Ana signs a contract with her Ed25519 private key and later says she never sent it. Which "
                    "property lets Ben convince a third party, and what does it rely on?"
                ),
                "options": [
                    {"id": "a", "text": "Confidentiality; it relies on the contract having been encrypted"},
                    {"id": "b", "text": "Non-repudiation; it relies on Ana's private key not having been stolen or shared"},
                    {"id": "c", "text": "Integrity; it relies on the SHA-256 digest of the contract being secret"},
                    {"id": "d", "text": "Availability; it relies on the server keeping a copy of the contract"},
                ],
                "answerId": "b",
                "explanation": (
                    "Only the private key can produce the signature and anyone can verify it with Ana's public "
                    "key. The evidence holds only if that private key was under Ana's sole control."
                ),
                "lessonId": "crypto-introduction-3",
            },
            {
                "id": "crypto-introduction-e4",
                "prompt": "Which statement about large quantum computers and today's algorithms is correct?",
                "options": [
                    {"id": "a", "text": "Shor's algorithm threatens RSA and elliptic-curve cryptography, while Grover's algorithm gives at most a square-root speed-up against symmetric keys"},
                    {"id": "b", "text": "They would break AES-128 and AES-256 as easily as RSA"},
                    {"id": "c", "text": "They make hash functions such as SHA-256 impossible to use"},
                    {"id": "d", "text": "ML-KEM is a new symmetric cipher that replaces AES"},
                ],
                "answerId": "a",
                "explanation": (
                    "Public-key schemes based on factoring or discrete logarithms fall to Shor's algorithm, hence "
                    "the move to ML-KEM and ML-DSA. Symmetric ciphers keep a large margin, especially with 256-bit keys."
                ),
                "lessonId": "crypto-introduction-4",
            },
            {
                "id": "crypto-introduction-e5",
                "prompt": "In a hybrid protocol such as TLS 1.3, which part does each job?",
                "options": [
                    {"id": "a", "text": "A symmetric cipher authenticates the server and public-key encryption protects every record"},
                    {"id": "b", "text": "Hashing encrypts the data and signatures compress it"},
                    {"id": "c", "text": "Public-key key agreement and signatures set up and authenticate keys, and a symmetric authenticated cipher protects the data"},
                    {"id": "d", "text": "Only symmetric cryptography is used, with keys typed in by the users"},
                ],
                "answerId": "c",
                "explanation": (
                    "The handshake uses key agreement for fresh secrets and a signature for server "
                    "authentication; the records are then protected by a fast AEAD cipher such as AES-GCM."
                ),
                "lessonId": "crypto-introduction-4",
            },
        ],
    },
    "sources": [
        {"title": "Handbook of Applied Cryptography (Menezes, van Oorschot, Vanstone), chapter 1", "url": "https://cacr.uwaterloo.ca/hac/"},
        {"title": "RFC 4949: Internet Security Glossary, Version 2", "url": "https://www.rfc-editor.org/rfc/rfc4949"},
        {"title": "C. E. Shannon, Communication Theory of Secrecy Systems (Bell System Technical Journal, 1949)", "url": "https://doi.org/10.1002/j.1538-7305.1949.tb00928.x"},
        {"title": "RFC 9846: The Transport Layer Security (TLS) Protocol Version 1.3", "url": "https://www.rfc-editor.org/rfc/rfc9846"},
        {"title": "NIST IR 8547: Transition to Post-Quantum Cryptography Standards", "url": "https://csrc.nist.gov/pubs/ir/8547/final"},
    ],
}

MATHEMATICS = {
    "id": "crypto-mathematics",
    "version": 1,
    "order": 2,
    "level": "beginner",
    "category": "mathematics",
    "title": "Mathematical Foundations",
    "summary": (
        "The mathematics behind every later course: binary and hexadecimal representation, modular "
        "arithmetic, primes and primality tests, and the Euclidean algorithm for greatest common divisors "
        "and modular inverses."
    ),
    "difficulty": "Fundamental",
    "minutes": 75,
    "prerequisites": ["crypto-introduction"],
    "objectives": [
        "Convert integers between binary, octal, decimal, hexadecimal and byte strings",
        "Compute sums, products, powers and quotients modulo m, including negative values",
        "Explain why primality testing is easy while factoring is hard, and why the Fermat test is not enough",
        "Run the Euclidean and extended Euclidean algorithms and use Bézout's identity to find modular inverses",
    ],
    "lessons": [
        {
            "id": "crypto-mathematics-1",
            "title": "Binary numbers and hexadecimal representation",
            "paragraphs": [
                "Computers store everything as bits, each 0 or 1, grouped into bytes of 8 bits with values from "
                "0 to 255. Numbers are written in positional notation: in base b, each digit is multiplied by a "
                "power of b. In binary (base 2), 11111101010 means 1024 + 512 + 256 + 128 + 64 + 32 + 8 + 2 = "
                "2026. Each extra bit doubles the number of values, so n bits give 2^n values. This is why key "
                "strength is given in bits. A 128-bit key has 2^128 possible values, and every additional bit "
                "doubles the work of an attacker who tries keys one by one.",
                "Hexadecimal (base 16) uses the digits 0–9 and a–f, where a = 10 and f = 15. One hex digit is "
                "exactly 4 bits, so one byte is exactly two hex digits. That makes hex the usual way to print "
                "keys, nonces and digests: an AES-128 key is 16 bytes, or 32 hex digits, and a SHA-256 digest is "
                "32 bytes, or 64 hex digits. Octal (base 8, 3 bits per digit) survives mostly in Unix file "
                "permissions. Programming languages mark the base with a prefix, 0x for hex and 0b for binary. "
                "Leading zeros carry meaning in byte strings: 07ea is two bytes, while 7ea alone hides the byte "
                "boundary.",
                "Text must become bytes before any cryptographic operation. UTF-8 encodes ASCII characters as one "
                "byte (A = 0x41) and other characters as two to four bytes (é = c3 a9, € = e2 82 ac). If two "
                "systems encode the same text differently, for example UTF-8 against UTF-16, they get different "
                "hashes and signatures for what looks like the same message. Byte order matters too. Big-endian "
                "order writes the most significant byte first (07 ea); little-endian order reverses it (ea 07). "
                "Each standard fixes one: RSA (RFC 8017) uses big-endian integers, while X25519 (RFC 7748) uses "
                "little-endian ones.",
            ],
            "example": (
                "2026 in four bases\n"
                "  binary  11111101010   = 1024 + 512 + 256 + 128 + 64 + 32 + 8 + 2\n"
                "  octal   3752          = 3 × 512 + 7 × 64 + 5 × 8 + 2\n"
                "  hex     7ea           = 7 × 256 + 14 × 16 + 10\n"
                "  bytes   07 ea (big-endian)    ea 07 (little-endian)\n"
                "UTF-8 \"Hi €\" = 486920e282ac: 4 characters, 6 bytes (€ = e2 82 ac)\n"
                "AES-128 key: 16 bytes = 32 hex digits    SHA-256 digest: 32 bytes = 64 hex digits"
            ),
            "pitfall": (
                "Counting hex digits as bytes, or hashing the hex text instead of the bytes it stands for. A "
                "64-digit hex string is 32 bytes, and SHA-256 of the 64 characters gives a different, wrong "
                "result."
            ),
            "question": {
                "id": "crypto-mathematics-1-q",
                "prompt": "A configuration file stores an AES key as the hex string 2b7e151628aed2a6abf7158809cf4f3c. How long is the key?",
                "options": [
                    {"id": "a", "text": "32 bytes (256 bits), because the string has 32 characters"},
                    {"id": "b", "text": "64 bytes, because every hex digit stands for two bytes"},
                    {"id": "c", "text": "16 bytes (128 bits), because each hex digit is 4 bits"},
                    {"id": "d", "text": "32 bits, because each character is one bit"},
                ],
                "answerId": "c",
                "explanation": (
                    "32 hex digits × 4 bits = 128 bits = 16 bytes: an AES-128 key. It is the example key of "
                    "FIPS 197, so it must never be used for real data."
                ),
                "lessonId": "crypto-mathematics-1",
            },
            "checks": [
                {"fn": "math.toBase", "args": ["2026", 2], "expect": "11111101010"},
                {"fn": "math.toBase", "args": ["2026", 8], "expect": "3752"},
                {"fn": "math.toBase", "args": ["2026", 16], "expect": "7ea"},
                {"fn": "encode.hex", "args": ["Hi €"], "expect": "486920e282ac"},
            ],
        },
        {
            "id": "crypto-mathematics-2",
            "title": "Modular arithmetic",
            "paragraphs": [
                "For an integer a and a modulus m ≥ 1, a mod m is the remainder r of dividing a by m, chosen so "
                "that 0 ≤ r < m: a = q × m + r. Two integers are congruent modulo m, written a ≡ b (mod m), when "
                "they leave the same remainder, which means that m divides a − b. A clock is the everyday "
                "example: 9 + 5 = 14 ≡ 2 (mod 12). Results always stay in the range 0 to m − 1, and cryptography "
                "builds on such finite ranges: letters modulo 26, bytes modulo 256, 32-bit words modulo 2^32, and "
                "the very large moduli of RSA and elliptic curves.",
                "Addition, subtraction and multiplication can be reduced at any moment: (a + b) mod m equals "
                "((a mod m) + (b mod m)) mod m, and the same holds for products. This keeps numbers small. "
                "Modular exponentiation, b^e mod m, uses square-and-multiply: it reads the exponent bit by bit, "
                "squares at every bit, multiplies by b when the bit is 1, and reduces after each step. A 2048-bit "
                "exponent then needs about 2048 squarings instead of a number with astronomically many digits. "
                "Negative values are reduced the same way: −12 = (−1) × 26 + 14, so −12 mod 26 = 14.",
                "Division works differently. There is no general ÷ modulo m; dividing by b means multiplying by "
                "the modular inverse b⁻¹, the number with b × b⁻¹ ≡ 1 (mod m). It exists only when "
                "gcd(b, m) = 1. Modulo 26, 5⁻¹ = 21 because 5 × 21 = 105 = 4 × 26 + 1, so 17 / 5 ≡ 17 × 21 = "
                "357 ≡ 19. The number 2 has no inverse modulo 26: 2x is even, and an even number minus a multiple "
                "of 26 stays even, so it is never 1. When the modulus is a prime p, every nonzero number has an "
                "inverse. The integers modulo p then form a field, which is why many schemes compute modulo a "
                "prime.",
            ],
            "example": (
                "Addition        17 + 12 = 29 ≡ 3 (mod 26)\n"
                "Subtraction     5 − 17 = −12 ≡ 14 (mod 26)     since −12 = (−1) × 26 + 14\n"
                "Multiplication  17 × 5 = 85 ≡ 7 (mod 26)\n"
                "Power           17^5 mod 26 = 23   (17^2 = 289 ≡ 3, 17^4 ≡ 9, 9 × 17 = 153 ≡ 23)\n"
                "Inverse         5 × 21 = 105 = 4 × 26 + 1, so 5⁻¹ ≡ 21 (mod 26)\n"
                "Division        17 / 5 ≡ 17 × 21 = 357 ≡ 19 (mod 26)\n"
                "No inverse      gcd(2, 26) = 2, so 2 has no inverse modulo 26"
            ),
            "pitfall": (
                "Using the % operator of JavaScript, C or Java on negative numbers: there -12 % 26 is -12, not "
                "14. Write ((a % m) + m) % m, or use Python, whose % already returns a value from 0 to m − 1."
            ),
            "question": {
                "id": "crypto-mathematics-2-q",
                "prompt": "Which computation gives 17 / 5 modulo 26?",
                "options": [
                    {"id": "a", "text": "17 ÷ 5 = 3.4, rounded down to 3"},
                    {"id": "b", "text": "17 × 21 mod 26 = 19, because 21 is the inverse of 5 modulo 26"},
                    {"id": "c", "text": "(17 − 5) mod 26 = 12"},
                    {"id": "d", "text": "None: division never works modulo 26"},
                ],
                "answerId": "b",
                "explanation": (
                    "Modular division is multiplication by the inverse. 5 × 21 = 105 ≡ 1 (mod 26), so 17 / 5 ≡ "
                    "17 × 21 = 357 ≡ 19. Division fails only for divisors that share a factor with 26."
                ),
                "lessonId": "crypto-mathematics-2",
            },
            "checks": [
                {"fn": "math.mod", "args": ["29", "26"], "expect": "3"},
                {"fn": "math.mod", "args": ["-12", "26"], "expect": "14"},
                {"fn": "math.mod", "args": ["85", "26"], "expect": "7"},
                {"fn": "math.modPow", "args": ["17", "5", "26"], "expect": "23"},
                {"fn": "math.mod", "args": ["289", "26"], "expect": "3"},
                {"fn": "math.modPow", "args": ["17", "4", "26"], "expect": "9"},
                {"fn": "math.mod", "args": ["153", "26"], "expect": "23"},
                {"fn": "math.modInverse", "args": ["5", "26"], "expect": "21"},
                {"fn": "math.mod", "args": ["357", "26"], "expect": "19"},
                {"fn": "math.gcd", "args": ["2", "26"], "expect": "2"},
            ],
        },
        {
            "id": "crypto-mathematics-3",
            "title": "Prime numbers and divisibility",
            "paragraphs": [
                "An integer a divides b, written a | b, when b = k × a for some integer k. A prime is an integer "
                "p > 1 whose only positive divisors are 1 and p; every other integer above 1 is composite. The "
                "fundamental theorem of arithmetic says that every integer above 1 is a product of primes in "
                "exactly one way, for example 3120 = 2^4 × 3 × 5 × 13. Multiplying primes is easy, but "
                "recovering them from a large product is hard. RSA depends on that gap: a 3072-bit modulus is the "
                "product of two 1536-bit primes, and no known classical method factors such a number in "
                "practice.",
                "Testing whether a number is prime is much easier than factoring it. Trial division tries "
                "divisors up to √n, which is enough because a composite n always has a factor no larger than "
                "√n. It is hopeless for a 1024-bit number, where √n is about 2^512. The sieve of Eratosthenes "
                "lists all primes up to a limit by crossing out multiples; there are 25 primes below 100. Large "
                "numbers use probabilistic tests. Miller–Rabin checks, for a chosen base a, a property that "
                "every prime has. A composite number fails for at least three quarters of all bases, so k "
                "independent random bases leave an error probability of at most 4^−k.",
                "The simpler Fermat test checks only a^(n−1) ≡ 1 (mod n). Carmichael numbers defeat it: "
                "561 = 3 × 11 × 17 passes for every base that shares no factor with it, yet Miller–Rabin rejects "
                "it with base 2. Primes are plentiful. Near 2^1024 about one integer in 710 is prime, because "
                "ln(2^1024) ≈ 710, so key generation draws random odd candidates, discards those with small "
                "factors, and runs Miller–Rabin until one passes. FIPS 186-5 (Appendix B.3) sets the number of "
                "Miller–Rabin rounds that RSA key generation must use. A predictable or biased random generator "
                "at this step leads directly to weak keys.",
            ],
            "example": (
                "n      prime?  factorization      note\n"
                "97     true    97                 no divisor among 2, 3, 5, 7, and √97 ≈ 9.8\n"
                "91     false   7 × 13\n"
                "2026   false   2 × 1013\n"
                "3120   false   2^4 × 3 × 5 × 13\n"
                "561    false   3 × 11 × 17        Carmichael: 2^560 mod 561 = 1, yet composite\n"
                "Miller–Rabin on 561 with base 2, where 560 = 2^4 × 35:\n"
                "  2^35 ≡ 263, 263^2 ≡ 166, 166^2 ≡ 67, 67^2 ≡ 1 (mod 561)\n"
                "  67 is a square root of 1 other than ±1, so 561 is composite\n"
                "Primes below 100: 25"
            ),
            "pitfall": (
                "Treating the Fermat test, or a single round of any probabilistic test, as proof of primality. "
                "Carmichael numbers such as 561 fool the Fermat test for every coprime base; use Miller–Rabin "
                "with enough rounds."
            ),
            "question": {
                "id": "crypto-mathematics-3-q",
                "prompt": "A program declares 561 prime because 2^560 mod 561 = 1. What is wrong?",
                "options": [
                    {"id": "a", "text": "Nothing: a^(n−1) ≡ 1 (mod n) proves that n is prime"},
                    {"id": "b", "text": "The program should have used the base 1 instead of 2"},
                    {"id": "c", "text": "2^560 mod 561 is really 0, so the program has an arithmetic bug"},
                    {"id": "d", "text": "561 = 3 × 11 × 17 is a Carmichael number that passes the Fermat test for every coprime base; Miller–Rabin exposes it"},
                ],
                "answerId": "d",
                "explanation": (
                    "The Fermat condition is necessary for primes but not sufficient. Miller–Rabin also looks at "
                    "the square roots on the way to 1: for 561 it finds 67^2 ≡ 1 with 67 ≠ ±1, which proves 561 "
                    "composite."
                ),
                "lessonId": "crypto-mathematics-3",
            },
            "checks": [
                {"fn": "math.isPrime", "args": ["97"], "expect": "true"},
                {"fn": "math.isPrime", "args": ["561"], "expect": "false"},
                {"fn": "math.factorize", "args": ["91"], "expect": "7 × 13"},
                {"fn": "math.factorize", "args": ["2026"], "expect": "2 × 1013"},
                {"fn": "math.factorize", "args": ["3120"], "expect": "2^4 × 3 × 5 × 13"},
                {"fn": "math.factorize", "args": ["561"], "expect": "3 × 11 × 17"},
                {"fn": "math.modPow", "args": ["2", "560", "561"], "expect": "1"},
                {"fn": "math.modPow", "args": ["2", "35", "561"], "expect": "263"},
                {"fn": "math.modPow", "args": ["263", "2", "561"], "expect": "166"},
                {"fn": "math.modPow", "args": ["166", "2", "561"], "expect": "67"},
                {"fn": "math.modPow", "args": ["67", "2", "561"], "expect": "1"},
                {"fn": "math.isPrime", "args": ["91"], "expect": "false"},
                {"fn": "math.isPrime", "args": ["2026"], "expect": "false"},
                {"fn": "math.isPrime", "args": ["3120"], "expect": "false"},
            ],
        },
        {
            "id": "crypto-mathematics-4",
            "title": "Greatest common divisors and the Euclidean algorithm",
            "paragraphs": [
                "The greatest common divisor gcd(a, b) is the largest integer that divides both a and b. Euclid's "
                "algorithm, from around 300 BC, rests on one fact: gcd(a, b) = gcd(b, a mod b). Replace the pair "
                "by (b, a mod b) until the remainder is 0; the last nonzero remainder is the gcd. It is fast "
                "because the numbers shrink quickly. By Lamé's theorem the number of division steps is at most "
                "five times the number of decimal digits of the smaller input, so even 3072-bit numbers, about "
                "925 decimal digits long, need at most a few thousand steps.",
                "The extended Euclidean algorithm also tracks two coefficients s and t with a × s + b × t = "
                "gcd(a, b), known as Bézout's identity. When gcd(a, m) = 1, the identity reads a × s + m × t = 1, "
                "so a × s ≡ 1 (mod m), and s, brought into the range 0 to m − 1, is the inverse of a. The "
                "inverse therefore exists exactly when gcd(a, m) = 1. A classic teaching example is toy RSA with "
                "p = 61 and q = 53: φ = 60 × 52 = 3120, the public exponent is e = 17, and the private exponent "
                "is d = 17⁻¹ mod 3120 = 2753.",
                "Inverses appear all over cryptography: decrypting the affine cipher (a⁻¹ mod 26), computing RSA "
                "private exponents and CRT coefficients, dividing during elliptic-curve point addition, and "
                "recombining shares in secret sharing. Implementations must also watch their timing. The "
                "textbook extended Euclidean algorithm runs a number of steps that depends on its inputs, so "
                "inverting a secret value with it can leak information through timing. Production libraries "
                "use constant-time methods instead, for example a^(p−2) mod p for a prime p (by Fermat's little "
                "theorem) or constant-time variants of binary GCD. Do not write such code yourself for real "
                "use: rely on a vetted library.",
            ],
            "example": (
                "gcd(1071, 462)\n"
                "  1071 = 2 × 462 + 147\n"
                "   462 = 3 × 147 + 21\n"
                "   147 = 7 × 21 + 0          gcd = 21\n"
                "\n"
                "Inverse of 17 modulo 3120\n"
                "  3120 = 183 × 17 + 9\n"
                "    17 = 1 × 9 + 8\n"
                "     9 = 1 × 8 + 1\n"
                "     8 = 8 × 1 + 0           gcd = 1, so the inverse exists\n"
                "  1 = 9 − 8 = 2 × 9 − 17 = 2 × 3120 − 367 × 17\n"
                "  17 × (−367) + 3120 × 2 = 1, and −367 + 3120 = 2753\n"
                "  check: 17 × 2753 = 46801 = 15 × 3120 + 1\n"
                "7⁻¹ mod 26 = 15;  6 has no inverse mod 26 because gcd(6, 26) = 2"
            ),
            "pitfall": (
                "Forgetting to reduce a negative Bézout coefficient. Extended Euclid gives s = −367 for 17 "
                "modulo 3120; the inverse in the usual range is −367 + 3120 = 2753, and code that expects "
                "0 … m − 1 breaks on −367."
            ),
            "question": {
                "id": "crypto-mathematics-4-q",
                "prompt": "Why does 6 have no inverse modulo 26?",
                "options": [
                    {"id": "a", "text": "gcd(6, 26) = 2, so 6x mod 26 is always even and can never equal 1"},
                    {"id": "b", "text": "6 is not a prime number"},
                    {"id": "c", "text": "6 is larger than √26"},
                    {"id": "d", "text": "It has one: 6⁻¹ = 1/6 ≈ 0.1667"},
                ],
                "answerId": "a",
                "explanation": (
                    "An inverse exists exactly when gcd(a, m) = 1. 6x − 26k is always a multiple of 2, so it can "
                    "never be 1. Being composite is not the problem: 9 is composite and 9 × 3 = 27 ≡ 1 (mod 26)."
                ),
                "lessonId": "crypto-mathematics-4",
            },
            "checks": [
                {"fn": "math.gcd", "args": ["1071", "462"], "expect": "21"},
                {"fn": "math.modInverse", "args": ["17", "3120"], "expect": "2753"},
                {"fn": "math.mod", "args": ["46801", "3120"], "expect": "1"},
                {"fn": "math.modInverse", "args": ["7", "26"], "expect": "15"},
                {"fn": "math.gcd", "args": ["6", "26"], "expect": "2"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Division with remainder",
            "equation": "a = q · m + r,   0 ≤ r < m,   r = a mod m",
            "symbols": "a: any integer; m: the modulus (m ≥ 1); q: the quotient, rounded down; r: the remainder",
            "assumptions": "q is rounded toward −∞, so r is never negative, even when a is negative.",
            "example": "−12 = (−1) × 26 + 14, so −12 mod 26 = 14;  357 = 13 × 26 + 19, so 357 mod 26 = 19",
        },
        {
            "title": "Bézout's identity and the modular inverse",
            "equation": "a · s + m · t = gcd(a, m);   if gcd(a, m) = 1, then a⁻¹ ≡ s (mod m)",
            "symbols": "a: the number to invert; m: the modulus; s, t: integers from the extended Euclidean algorithm",
            "assumptions": "The inverse exists only when gcd(a, m) = 1. Bring s into the range 0 … m − 1.",
            "example": "17 × (−367) + 3120 × 2 = 1, so 17⁻¹ ≡ −367 ≡ 2753 (mod 3120)",
        },
        {
            "title": "Positional notation",
            "equation": "N = dₖ · bᵏ + … + d₁ · b + d₀",
            "symbols": "b: the base (2, 8, 10 or 16); dᵢ: the digits, each from 0 to b − 1",
            "assumptions": "One hex digit holds 4 bits, so one byte is exactly two hex digits.",
            "example": "0x7ea = 7 × 256 + 14 × 16 + 10 = 2026;  0b11111101010 = 2026",
        },
    ],
    "lab": {
        "tool": "workbench",
        "preset": {"panel": "inverse", "a": "17", "m": "3120"},
        "title": "Number representation, modular arithmetic and inverses",
        "brief": (
            "Convert numbers between bases, compute with remainders, explore primes, run the Euclidean "
            "algorithm and find modular inverses. Every result comes with its steps, so you can check each one "
            "by hand and see exactly where an inverse fails to exist."
        ),
    },
    "steps": [
        "The **Inverse** tab opens with **a** = 17 and **Modulus m** = 3120. Press **Run**, read the extended "
        "Euclidean table row by row, and confirm Bézout's identity and the inverse 2753.",
        "Set **a** to 6 and **Modulus m** to 26 and press **Run**: the workbench reports no inverse because "
        "gcd(6, 26) = 2. Then set **a** to 7 and press **Run** again to get 15.",
        "Open **Convert**, enter 2026 as **Value** with **From base** 10 and press **Run**. Compare the binary, "
        "octal, hex and byte forms with lesson 1, then enter 7ea with **From base** 16.",
        "Open **Modular arithmetic**, set **a** to 17, **b** to 5 and **Modulus m** to 26, and try each "
        "**Operation**. Division multiplies by 5⁻¹ = 21 and gives 19; set **b** to 13 and see division fail.",
        "Open **Primes**, set **Sieve limit** to 100 and **n** to 561, and press **Run**. Count the 25 primes "
        "and read the verdict for 561: composite, because the small factor 3 divides it.",
        "Open **GCD**, set **a** to 1071 and **b** to 462, and press **Run**. The Euclidean table reaches "
        "remainder 0 right after the row with remainder 21, so gcd(1071, 462) = 21.",
    ],
    "expected": (
        "With the preset, the Inverse tab shows the extended Euclidean table for 17 and 3120. The last nonzero "
        "remainder is 1, so gcd(17, 3120) = 1; Bézout's identity reads 17 × (−367) + 3120 × 2 = 1, and the "
        "inverse is 2753, which is −367 + 3120."
    ),
    "challenge": {
        "task": (
            "New engineers at the fictional Quillon Robotics must solve five modular arithmetic problems before "
            "they work on its firmware-signing code. Solve them with the workbench, a short program of your own "
            "or by hand, show your steps, and enter the answer to problem 5. (1) Find 11⁻¹ and 19⁻¹ modulo 26 "
            "and explain why 13 has no inverse. (2) Compute 7^128 mod 13 by repeated squaring. (3) Find "
            "gcd(4864, 3458) and Bézout coefficients for it. (4) Solve 6x ≡ 4 (mod 26) and 6x ≡ 5 (mod 26). "
            "(5) Solve 4321 · x ≡ 1234 (mod 9973) for x from 0 to 9972."
        ),
        "acceptance": [
            "Problem 1: each inverse is verified by multiplying back to 1 modulo 26, and the answer for 13 uses gcd(13, 26).",
            "Problem 2: the seven squarings 7^2, 7^4, …, 7^128 are each reduced modulo 13, and the result matches the workbench's pow operation.",
            "Problem 3: the full Euclidean table is shown, with integers s and t such that 4864 · s + 3458 · t equals the gcd.",
            "Problem 4: every solution of the first congruence from 0 to 25 is listed, and gcd(6, 26) explains why the second has none.",
            "Problem 5: 4321⁻¹ mod 9973 is found first, then multiplied by 1234, and 4321 · x mod 9973 = 1234 is checked.",
        ],
        "check": {"type": "number", "answer": "5925", "normalize": "trim", "hint": "Enter x for problem 5: a whole number from 0 to 9972."},
    },
    "practice": [
        {
            "id": "crypto-mathematics-p1",
            "prompt": "What is −7 mod 26 when results are taken from 0 to m − 1?",
            "options": [
                {"id": "a", "text": "−7"},
                {"id": "b", "text": "7"},
                {"id": "c", "text": "19"},
                {"id": "d", "text": "33"},
            ],
            "answerId": "c",
            "explanation": (
                "−7 = (−1) × 26 + 19, so the remainder in the range 0 … 25 is 19. Check: 19 − (−7) = 26, a "
                "multiple of 26."
            ),
            "lessonId": "crypto-mathematics-2",
        },
        {
            "id": "crypto-mathematics-p2",
            "prompt": "Why is a SHA-256 digest usually printed as 64 hex digits?",
            "options": [
                {"id": "a", "text": "The digest is 256 bits, which is 32 bytes, and each hex digit shows 4 bits"},
                {"id": "b", "text": "Each hex digit shows one byte of the digest"},
                {"id": "c", "text": "SHA-256 produces 64 characters of text internally"},
                {"id": "d", "text": "Hex adds a checksum digit after every byte"},
            ],
            "answerId": "a",
            "explanation": (
                "256 bits / 4 bits per hex digit = 64 digits; equivalently 32 bytes × 2 digits per byte. The "
                "hex form is only a way of writing the 32 bytes."
            ),
            "lessonId": "crypto-mathematics-1",
        },
        {
            "id": "crypto-mathematics-p3",
            "prompt": "The extended Euclidean algorithm gives 11 × 19 − 26 × 8 = 1. What follows?",
            "options": [
                {"id": "a", "text": "gcd(11, 26) = 8"},
                {"id": "b", "text": "26 is a prime number"},
                {"id": "c", "text": "11 × 19 ≡ 0 (mod 26)"},
                {"id": "d", "text": "11⁻¹ ≡ 19 and 19⁻¹ ≡ 11 (mod 26)"},
            ],
            "answerId": "d",
            "explanation": (
                "Reading the identity modulo 26 removes the 26 × 8 term: 11 × 19 ≡ 1 (mod 26). So 11 and 19 are "
                "inverses of each other, and gcd(11, 26) = 1."
            ),
            "lessonId": "crypto-mathematics-4",
        },
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            {
                "id": "crypto-mathematics-e1",
                "prompt": "A protocol sends the 16-bit value 2026 in big-endian byte order. Which bytes are sent?",
                "options": [
                    {"id": "a", "text": "ea 07"},
                    {"id": "b", "text": "07 ea"},
                    {"id": "c", "text": "20 26"},
                    {"id": "d", "text": "7e a0"},
                ],
                "answerId": "b",
                "explanation": (
                    "2026 = 0x07ea. Big-endian sends the most significant byte first: 07 then ea. ea 07 is the "
                    "little-endian order, and 20 26 mistakes the decimal digits for hex."
                ),
                "lessonId": "crypto-mathematics-1",
            },
            {
                "id": "crypto-mathematics-e2",
                "prompt": "Why can a computer evaluate b^e mod m quickly for 3072-bit numbers?",
                "options": [
                    {"id": "a", "text": "It computes b^e exactly and divides by m only once"},
                    {"id": "b", "text": "It uses floating-point numbers, which are fast"},
                    {"id": "c", "text": "The method works only when m is prime"},
                    {"id": "d", "text": "Square-and-multiply reduces modulo m after every step, so the numbers stay small and the work grows only with the bit length of e"},
                ],
                "answerId": "d",
                "explanation": (
                    "b^e itself would have more digits than atoms in the universe. Reducing after each squaring "
                    "and multiplication keeps every value below m², and a 3072-bit exponent needs about 3072 "
                    "squarings."
                ),
                "lessonId": "crypto-mathematics-2",
            },
            {
                "id": "crypto-mathematics-e3",
                "prompt": "About how many random 1024-bit integers must be tested, on average, to find a prime?",
                "options": [
                    {"id": "a", "text": "About 710, or about 355 if only odd numbers are tested"},
                    {"id": "b", "text": "About 2"},
                    {"id": "c", "text": "About 1024 × 1024"},
                    {"id": "d", "text": "About 2^512"},
                ],
                "answerId": "a",
                "explanation": (
                    "By the prime number theorem the density of primes near N is about 1 / ln N, and "
                    "ln(2^1024) ≈ 710. Skipping even numbers doubles the hit rate, which is why prime search is fast."
                ),
                "lessonId": "crypto-mathematics-3",
            },
            {
                "id": "crypto-mathematics-e4",
                "prompt": "For which value of a does an inverse modulo 26 exist?",
                "options": [
                    {"id": "a", "text": "13"},
                    {"id": "b", "text": "4"},
                    {"id": "c", "text": "15"},
                    {"id": "d", "text": "26"},
                ],
                "answerId": "c",
                "explanation": (
                    "gcd(15, 26) = 1, and 15 × 7 = 105 = 4 × 26 + 1, so 15⁻¹ ≡ 7. The numbers 13, 4 and 26 share "
                    "a factor 13 or 2 with 26, so they have no inverse."
                ),
                "lessonId": "crypto-mathematics-4",
            },
            {
                "id": "crypto-mathematics-e5",
                "prompt": "Why does the security of RSA depend on prime numbers?",
                "options": [
                    {"id": "a", "text": "Only prime numbers have modular inverses"},
                    {"id": "b", "text": "Multiplying two large primes is easy, but recovering them from the product has no known efficient classical algorithm"},
                    {"id": "c", "text": "Large primes cannot be written in binary"},
                    {"id": "d", "text": "Testing whether a large number is prime is impossible"},
                ],
                "answerId": "b",
                "explanation": (
                    "The RSA modulus n = p × q is public. Anyone who factors n can compute the private key, so "
                    "security rests on factoring being hard, while finding the primes in the first place is easy."
                ),
                "lessonId": "crypto-mathematics-3",
            },
        ],
    },
    "sources": [
        {"title": "V. Shoup, A Computational Introduction to Number Theory and Algebra (free edition)", "url": "https://shoup.net/ntb/"},
        {"title": "Handbook of Applied Cryptography, chapters 2 and 4", "url": "https://cacr.uwaterloo.ca/hac/"},
        {"title": "NIST FIPS 186-5: Digital Signature Standard (DSS), Appendix B.3 primality tests", "url": "https://csrc.nist.gov/pubs/fips/186-5/final"},
        {"title": "RFC 8017: PKCS #1: RSA Cryptography Specifications Version 2.2", "url": "https://www.rfc-editor.org/rfc/rfc8017"},
    ],
}

CLASSICAL = {
    "id": "crypto-classical-ciphers",
    "version": 1,
    "order": 3,
    "level": "beginner",
    "category": "classical",
    "title": "Classical Encryption Algorithms",
    "summary": (
        "Four classical ciphers taken apart: Caesar, affine, Vigenère and transposition. Encrypt and decrypt "
        "them by hand and in the lab, count their keys, and see exactly which weakness breaks each one."
    ),
    "difficulty": "Fundamental",
    "minutes": 75,
    "prerequisites": ["crypto-introduction"],
    "objectives": [
        "Encrypt and decrypt with the Caesar, affine, Vigenère, columnar and rail fence ciphers by hand",
        "Compute the key space of each cipher and explain why exhaustive search breaks Caesar and affine",
        "Explain why the affine multiplier must be coprime with 26 and decrypt with the modular inverse",
        "Distinguish substitution from transposition and recognize each one from ciphertext statistics",
    ],
    "lessons": [
        {
            "id": "crypto-classical-ciphers-1",
            "title": "The Caesar cipher",
            "paragraphs": [
                "The Caesar cipher replaces each letter with the letter a fixed number of places later in the "
                "alphabet, wrapping from Z back to A. Number the letters A = 0 to Z = 25; with the key k, "
                "encryption is c = (p + k) mod 26 and decryption is p = (c − k) mod 26. Suetonius reports that "
                "Julius Caesar used k = 3. In this course and in the lab, the Caesar, affine and Vigenère "
                "ciphers shift only the letters A–Z and a–z, keep each letter's case, and leave spaces, digits "
                "and punctuation unchanged. ROT13, the shift by 13, is its own inverse: shifting twice by 13 "
                "moves a letter 26 places, back to where it started.",
                "The Caesar cipher is a substitution cipher: each plaintext letter always becomes the same "
                "ciphertext letter. Its key space is tiny. There are only 26 shifts, and the shift 0 leaves the "
                "message unchanged, so an attacker simply tries all of them. This exhaustive search, also called "
                "a brute-force attack, needs no cleverness: decrypt with each shift and look for readable text. "
                "A computer does it in microseconds, and a person with pencil and paper finishes in minutes. "
                "Even one short word is usually enough, because only one shift turns it into a real word that "
                "fits the context.",
                "Two more weaknesses matter for the next courses. First, the cipher keeps the shape of the "
                "message: word lengths, spaces, punctuation and double letters all survive, and the letter "
                "frequencies are only shifted along the alphabet. The next course uses this to rank all 26 "
                "shifts automatically. Second, one known pair of plaintext and ciphertext letters reveals the "
                "key: if E encrypts to H, then k = 3. Modern ciphers are designed so that even billions of "
                "known pairs do not reveal the key. The Caesar cipher teaches the vocabulary of keys, key "
                "spaces and attacks, but it gives no security at all.",
            ],
            "example": (
                "E(x) = (x + 3) mod 26\n"
                "plain   ABCDEFGHIJKLMNOPQRSTUVWXYZ\n"
                "cipher  DEFGHIJKLMNOPQRSTUVWXYZABC\n"
                "ATTACK AT DAWN  →  DWWDFN DW GDZQ    (shift 3)\n"
                "Hello, World!   →  Uryyb, Jbeyq!     (ROT13; applying it again gives Hello, World!)\n"
                "Exhaustive search on GDZQ:\n"
                "  shift 1 FCYP   shift 2 EBXO   shift 3 DAWN ←   shift 4 CZVM   shift 5 BYUL   …"
            ),
            "pitfall": (
                "Believing that a secret shift, or two shifts applied one after the other, adds security. Two "
                "Caesar shifts are just one shift, and 26 keys are searched in an instant whether or not the "
                "method is hidden."
            ),
            "question": {
                "id": "crypto-classical-ciphers-1-q",
                "prompt": "A message was encrypted with an unknown Caesar shift. What is the most direct attack?",
                "options": [
                    {"id": "a", "text": "Try all 26 shifts and keep the one that gives readable text"},
                    {"id": "b", "text": "Factor the length of the ciphertext to find the key"},
                    {"id": "c", "text": "Wait for a second ciphertext encrypted with a different key"},
                    {"id": "d", "text": "Nothing works without the key, because the shift is secret"},
                ],
                "answerId": "a",
                "explanation": (
                    "With only 26 possible keys, exhaustive search is instant. Kerckhoffs's principle assumes "
                    "the method is known, so the key space is the whole defense, and 26 keys are far too few."
                ),
                "lessonId": "crypto-classical-ciphers-1",
            },
            "checks": [
                {"fn": "classical.caesar", "args": ["ATTACK AT DAWN", 3], "expect": "DWWDFN DW GDZQ"},
                {"fn": "classical.caesar", "args": ["Hello, World!", 13], "expect": "Uryyb, Jbeyq!"},
                {"fn": "classical.caesar", "args": ["Uryyb, Jbeyq!", 13], "expect": "Hello, World!"},
                {"fn": "classical.caesar", "args": ["GDZQ", 1, "decrypt"], "expect": "FCYP"},
                {"fn": "classical.caesar", "args": ["GDZQ", 2, "decrypt"], "expect": "EBXO"},
                {"fn": "classical.caesar", "args": ["GDZQ", 3, "decrypt"], "expect": "DAWN"},
                {"fn": "classical.caesar", "args": ["GDZQ", 4, "decrypt"], "expect": "CZVM"},
                {"fn": "classical.caesar", "args": ["GDZQ", 5, "decrypt"], "expect": "BYUL"},
            ],
        },
        {
            "id": "crypto-classical-ciphers-2",
            "title": "The affine cipher",
            "paragraphs": [
                "The affine cipher multiplies before it shifts: E(x) = (a·x + b) mod 26, with the letters "
                "numbered A = 0 to Z = 25. The offset b works like a Caesar shift, and the multiplier a "
                "stretches the alphabet. Decryption undoes both steps: D(y) = a⁻¹·(y − b) mod 26, where a⁻¹ is "
                "the modular inverse of a from the Mathematical Foundations course. With a = 5 and b = 8, the "
                "letter F (5) becomes (25 + 8) mod 26 = 7, which is H. The decryption multiplier is 5⁻¹ = 21, "
                "because 5 × 21 = 105 = 4 × 26 + 1.",
                "The multiplier must be coprime with 26, otherwise different letters encrypt to the same "
                "ciphertext letter and decryption becomes impossible. With a = 13, every even letter index maps "
                "to b and every odd one to b + 13, so the whole message collapses into two letters. Only 12 "
                "multipliers work: 1, 3, 5, 7, 9, 11, 15, 17, 19, 21, 23 and 25, the numbers below 26 with no "
                "factor 2 or 13. Combined with 26 offsets this gives 12 × 26 = 312 keys, and one of them "
                "(a = 1, b = 0) changes nothing. The lab refuses an invalid multiplier and lists the valid ones.",
                "312 keys are as easy to search as 26. Known plaintext is even faster, because two letter pairs "
                "give two equations in a and b. If A (0) encrypts to I (8), then b = 8. If F (5) encrypts to "
                "H (7), then 5a + 8 ≡ 7, so 5a ≡ 25 (mod 26) and a = 25 × 21 mod 26 = 5. Not every pair of "
                "equations has a unique solution: E (4) encrypting to C (2) gives 4a ≡ 20 (mod 26), which allows "
                "a = 5 and a = 18, and only 5 is a valid multiplier. The affine cipher is still a monoalphabetic "
                "substitution, so letter frequencies break it as well.",
            ],
            "example": (
                "E(x) = (5x + 8) mod 26     D(y) = 21 × (y − 8) mod 26, because 5⁻¹ ≡ 21 (mod 26)\n"
                "A  0 → 8 = I        F  5 → 33 mod 26 = 7 = H     I  8 → 48 mod 26 = 22 = W\n"
                "N 13 → 73 mod 26 = 21 = V     E  4 → 28 mod 26 = 2 = C\n"
                "AFFINE CIPHER    →  IHHWVC SWFRCP\n"
                "IHHWVC SWFRCP    →  AFFINE CIPHER   (decrypt)\n"
                "Attack at dawn!  →  Izzisg iz xiov!\n"
                "Valid a: 1 3 5 7 9 11 15 17 19 21 23 25   →   12 × 26 = 312 keys"
            ),
            "pitfall": (
                "Choosing a multiplier that shares a factor with 26, such as any even number or 13. The mapping "
                "is then not one-to-one: different letters collide and the message cannot be decrypted."
            ),
            "question": {
                "id": "crypto-classical-ciphers-2-q",
                "prompt": "Why is the multiplier a = 13 not allowed in the affine cipher?",
                "options": [
                    {"id": "a", "text": "Because 13 is a prime number"},
                    {"id": "b", "text": "Because 13 is exactly half of 26, so the offset b cancels out"},
                    {"id": "c", "text": "Because gcd(13, 26) = 13, so 13·x mod 26 takes only the values 0 and 13 and different letters collide"},
                    {"id": "d", "text": "Because the multiplier must be an even number"},
                ],
                "answerId": "c",
                "explanation": (
                    "Decryption needs a⁻¹ mod 26, which exists only when gcd(a, 26) = 1. With a = 13 all "
                    "even-indexed letters encrypt to b and all odd ones to b + 13, so the message is lost."
                ),
                "lessonId": "crypto-classical-ciphers-2",
            },
            "checks": [
                {"fn": "classical.affine", "args": ["AFFINE CIPHER", 5, 8], "expect": "IHHWVC SWFRCP"},
                {"fn": "classical.affine", "args": ["IHHWVC SWFRCP", 5, 8, "decrypt"], "expect": "AFFINE CIPHER"},
                {"fn": "classical.affine", "args": ["Attack at dawn!", 5, 8], "expect": "Izzisg iz xiov!"},
                {"fn": "math.modInverse", "args": ["5", "26"], "expect": "21"},
            ],
        },
        {
            "id": "crypto-classical-ciphers-3",
            "title": "The Vigenère cipher",
            "paragraphs": [
                "The Vigenère cipher uses a keyword to change the Caesar shift from letter to letter. Each key "
                "letter gives a shift (A = 0, B = 1, …, Z = 25), and the key repeats as often as needed: "
                "cᵢ = (pᵢ + kᵢ mod L) mod 26, where L is the key length. This makes it polyalphabetic: the same "
                "plaintext letter can encrypt to different ciphertext letters. In ATTACK AT DAWN with the key "
                "LEMON, the first A becomes L and the second A becomes O. In the lab the key uses only its "
                "letters and ignores case, and it advances only on letters, so spaces and punctuation do not "
                "use up key letters.",
                "Polyalphabetic encryption flattens the letter histogram. E no longer dominates, because each E "
                "is shifted by whichever key letter it meets. For this reason the cipher was long considered "
                "strong, and a key of L letters has 26^L possible values, 11,881,376 for five letters. Its "
                "weakness is the repetition. Letters that are L positions apart are shifted by the same key "
                "letter, so the ciphertext is really L interleaved Caesar ciphers. Once L is known, each of "
                "these columns falls to frequency analysis, and a keyword taken from a dictionary can often be "
                "guessed outright.",
                "Two classic methods find L. Kasiski's examination looks for repeated fragments of ciphertext: "
                "when a repeated plaintext word meets the key at the same offset, it produces the same "
                "ciphertext, and the distance between the repeats is a multiple of L. The index of coincidence, "
                "covered in the next course, measures how uneven the letter counts of each column are. If the "
                "key is truly random, as long as the message and never reused, the Vigenère cipher becomes the "
                "one-time pad, which has perfect secrecy. Every step away from that ideal, such as a short, "
                "reused or guessable key, opens a statistical attack.",
            ],
            "example": (
                "plaintext    A  T  T  A  C  K     A  T     D  A  W  N\n"
                "key          L  E  M  O  N  L     E  M     O  N  L  E\n"
                "shift       11  4 12 14 13 11     4 12    14 13 11  4\n"
                "ciphertext   L  X  F  O  P  V     E  F     R  N  H  R\n"
                "ATTACK AT DAWN → LXFOPV EF RNHR      Attack at dawn! → Lxfopv ef rnhr!\n"
                "decrypt LXFOPV EF RNHR with LEMON → ATTACK AT DAWN\n"
                "\n"
                "Kasiski: THE SUN AND THE MOON with the key KEY → DLC CYL KRB DLC WSMX\n"
                "DLC repeats 9 letters apart, so the key length divides 9: 1, 3 or 9"
            ),
            "pitfall": (
                "Letting spaces and punctuation consume key letters in one program but not in another. Both "
                "sides must follow the same rule, or decryption drifts out of step after the first space; the "
                "lab advances the key on letters only."
            ),
            "question": {
                "id": "crypto-classical-ciphers-3-q",
                "prompt": "In a Vigenère ciphertext the fragment QXV appears twice, 12 letters apart. What does Kasiski's method suggest?",
                "options": [
                    {"id": "a", "text": "The keyword is QXV"},
                    {"id": "b", "text": "The key length is exactly 12"},
                    {"id": "c", "text": "The plaintext contains no repeated words"},
                    {"id": "d", "text": "The key length probably divides 12, so it is one of 1, 2, 3, 4, 6 or 12"},
                ],
                "answerId": "d",
                "explanation": (
                    "A repeated plaintext fragment gives the same ciphertext only when it meets the key at the "
                    "same offset, which happens when the distance is a multiple of the key length. Several "
                    "repeats narrow the candidates further."
                ),
                "lessonId": "crypto-classical-ciphers-3",
            },
            "checks": [
                {"fn": "classical.vigenere", "args": ["ATTACK AT DAWN", "LEMON"], "expect": "LXFOPV EF RNHR"},
                {"fn": "classical.vigenere", "args": ["Attack at dawn!", "LEMON"], "expect": "Lxfopv ef rnhr!"},
                {"fn": "classical.vigenere", "args": ["LXFOPV EF RNHR", "LEMON", "decrypt"], "expect": "ATTACK AT DAWN"},
                {"fn": "classical.vigenere", "args": ["THE SUN AND THE MOON", "KEY"], "expect": "DLC CYL KRB DLC WSMX"},
            ],
        },
        {
            "id": "crypto-classical-ciphers-4",
            "title": "Transposition ciphers",
            "paragraphs": [
                "A transposition cipher keeps every letter and changes only the order. In the columnar "
                "transposition of this course, the letters (uppercased, everything else removed) are written "
                "row by row under a keyword, the last row is padded with X, and the columns are read out in the "
                "alphabetical order of the key letters, with equal letters taken from left to right. With the "
                "key ZEBRAS, the column under A is read first and the column under Z last. Decryption reverses "
                "the steps: the column lengths follow from the message length, the columns are filled in key "
                "order, and the rows are read back.",
                "The rail fence cipher writes the letters in a zigzag over a number of rails and reads the "
                "rails from top to bottom. With 3 rails the pattern repeats every 4 letters, and the only key is "
                "the number of rails, which can be searched by hand. Columnar keys are more numerous, with k! "
                "column orders for k columns (720 for six), but a cryptanalyst attacks the structure instead. "
                "After guessing the number of columns, the analyst cuts the ciphertext into columns and slides "
                "them against each other until common letter pairs such as TH and HE line up. This method is "
                "called anagramming.",
                "Transposition has a fingerprint. Because the letters are unchanged, the ciphertext has exactly "
                "the letter frequencies of the plaintext, so E, T and A stay the most common letters of an "
                "English message. Substitution keeps the pattern but changes the letters; transposition keeps "
                "the letters but changes the pattern. Combining them is stronger than either, which is why field "
                "ciphers such as double transposition were still used in the 20th century. Claude Shannon "
                "described the two effects in 1949 as confusion and diffusion, and modern block ciphers such as "
                "AES repeat many rounds of substitution and permutation. Classical ciphers remain toys: none of "
                "them resists a computer.",
            ],
            "example": (
                "Columnar, key ZEBRAS: write row by row, read columns in the order A B E R S Z\n"
                "  Z E B R A S\n"
                "  W E A R E D\n"
                "  I S C O V E\n"
                "  R E D F L E\n"
                "  E A T O N C\n"
                "  E X X X X X      last row padded with X\n"
                "  A: EVLNX  B: ACDTX  E: ESEAX  R: ROFOX  S: DEECX  Z: WIREE\n"
                "  WE ARE DISCOVERED FLEE AT ONCE → EVLNXACDTXESEAXROFOXDEECXWIREE\n"
                "\n"
                "Rail fence, 3 rails:\n"
                "  W . . . E . . . C . . . R . . . L . . . T . . . E\n"
                "  . E . R . D . S . O . E . E . F . E . A . O . C .\n"
                "  . . A . . . I . . . V . . . D . . . E . . . N . .\n"
                "  → WECRLTEERDSOEEFEAOCAIVDEN, and decryption gives back WEAREDISCOVEREDFLEEATONCE"
            ),
            "pitfall": (
                "Forgetting that transposition leaves letter frequencies untouched. A ciphertext whose histogram "
                "looks exactly like English is almost certainly a transposition, so the analyst can go straight "
                "to anagramming."
            ),
            "question": {
                "id": "crypto-classical-ciphers-4-q",
                "prompt": (
                    "A ciphertext's letter histogram matches ordinary English almost exactly, with E, T and A "
                    "the most common letters. Which kind of cipher was most likely used?"
                ),
                "options": [
                    {"id": "a", "text": "A Caesar cipher with shift 3"},
                    {"id": "b", "text": "A transposition cipher"},
                    {"id": "c", "text": "A Vigenère cipher with a long key"},
                    {"id": "d", "text": "An affine cipher with a = 5"},
                ],
                "answerId": "b",
                "explanation": (
                    "Transposition only moves letters, so their counts do not change. A Caesar or affine cipher "
                    "would move the peaks to other letters, and a Vigenère cipher would flatten them."
                ),
                "lessonId": "crypto-classical-ciphers-4",
            },
            "checks": [
                {"fn": "classical.columnar", "args": ["WE ARE DISCOVERED FLEE AT ONCE", "ZEBRAS"], "expect": "EVLNXACDTXESEAXROFOXDEECXWIREE"},
                {"fn": "classical.railFence", "args": ["WE ARE DISCOVERED FLEE AT ONCE", 3], "expect": "WECRLTEERDSOEEFEAOCAIVDEN"},
                {"fn": "classical.railFence", "args": ["WECRLTEERDSOEEFEAOCAIVDEN", 3, "decrypt"], "expect": "WEAREDISCOVEREDFLEEATONCE"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Affine cipher",
            "equation": "E(x) = (a·x + b) mod 26,   D(y) = a⁻¹·(y − b) mod 26",
            "symbols": "x, y: letter indices (A = 0 … Z = 25); a: multiplier with gcd(a, 26) = 1; b: offset; a⁻¹: inverse of a modulo 26",
            "assumptions": "The Caesar cipher is the special case a = 1. 12 valid multipliers × 26 offsets = 312 keys.",
            "example": "a = 5, b = 8, x = F = 5: (25 + 8) mod 26 = 7 = H;  D(7) = 21 × (7 − 8) mod 26 = −21 mod 26 = 5 = F",
        },
        {
            "title": "Vigenère cipher",
            "equation": "cᵢ = (pᵢ + kᵢ mod L) mod 26,   pᵢ = (cᵢ − kᵢ mod L) mod 26",
            "symbols": "pᵢ, cᵢ: the i-th plaintext and ciphertext letters, counting letters only; kⱼ: shift of key letter j; L: key length",
            "assumptions": "The key repeats every L letters, so letters L apart share one shift. A key of L letters gives 26^L keys.",
            "example": "p₀ = A = 0, k₀ = L = 11: c₀ = 11 = L;  p₁ = T = 19, k₁ = E = 4: c₁ = 23 = X",
        },
        {
            "title": "Key spaces of classical ciphers",
            "equation": "Caesar 26;  affine 12 × 26 = 312;  Vigenère 26^L;  columnar k!;  simple substitution 26!",
            "symbols": "L: Vigenère key length; k: number of columns",
            "assumptions": "The key space only limits exhaustive search; letter statistics break all of these ciphers much faster.",
            "example": "26^5 = 11,881,376;  6! = 720;  26! = 403,291,461,126,605,635,584,000,000 ≈ 2^88",
        },
    ],
    "lab": {
        "tool": "ciphers",
        "preset": {
            "algorithm": "caesar", "mode": "encrypt", "text": "Attack at dawn!", "shift": 3, "a": 5, "b": 8,
            "key": "LEMON", "columnKey": "ZEBRA", "rails": 3,
        },
        "title": "Classical cipher playground",
        "brief": (
            "Encrypt and decrypt one message with the Caesar, affine, Vigenère, columnar and rail fence "
            "ciphers. Change the keys, step through single characters, compare all outputs side by side, and "
            "sort the ciphers into those that change letters and those that only move them."
        ),
    },
    "steps": [
        "With the preset, **Algorithm** is Caesar, **Mode** is encrypt, **Text** is Attack at dawn! and "
        "**Shift** is 3. Press **Run**, read the plain/cipher alphabet, then press **Step** to follow one "
        "character at a time.",
        "Set **Mode** to decrypt, replace the **Text** with Dwwdfn dw gdzq! and press **Run** to recover the "
        "message. Then set **Mode** back to encrypt and the **Text** back to Attack at dawn!.",
        "Choose affine in **Algorithm**, keep **Multiplier a** 5 and **Offset b** 8, and press **Run** to get "
        "Izzisg iz xiov!. Set **Multiplier a** to 13 and press **Run**: the tool refuses and lists the 12 "
        "valid multipliers.",
        "Set **Multiplier a** back to 5, choose Vigenère with **Keyword** LEMON and press **Run** to get Lxfopv "
        "ef rnhr!. Read the per-letter shifts and check that the spaces and the ! use no key letters.",
        "Choose columnar with **Column key** ZEBRA and press **Run**, then rail fence with **Rails** 3. The "
        "outputs CAXTTXTANADXAKW and ACDTAKTANTAW keep the letters but change their order, in uppercase "
        "without spaces.",
        "Press **Compare all algorithms** to see the five outputs side by side, and sort them into "
        "substitutions (the letters change) and transpositions (the positions change).",
    ],
    "expected": (
        "With the preset, the Caesar cipher with shift 3 turns Attack at dawn! into Dwwdfn dw gdzq!. The "
        "alphabet maps A→D, B→E, …, W→Z, X→A, Y→B, Z→C; each letter keeps its case, and the spaces and the ! "
        "pass through unchanged."
    ),
    "challenge": {
        "task": (
            "Build a complete classical cipher toolkit in a language of your choice, for teaching use only. It "
            "must encrypt and decrypt with the Caesar, affine, Vigenère and columnar transposition ciphers "
            "(rail fence optional), following exactly the rules of this course. To prove that it works, "
            "decrypt this message from the fictional Ember Valley Archive. It was made by Vigenère encryption "
            "with the keyword BELLASO, followed by columnar transposition with the column key SECRET: "
            "PWFSFTDLVVKIYJEMYVIFWVESDHATUALYEPWQEWPIFA"
        ),
        "acceptance": [
            "Each cipher encrypts and decrypts; the substitutions keep case and non-letters, and the columnar cipher keeps only the uppercased letters, padded with X.",
            "Round-trip tests pass for all 26 Caesar shifts, all 312 affine keys, and random Vigenère keywords and column keys, on text with mixed case and punctuation.",
            "The lesson examples reproduce exactly, for example ATTACK AT DAWN with LEMON gives LXFOPV EF RNHR, and WE ARE DISCOVERED FLEE AT ONCE with ZEBRAS gives EVLNXACDTXESEAXROFOXDEECXWIREE.",
            "Invalid keys are rejected with a clear message: an affine multiplier with gcd(a, 26) ≠ 1, a keyword without letters, a column key shorter than two letters.",
            "The archive message is decrypted in the right order (undo the transposition first, then the Vigenère cipher), and a README names the attack that breaks each cipher.",
        ],
        "check": {
            "type": "text",
            "answer": "THE KEY MUST BE THE ONLY SECRET IN THE ENTIRE SYSTEM",
            "normalize": "letters",
            "hint": "Undo the columnar transposition with SECRET first, then the Vigenère cipher with BELLASO. Spaces do not matter.",
        },
    },
    "practice": [
        {
            "id": "crypto-classical-ciphers-p1",
            "prompt": "With the affine key a = 5, b = 8, which letter does C (index 2) encrypt to?",
            "options": [
                {"id": "a", "text": "K"},
                {"id": "b", "text": "S"},
                {"id": "c", "text": "N"},
                {"id": "d", "text": "Q"},
            ],
            "answerId": "b",
            "explanation": (
                "(5 × 2 + 8) mod 26 = 18, and index 18 is S. Decryption confirms it: 21 × (18 − 8) = 210 = "
                "8 × 26 + 2, which is C again."
            ),
            "lessonId": "crypto-classical-ciphers-2",
        },
        {
            "id": "crypto-classical-ciphers-p2",
            "prompt": "How many keys does a Vigenère cipher with a 5-letter keyword have, and why is that number misleading?",
            "options": [
                {"id": "a", "text": "26 × 5 = 130, which is small enough to search by hand"},
                {"id": "b", "text": "5! = 120, because only the order of the key letters matters"},
                {"id": "c", "text": "26, because the keyword is really one Caesar shift"},
                {"id": "d", "text": "26^5 = 11,881,376, but the key length is found statistically and each column then falls separately"},
            ],
            "answerId": "d",
            "explanation": (
                "The attacker never searches the whole key space. Once L = 5 is known, five independent Caesar "
                "problems remain, 5 × 26 = 130 trials instead of millions."
            ),
            "lessonId": "crypto-classical-ciphers-3",
        },
        {
            "id": "crypto-classical-ciphers-p3",
            "prompt": "Why does applying ROT13 twice return the original text?",
            "options": [
                {"id": "a", "text": "ROT13 uses a different key for the second pass"},
                {"id": "b", "text": "ROT13 only changes the vowels"},
                {"id": "c", "text": "Two shifts of 13 add up to 26, a full turn of the alphabet"},
                {"id": "d", "text": "ROT13 is a transposition cipher"},
            ],
            "answerId": "c",
            "explanation": (
                "(x + 13 + 13) mod 26 = x for every letter index x. Any Caesar shift k is undone by 26 − k, "
                "and 13 is the only nonzero shift that is its own inverse."
            ),
            "lessonId": "crypto-classical-ciphers-1",
        },
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            {
                "id": "crypto-classical-ciphers-e1",
                "prompt": "With the column key ZEBRAS, which column is read first?",
                "options": [
                    {"id": "a", "text": "The column under A, because columns are read in the alphabetical order of the key letters"},
                    {"id": "b", "text": "The column under Z, because Z is the first letter of the key"},
                    {"id": "c", "text": "The column under S, because S is the last letter of the key"},
                    {"id": "d", "text": "None: the grid is read row by row"},
                ],
                "answerId": "a",
                "explanation": (
                    "The read order is the alphabetical order of the key letters: A, B, E, R, S, Z. For WE ARE "
                    "DISCOVERED FLEE AT ONCE the A column holds EVLNX, so the ciphertext starts with EVLNX."
                ),
                "lessonId": "crypto-classical-ciphers-4",
            },
            {
                "id": "crypto-classical-ciphers-e2",
                "prompt": "An attacker knows that A encrypts to I and F encrypts to H under an affine cipher. What is the key?",
                "options": [
                    {"id": "a", "text": "a = 3, b = 8"},
                    {"id": "b", "text": "a = 5, b = 2"},
                    {"id": "c", "text": "a = 5, b = 8"},
                    {"id": "d", "text": "a = 21, b = 8"},
                ],
                "answerId": "c",
                "explanation": (
                    "A = 0 gives b = 8. F = 5 gives 5a + 8 ≡ 7, so 5a ≡ 25 (mod 26) and a = 25 × 21 mod 26 = 5. "
                    "Two known letter pairs are enough to break the cipher."
                ),
                "lessonId": "crypto-classical-ciphers-2",
            },
            {
                "id": "crypto-classical-ciphers-e3",
                "prompt": "What turns the Vigenère cipher into the one-time pad?",
                "options": [
                    {"id": "a", "text": "A keyword that is a long English sentence"},
                    {"id": "b", "text": "Encrypting the message twice with the same keyword"},
                    {"id": "c", "text": "Using only uppercase letters"},
                    {"id": "d", "text": "A truly random key that is as long as the message and never reused"},
                ],
                "answerId": "d",
                "explanation": (
                    "With a random key as long as the message, every plaintext of that length is equally likely: "
                    "Shannon's perfect secrecy. Any repetition or structure in the key brings back the "
                    "statistical attacks; an English sentence as key is attackable through its own statistics."
                ),
                "lessonId": "crypto-classical-ciphers-3",
            },
            {
                "id": "crypto-classical-ciphers-e4",
                "prompt": "Under a Caesar cipher, one known plaintext–ciphertext pair is E → K. What does it reveal?",
                "options": [
                    {"id": "a", "text": "Nothing, because at least 26 pairs are needed"},
                    {"id": "b", "text": "The whole key: the shift is 6"},
                    {"id": "c", "text": "Only that the key is an even number"},
                    {"id": "d", "text": "Only how the letter E is encrypted"},
                ],
                "answerId": "b",
                "explanation": (
                    "E = 4 and K = 10, so k = 10 − 4 = 6. One pair fixes the key completely, which is why modern "
                    "ciphers must resist known-plaintext attacks."
                ),
                "lessonId": "crypto-classical-ciphers-1",
            },
            {
                "id": "crypto-classical-ciphers-e5",
                "prompt": "Why do modern block ciphers such as AES repeat rounds of substitution and permutation?",
                "options": [
                    {"id": "a", "text": "Substitution alone leaks letter patterns and transposition alone leaks frequencies; layered over many rounds they hide both"},
                    {"id": "b", "text": "Repeating rounds makes the key shorter"},
                    {"id": "c", "text": "Permutation lets the receiver read the message without a key"},
                    {"id": "d", "text": "One round of substitution is already secure, and the extra rounds only add speed"},
                ],
                "answerId": "a",
                "explanation": (
                    "Each classical building block fails on its own. Iterating substitution (confusion) and "
                    "permutation (diffusion) spreads every key and plaintext bit over the whole block, the design "
                    "principle Shannon described in 1949."
                ),
                "lessonId": "crypto-classical-ciphers-4",
            },
        ],
    },
    "sources": [
        {"title": "Handbook of Applied Cryptography, chapter 7 (§7.3, classical ciphers)", "url": "https://cacr.uwaterloo.ca/hac/"},
        {"title": "C. E. Shannon, Communication Theory of Secrecy Systems (Bell System Technical Journal, 1949)", "url": "https://doi.org/10.1002/j.1538-7305.1949.tb00928.x"},
        {"title": "NIST FIPS 197: Advanced Encryption Standard (AES)", "url": "https://csrc.nist.gov/pubs/fips/197/final"},
    ],
}

# Course 4 challenge: a simple substitution (key fixed by this content) that keeps spaces and punctuation.
CHALLENGE_CIPHERTEXT = (
    "IWK ZGN GUQWIWZYJK ZO QYGG UJGBON WBJ OZI QYUNKN B JWUL EZS VBOX XKBSJ, RYI IWK PKKLKS JIUGG "
    "AGUVRJ IWK JIBUSJ KHKSX KHKOUOQ IZ TUON IWK AGZAP, AGKBO IWK QSKBI GKOJ BON TSUIK B JWZSI OZIK "
    "UO IWK GZQRZZP. VZJI OZIKJ NKJASURK IWK TKBIWKS, IWK RUSNJ BON IWK RZBIJ IWBI LBJJ UO IWK "
    "NUJIBOAK. ZOK OZIK UJ NUEEKSKOI. UI JBXJ IWBI IWK PKX IZ IWK GZTKS NZZS UJ WUNNKO YONKS IWK "
    "IWUSN JIKL, BON IWBI ZOGX B LBIUKOI SKBNKS TUGG KHKS EUON UI."
)
CHALLENGE_PLAINTEXT = (
    "THE OLD LIGHTHOUSE ON GULL ISLAND HAS NOT GUIDED A SHIP FOR MANY YEARS, BUT THE KEEPER STILL "
    "CLIMBS THE STAIRS EVERY EVENING TO WIND THE CLOCK, CLEAN THE GREAT LENS AND WRITE A SHORT NOTE "
    "IN THE LOGBOOK. MOST NOTES DESCRIBE THE WEATHER, THE BIRDS AND THE BOATS THAT PASS IN THE "
    "DISTANCE. ONE NOTE IS DIFFERENT. IT SAYS THAT THE KEY TO THE LOWER DOOR IS HIDDEN UNDER THE "
    "THIRD STEP, AND THAT ONLY A PATIENT READER WILL EVER FIND IT."
)

CRYPTANALYSIS = {
    "id": "crypto-cryptanalysis-basics",
    "version": 1,
    "order": 4,
    "level": "beginner",
    "category": "cryptanalysis",
    "title": "Frequency Analysis and Cryptanalysis Fundamentals",
    "summary": (
        "Break classical ciphers with statistics: letter frequencies, chi-squared, the index of coincidence "
        "and n-grams. Then use known and chosen plaintext, and see the limits that led to modern cryptography."
    ),
    "difficulty": "Fundamental",
    "minutes": 90,
    "prerequisites": ["crypto-classical-ciphers"],
    "objectives": [
        "Rank Caesar shifts with chi-squared and solve a substitution cipher from frequencies and n-grams",
        "Compute the index of coincidence and use it to tell monoalphabetic from polyalphabetic ciphers",
        "Recover classical keys from known plaintext and from chosen plaintext",
        "Explain why modern ciphers must resist known- and chosen-plaintext attacks and need a fresh nonce per message",
    ],
    "lessons": [
        {
            "id": "crypto-cryptanalysis-basics-1",
            "title": "Letter frequency analysis",
            "paragraphs": [
                "Letters in a language occur with stable frequencies. In English text E makes up about 12.7% of "
                "the letters, T about 9.1% and A about 8.2%, while J, Q, X and Z are each below 0.2% (Lewand's "
                "table, which the lab also uses). A monoalphabetic substitution, such as the Caesar cipher, the "
                "affine cipher or any scrambled alphabet, renames the letters but cannot change how often each "
                "one occurs. Counting the ciphertext letters and comparing the histogram with English therefore "
                "exposes the mapping. The scholar al-Kindi described this method in the 9th century, and it ended "
                "the time when simple substitution could protect secrets.",
                "For a Caesar cipher the comparison can be automated with the chi-squared statistic, "
                "χ² = Σ (O − E)² / E over the 26 letters. O is the observed count of a letter and E is the count "
                "expected in English: its frequency times the number of letters. Decrypt with every shift, "
                "compute χ² for each candidate, and keep the lowest score. This is more reliable than the rule "
                "'the most common letter is E'. In a short or unusual text E may not be the top letter, but the "
                "whole histogram still fits English best at the right shift, as the example shows.",
                "A general substitution has 26! ≈ 4 × 10^26 keys, far too many to try, yet frequency analysis "
                "solves it by hand. Frequency ranks give a first guess for the commonest letters. Patterns then "
                "confirm or correct it: one-letter words are A or I, the commonest three-letter word is usually "
                "THE, and double letters are often LL, EE, SS or OO. The ranks of rarer letters are unreliable in "
                "short texts, so analysts fix the confident letters first and let the partial words suggest the "
                "rest. A few hundred letters are usually enough; without word spaces the work is harder but still "
                "routine.",
            ],
            "example": (
                "Ciphertext (Caesar, unknown shift): DBECD DRO GRYVO RSCDYQBKW, XYD YXO VODDOB   (34 letters)\n"
                "Rule 'the commonest letter is E': D occurs 7 times, so the shift would be D − E = 25\n"
                "  shift 25 → ECFDE ESP HSZWP STDEZRCLX, YZE ZYP WPEEPC        wrong\n"
                "Chi-squared of every decryption against English, lowest first:\n"
                "  shift 10    15.0   TRUST THE WHOLE HISTOGRAM, NOT ONE LETTER\n"
                "  shift 21    83.9   IGJHI IWT LWDAT WXHIDVGPB, CDI DCT ATIITG\n"
                "  shift 16   103.1   NLOMN NBY QBIFY BCMNIALUG, HIN IHY FYNNYL\n"
                "The plaintext has 7 T and only 5 E, which is why the simple rule failed."
            ),
            "pitfall": (
                "Trusting the rule 'the most common letter is E' on short texts. Score the whole histogram, for "
                "example with chi-squared, and check that the candidate plaintext reads as language."
            ),
            "question": {
                "id": "crypto-cryptanalysis-basics-1-q",
                "prompt": (
                    "A 34-letter Caesar ciphertext has D as its most common letter, but assuming that D stands for "
                    "E gives unreadable text. What should the analyst do?"
                ),
                "options": [
                    {"id": "a", "text": "Conclude that the text cannot be a Caesar cipher"},
                    {"id": "b", "text": "Score all 26 shifts with chi-squared against English and take the lowest score"},
                    {"id": "c", "text": "Assume that D stands for A instead and stop there"},
                    {"id": "d", "text": "Collect at least 1,000 letters before trying anything"},
                ],
                "answerId": "b",
                "explanation": (
                    "In a short text the commonest letter is often not E (here it is T). Chi-squared compares the "
                    "whole histogram with English, so the right shift wins even when the top letter misleads."
                ),
                "lessonId": "crypto-cryptanalysis-basics-1",
            },
            "checks": [
                {"fn": "classical.caesar", "args": ["TRUST THE WHOLE HISTOGRAM, NOT ONE LETTER", 10], "expect": "DBECD DRO GRYVO RSCDYQBKW, XYD YXO VODDOB"},
                {"fn": "classical.caesar", "args": ["DBECD DRO GRYVO RSCDYQBKW, XYD YXO VODDOB", 25, "decrypt"], "expect": "ECFDE ESP HSZWP STDEZRCLX, YZE ZYP WPEEPC"},
                {"fn": "classical.caesar", "args": ["DBECD DRO GRYVO RSCDYQBKW, XYD YXO VODDOB", 10, "decrypt"], "expect": "TRUST THE WHOLE HISTOGRAM, NOT ONE LETTER"},
                {"fn": "classical.caesar", "args": ["DBECD DRO GRYVO RSCDYQBKW, XYD YXO VODDOB", 21, "decrypt"], "expect": "IGJHI IWT LWDAT WXHIDVGPB, CDI DCT ATIITG"},
            ],
        },
        {
            "id": "crypto-cryptanalysis-basics-2",
            "title": "Statistical properties of language",
            "paragraphs": [
                "Language is redundant. If every letter were equally likely and independent, each one would carry "
                "log2(26) ≈ 4.70 bits, but English carries much less: in 1951 Claude Shannon estimated roughly one "
                "bit per letter, from experiments in which people predicted the next letter of a text. The "
                "difference, the redundancy, lets a reader recognize a correct decryption, and statistical "
                "attacks exploit it. It also gives the unicity distance: with a common estimate of 3.2 bits of "
                "redundancy per letter, a simple substitution key of log2(26!) ≈ 88.4 bits is fixed, in "
                "principle, by about 28 letters of ciphertext.",
                "The index of coincidence (IoC), introduced by William Friedman in the 1920s, is the probability "
                "that two letters picked at random from a text are equal: IoC = Σ nᵢ(nᵢ − 1) / (N(N − 1)). English "
                "text scores about 0.066, while uniformly random letters score 1/26 ≈ 0.038. Monoalphabetic "
                "substitution and transposition only rename or move letters, so they keep the IoC of the "
                "plaintext. A polyalphabetic cipher such as Vigenère mixes several alphabets and pushes the IoC "
                "toward 0.038. One number therefore tells the analyst which family of cipher to attack.",
                "The IoC also finds the Vigenère key length. For each candidate length L, split the ciphertext "
                "into L columns and average their IoC. At the true length every column is a single Caesar cipher, "
                "so the average jumps to near 0.066. Multiples of the true length score high as well, so the "
                "smallest high value wins, and each column is then solved with chi-squared. N-grams carry even "
                "more structure: TH, HE, IN and ER are the commonest English bigrams, and THE and AND the "
                "commonest trigrams. Automated solvers score candidate plaintexts with n-gram statistics and "
                "improve a key step by step.",
            ],
            "example": (
                "IoC = Σ nᵢ(nᵢ − 1) / (N(N − 1))\n"
                "BANANA: A = 3, N = 2, B = 1, 6 letters → (3·2 + 2·1 + 1·0) / (6·5) = 8/30 ≈ 0.267\n"
                "English text ≈ 0.066        uniformly random letters = 1/26 ≈ 0.038\n"
                "Lab challenge ciphertext (substitution, 341 letters)    0.073   monoalphabetic\n"
                "Same plaintext, Vigenère with the key LEMON            0.043   polyalphabetic\n"
                "Average column IoC of that Vigenère text by key length:\n"
                "  1: 0.043   2: 0.044   3: 0.045   4: 0.046   5: 0.076   6: 0.044   …   10: 0.078\n"
                "  → key length 5 (10 is a multiple); chi-squared on each column then gives LEMON\n"
                "Redundancy: 4.70 bits per letter possible; unicity distance of substitution ≈ 88.4 / 3.2 ≈ 28 letters"
            ),
            "pitfall": (
                "Taking a high average column IoC at a multiple of the key length for the key length itself. "
                "Lengths 5 and 10 both score high for a 5-letter key; choose the smallest length that scores "
                "near English."
            ),
            "question": {
                "id": "crypto-cryptanalysis-basics-2-q",
                "prompt": "The index of coincidence of a long ciphertext is 0.067. What does that suggest?",
                "options": [
                    {"id": "a", "text": "A monoalphabetic cipher or a transposition, because the letter statistics of English are intact"},
                    {"id": "b", "text": "A Vigenère cipher with a long key"},
                    {"id": "c", "text": "A one-time pad"},
                    {"id": "d", "text": "Random letters with no structure"},
                ],
                "answerId": "a",
                "explanation": (
                    "0.067 is the English value. Substitution and transposition leave the IoC unchanged; a "
                    "polyalphabetic cipher would push it toward 0.038, and one-time pad output sits at about 0.038."
                ),
                "lessonId": "crypto-cryptanalysis-basics-2",
            },
            "checks": [
                {"fn": "entropy.uniform", "args": [26, 1], "expect": "4.70"},
            ],
        },
        {
            "id": "crypto-cryptanalysis-basics-3",
            "title": "Known-plaintext attacks",
            "paragraphs": [
                "In a known-plaintext attack the attacker has some plaintext together with its ciphertext and "
                "wants the key or the rest of the traffic. This is far more realistic than it sounds, because "
                "messages have predictable parts: greetings, headers, signatures, file formats and protocol "
                "fields. Codebreakers call a guessed piece of plaintext a crib. During the Second World War, "
                "routine messages such as weather reports gave cryptanalysts cribs against Enigma, and today "
                "many file formats begin with fixed bytes that serve the same purpose.",
                "Classical ciphers collapse under known plaintext. One letter pair gives a Caesar key, and two "
                "pairs give an affine key by solving two equations modulo 26. For the Vigenère cipher each known "
                "letter gives one key letter, k = (c − p) mod 26, so a crib as long as the key reveals all of it, "
                "and the repetition shows the period. For a simple substitution each known pair fixes one entry "
                "of the key alphabet, and the partial plaintext that appears suggests further letters. The "
                "example recovers a Vigenère key from an eight-letter header.",
                "Stream ciphers and the one-time pad are just as exposed when they are misused. A stream cipher "
                "encrypts with c = p ⊕ keystream, so known plaintext gives the keystream directly: keystream = "
                "c ⊕ p. If that keystream is ever used again, every other message encrypted with it can be read, "
                "which is why a nonce must never repeat under the same key. Modern block ciphers such as AES are "
                "designed so that even billions of known plaintext–ciphertext pairs do not reveal the key. "
                "Resisting known-plaintext attacks is a minimum requirement for any cipher today.",
            ],
            "example": (
                "Intercepted (Vigenère, unknown key): ZHZQAVUT RSFZCEJ NCEKAP BH GPEI GCLY\n"
                "Every message of this fictional shipping company starts with SHIPMENT (the crib)\n"
                "k = (c − p) mod 26:  Z−S = 7 H   H−H = 0 A   Z−I = 17 R   Q−P = 1 B\n"
                "                     A−M = 14 O  V−E = 17 R  U−N = 7 H    T−T = 0 A\n"
                "Key stream HARBORHA → the period is 6 and the key is HARBOR\n"
                "Decrypting ZHZQAVUT with SHIPMENT as the key gives HARBORHA directly\n"
                "Decrypt with HARBOR → SHIPMENT ARRIVES MONDAY AT PIER FOUR"
            ),
            "pitfall": (
                "Assuming that a cipher is safe because its messages are secret. Headers, greetings and file "
                "formats hand attackers plaintext, so a design must stay secure when they know it."
            ),
            "question": {
                "id": "crypto-cryptanalysis-basics-3-q",
                "prompt": (
                    "Every message of a fictional shipping company starts with SHIPMENT and is encrypted with a "
                    "Vigenère cipher. What does this known plaintext give an attacker?"
                ),
                "options": [
                    {"id": "a", "text": "Nothing, because the Vigenère key changes at every letter"},
                    {"id": "b", "text": "Only the length of each message"},
                    {"id": "c", "text": "The key letters at the first eight positions, (c − p) mod 26, which reveal any key of up to eight letters"},
                    {"id": "d", "text": "The plaintext of every message without any further work"},
                ],
                "answerId": "c",
                "explanation": (
                    "Each known letter pair gives one key letter. Eight crib letters reveal any key of length 8 "
                    "or less, and the repeating letters show the period."
                ),
                "lessonId": "crypto-cryptanalysis-basics-3",
            },
            "checks": [
                {"fn": "classical.vigenere", "args": ["SHIPMENT ARRIVES MONDAY AT PIER FOUR", "HARBOR"], "expect": "ZHZQAVUT RSFZCEJ NCEKAP BH GPEI GCLY"},
                {"fn": "classical.vigenere", "args": ["ZHZQAVUT", "SHIPMENT", "decrypt"], "expect": "HARBORHA"},
                {"fn": "classical.vigenere", "args": ["ZHZQAVUT RSFZCEJ NCEKAP BH GPEI GCLY", "HARBOR", "decrypt"], "expect": "SHIPMENT ARRIVES MONDAY AT PIER FOUR"},
            ],
        },
        {
            "id": "crypto-cryptanalysis-basics-4",
            "title": "Chosen-plaintext attacks and the limits of classical ciphers",
            "paragraphs": [
                "In a chosen-plaintext attack the attacker can have plaintexts of their choice encrypted and sees "
                "the results. This happens whenever a system encrypts data that users supply: a web service that "
                "encrypts form fields, a token that contains a user name, a device that encrypts on request, or a "
                "public-key scheme where anyone may encrypt. Classical ciphers fall at once. Encrypting a run of "
                "A under the Vigenère cipher returns the key itself, because A is the shift 0. Encrypting the "
                "alphabet ABC…Z under a substitution returns the whole cipher alphabet, and encrypting AB under "
                "an affine cipher reveals b and then a.",
                "A subtler problem is determinism. If the same plaintext always produces the same ciphertext, an "
                "attacker can encrypt guesses and compare: a vote that is YES or NO, a salary from a short list, a "
                "known file. Modern definitions therefore require indistinguishability under chosen-plaintext "
                "attack (IND-CPA): even with an encryption oracle, the attacker cannot tell which of two chosen "
                "messages was encrypted. An IND-CPA scheme must therefore be randomized or stateful, with a fresh "
                "nonce for every message. AES-GCM takes such a nonce, so the same message encrypts differently "
                "each time.",
                "The limits of classical ciphers are now clear. Their key spaces are small, or their structure "
                "makes the size irrelevant. They keep language statistics, they are deterministic, their keys "
                "repeat, and none of them detects tampering. Even the one-time pad, which has perfect secrecy, "
                "only moves the problem to distributing truly random keys as long as all the data, and it offers "
                "no integrity. Modern cryptography answers with large keys, public designs studied for years, "
                "security definitions that assume known and chosen plaintexts, and nonce-based, authenticated "
                "encryption. The next courses of this academy build on these ideas.",
            ],
            "example": (
                "Chosen plaintext against a Vigenère oracle (key unknown):\n"
                "  encrypt AAAAAAAAAAAAAA → KESTRELKESTREL     A is shift 0, so the output is the key: KESTREL\n"
                "Chosen plaintext against an affine oracle:\n"
                "  encrypt AB → IN     A = 0 ↦ I = 8, so b = 8;  B = 1 ↦ N = 13, so a + 8 = 13 and a = 5\n"
                "Determinism (Caesar, shift 3): YES → BHV every time, so a guess is confirmed by encrypting it\n"
                "AES-256-GCM with a fresh 12-byte nonce: two encryptions of YES give different ciphertexts"
            ),
            "pitfall": (
                "Encrypting attacker-influenced data deterministically, or reusing a nonce. Equal plaintexts then "
                "give equal ciphertexts, and an attacker with an encryption oracle confirms guesses one by one."
            ),
            "question": {
                "id": "crypto-cryptanalysis-basics-4-q",
                "prompt": "An attacker can submit text to a service that encrypts it with a secret Vigenère key. What is the fastest attack?",
                "options": [
                    {"id": "a", "text": "Count the letter frequencies of many ciphertexts"},
                    {"id": "b", "text": "Try every key up to 12 letters long"},
                    {"id": "c", "text": "Wait until a message with a known header is sent"},
                    {"id": "d", "text": "Submit a long run of the letter A: the ciphertext is the key itself, repeated"},
                ],
                "answerId": "d",
                "explanation": (
                    "A is the shift 0, so encrypting AAAA… returns the key letters directly. A chosen-plaintext "
                    "attack like this breaks every classical cipher at once, which is why modern encryption must "
                    "resist it."
                ),
                "lessonId": "crypto-cryptanalysis-basics-4",
            },
            "checks": [
                {"fn": "classical.vigenere", "args": ["AAAAAAAAAAAAAA", "KESTREL"], "expect": "KESTRELKESTREL"},
                {"fn": "classical.affine", "args": ["AB", 5, 8], "expect": "IN"},
                {"fn": "classical.caesar", "args": ["YES", 3], "expect": "BHV"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Index of coincidence",
            "equation": "IoC = Σ nᵢ(nᵢ − 1) / (N(N − 1))",
            "symbols": "nᵢ: number of times letter i occurs; N: total number of letters",
            "assumptions": (
                "Letters only. English ≈ 0.066, random letters ≈ 1/26 ≈ 0.038. Substitution and transposition "
                "keep it; polyalphabetic ciphers lower it."
            ),
            "example": "BANANA: (3 × 2 + 2 × 1 + 1 × 0) / (6 × 5) = 8/30 ≈ 0.267",
        },
        {
            "title": "Chi-squared against English",
            "equation": "χ² = Σ (Oᵢ − Eᵢ)² / Eᵢ,   Eᵢ = pᵢ · N",
            "symbols": "Oᵢ: observed count of letter i; pᵢ: English frequency of letter i; N: number of letters",
            "assumptions": "Lower means more English-like. Compare candidate decryptions of the same text, not texts of different lengths.",
            "example": "DBECD DRO GRYVO RSCDYQBKW, XYD YXO VODDOB: shift 10 scores 15.0 and shift 21 scores 83.9, so the key is 10",
        },
        {
            "title": "Unicity distance",
            "equation": "U ≈ H(K) / D",
            "symbols": "H(K): key entropy in bits; D: redundancy of the language in bits per letter (about 3.2 for English)",
            "assumptions": "U estimates how much ciphertext makes the key unique in principle; it says nothing about the effort to find it.",
            "example": "Simple substitution: H(K) = log2(26!) ≈ 88.4 bits, so U ≈ 88.4 / 3.2 ≈ 28 letters",
        },
    ],
    "lab": {
        "tool": "frequency",
        "preset": {"sample": "custom", "ciphertext": CHALLENGE_CIPHERTEXT, "cipher": "substitution", "ngram": 3},
        "title": "Breaking a substitution cipher with statistics",
        "brief": (
            "Analyze a 341-letter message encrypted with a simple substitution: compare its letter histogram "
            "with English, read the index of coincidence and the commonest n-grams, then recover the plaintext "
            "letter by letter with assumptions. Finish by comparing the Caesar and Vigenère samples."
        ),
    },
    "steps": [
        "The preset loads the challenge text: **Sample** is custom, **Cipher type** is substitution and "
        "**N-gram size** is 3. Press **Run** and compare the letter histogram with English.",
        "Read the index of coincidence. A value near English (0.066) rather than random text (0.038) means "
        "that the cipher kept the letter statistics, so it is monoalphabetic.",
        "Read the top trigrams. Use **Assume** to map the three letters of the commonest trigram to T, H and "
        "E, and watch the partial plaintext fill in. Then look for one-letter words and repeated short words.",
        "Add one assumption at a time and test each one against several words. If a guess produces "
        "impossible words, remove it, or press **Clear assumptions** and start again from the confident letters.",
        "Set **N-gram size** to 2 and use common pairs such as TH, HE, AN and ND to confirm letters. When every "
        "letter is mapped, copy the plaintext into the challenge answer box.",
        "Compare with polyalphabetic text: set **Sample** to vigenere and **Cipher type** to Vigenère, leave "
        "**Key length** at 0 (automatic), press **Run**, and read the average column IoC for each key length.",
    ],
    "expected": (
        "With the preset, the histogram counts 341 letters. K is the commonest ciphertext letter (48 times), "
        "followed by I (43 times), and the index of coincidence is about 0.073, close to English, so the "
        "cipher is monoalphabetic. The commonest trigram is IWK, which occurs 14 times."
    ),
    "challenge": {
        "task": (
            "The fictional Tern Bay Records Office found the message preloaded in the lab in an old logbook. It "
            "was encrypted with a simple substitution cipher that keeps spaces and punctuation, which makes it "
            "intentionally weak. Recover the full plaintext with statistical analysis, document each step, and "
            "enter the plaintext in the answer box."
        ),
        "acceptance": [
            "A letter frequency table of the ciphertext compared with English, and the index of coincidence with a one-line conclusion about the cipher type.",
            "The first assumptions are justified with statistics: the commonest letters, the commonest trigram and bigrams, and the one-letter words.",
            "An ordered log of assumptions that includes at least one wrong guess, the evidence that exposed it and the correction.",
            "The substitution key for every letter that occurs, and a note on which plaintext letters never occur, so that their cipher letters stay unknown.",
            "The recovered plaintext, entered in the answer box.",
        ],
        "check": {
            "type": "text",
            "answer": CHALLENGE_PLAINTEXT,
            "normalize": "letters",
            "hint": "Enter the whole plaintext; spaces, punctuation and case are ignored.",
        },
    },
    "practice": [
        {
            "id": "crypto-cryptanalysis-basics-p1",
            "prompt": "Why does a simple substitution cipher with 26! ≈ 4 × 10^26 keys still fall quickly?",
            "options": [
                {"id": "a", "text": "Computers can try 10^26 keys in a second"},
                {"id": "b", "text": "Most of its keys are weak and can be skipped"},
                {"id": "c", "text": "The key must be written down, so it can be stolen"},
                {"id": "d", "text": "Each letter always maps to the same letter, so the frequencies and patterns of the language survive and reveal the mapping"},
            ],
            "answerId": "d",
            "explanation": (
                "The analyst never searches the key space. Frequencies, common words and double letters fix "
                "the mapping letter by letter, so a large key space gives no protection here."
            ),
            "lessonId": "crypto-cryptanalysis-basics-1",
        },
        {
            "id": "crypto-cryptanalysis-basics-p2",
            "prompt": "Kasiski examination and the IoC both point to a Vigenère key length of 5. What comes next?",
            "options": [
                {"id": "a", "text": "Try all 26^5 keys"},
                {"id": "b", "text": "Split the ciphertext into 5 columns and solve each column as a Caesar cipher with chi-squared"},
                {"id": "c", "text": "Compute the IoC of the whole text once more"},
                {"id": "d", "text": "Assume that the key is a five-letter English word and stop"},
            ],
            "answerId": "b",
            "explanation": (
                "Letters at positions i, i + 5, i + 10, … share one key letter, so each column is a Caesar "
                "cipher. 5 × 26 = 130 chi-squared scores recover the key."
            ),
            "lessonId": "crypto-cryptanalysis-basics-2",
        },
        {
            "id": "crypto-cryptanalysis-basics-p3",
            "prompt": "Why must modern encryption use a fresh nonce or IV for every message to resist chosen-plaintext attacks?",
            "options": [
                {"id": "a", "text": "Deterministic encryption maps equal plaintexts to equal ciphertexts, so an attacker can encrypt a guess and compare"},
                {"id": "b", "text": "Randomness makes the ciphertext shorter"},
                {"id": "c", "text": "The nonce must be kept secret like a key"},
                {"id": "d", "text": "Randomized encryption works without a key"},
            ],
            "answerId": "a",
            "explanation": (
                "If E(YES) is always the same, an attacker with an encryption oracle encrypts YES and NO and "
                "compares. A fresh nonce makes every encryption different, and the nonce itself may be public."
            ),
            "lessonId": "crypto-cryptanalysis-basics-4",
        },
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            {
                "id": "crypto-cryptanalysis-basics-e1",
                "prompt": "Why are known-plaintext attacks realistic?",
                "options": [
                    {"id": "a", "text": "Attackers can always see the sender's screen"},
                    {"id": "b", "text": "Modern ciphers publish their keys"},
                    {"id": "c", "text": "Real messages contain predictable parts such as headers, greetings, file formats and protocol fields"},
                    {"id": "d", "text": "Only classical ciphers encrypt plaintext"},
                ],
                "answerId": "c",
                "explanation": (
                    "Standard headers and formats give attackers plaintext for free. A modern cipher must stay "
                    "secure even when attackers know, or choose, many plaintexts."
                ),
                "lessonId": "crypto-cryptanalysis-basics-3",
            },
            {
                "id": "crypto-cryptanalysis-basics-e2",
                "prompt": (
                    "A substitution key has log2(26!) ≈ 88.4 bits, and English has about 3.2 bits of redundancy per "
                    "letter. About how much ciphertext makes the key unique in principle?"
                ),
                "options": [
                    {"id": "a", "text": "About 28 letters"},
                    {"id": "b", "text": "About 3 letters"},
                    {"id": "c", "text": "About 88 letters"},
                    {"id": "d", "text": "About 26! letters"},
                ],
                "answerId": "a",
                "explanation": (
                    "The unicity distance is U ≈ H(K) / D = 88.4 / 3.2 ≈ 28 letters. Solving by hand is easier "
                    "with a few hundred letters, but the key is determined much earlier."
                ),
                "lessonId": "crypto-cryptanalysis-basics-2",
            },
            {
                "id": "crypto-cryptanalysis-basics-e3",
                "prompt": "Which clue helps most at the start of an attack on a simple substitution cipher that keeps word spaces?",
                "options": [
                    {"id": "a", "text": "The length of the ciphertext in bytes"},
                    {"id": "b", "text": "The time when the message was sent"},
                    {"id": "c", "text": "The number of different punctuation marks"},
                    {"id": "d", "text": "One-letter words, which are almost always A or I, and the commonest three-letter word, usually THE"},
                ],
                "answerId": "d",
                "explanation": (
                    "Word boundaries leak structure: one-letter words, the frequent word THE and double letters "
                    "fix several letters at once. Classical messages were often sent without spaces for this reason."
                ),
                "lessonId": "crypto-cryptanalysis-basics-1",
            },
            {
                "id": "crypto-cryptanalysis-basics-e4",
                "prompt": "What keeps the one-time pad from being a practical replacement for modern ciphers?",
                "options": [
                    {"id": "a", "text": "Frequency analysis breaks it"},
                    {"id": "b", "text": "Its key must be truly random, as long as all the data and never reused, and it gives no integrity"},
                    {"id": "c", "text": "It is too slow for computers"},
                    {"id": "d", "text": "It only works for English letters"},
                ],
                "answerId": "b",
                "explanation": (
                    "The one-time pad has perfect secrecy, but distributing that much key material is the original "
                    "problem in a new form, and bit flips in the ciphertext go undetected."
                ),
                "lessonId": "crypto-cryptanalysis-basics-4",
            },
            {
                "id": "crypto-cryptanalysis-basics-e5",
                "prompt": (
                    "Two messages were encrypted with the same keystream, a reused one-time pad. The attacker knows "
                    "the first plaintext. What follows?"
                ),
                "options": [
                    {"id": "a", "text": "Nothing, because the one-time pad has perfect secrecy"},
                    {"id": "b", "text": "Only the length of the second message"},
                    {"id": "c", "text": "The keystream c₁ ⊕ p₁, and with it the second plaintext c₂ ⊕ keystream"},
                    {"id": "d", "text": "A decryption is possible only if both messages are in English"},
                ],
                "answerId": "c",
                "explanation": (
                    "Perfect secrecy holds only for a key used once. Known plaintext gives the keystream "
                    "c₁ ⊕ p₁, which decrypts every other message encrypted with the same keystream."
                ),
                "lessonId": "crypto-cryptanalysis-basics-3",
            },
        ],
    },
    "sources": [
        {"title": "C. E. Shannon, Prediction and Entropy of Printed English (Bell System Technical Journal, 1951)", "url": "https://doi.org/10.1002/j.1538-7305.1951.tb01366.x"},
        {"title": "C. E. Shannon, Communication Theory of Secrecy Systems (Bell System Technical Journal, 1949)", "url": "https://doi.org/10.1002/j.1538-7305.1949.tb00928.x"},
        {"title": "D. Boneh and V. Shoup, A Graduate Course in Applied Cryptography, chapter 5 (chosen plaintext attacks)", "url": "https://toc.cryptobook.us/"},
        {"title": "Handbook of Applied Cryptography, chapter 7 (§7.3, classical ciphers and their cryptanalysis)", "url": "https://cacr.uwaterloo.ca/hac/"},
    ],
}

COURSES = [INTRODUCTION, MATHEMATICS, CLASSICAL, CRYPTANALYSIS]
