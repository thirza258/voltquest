"""Cryptography Engineering Academy, intermediate level, courses 9-12 (docs/CRYPTOGRAPHY.md §5).

Every value quoted in an example was computed with Python or Node (OpenSSL), not recalled: AES blocks
with Node's aes-*-ecb (no padding), GCM values with Node and pyca/cryptography, and the published test
vectors (FIPS 197, SP 800-38A, the GCM specification, RFC 8032, RFC 6979, RFC 7748) were reproduced
before they were quoted.
"""

SYMMETRIC = {
    "id": "crypto-symmetric-encryption",
    "version": 1,
    "order": 9,
    "level": "intermediate",
    "category": "symmetric",
    "title": "Symmetric Encryption",
    "summary": (
        "How block and stream ciphers differ, how AES turns a 128-bit block into ciphertext with SubBytes, "
        "ShiftRows, MixColumns and AddRoundKey, what its key sizes change, and why a mode and a trusted "
        "library come before real data."
    ),
    "difficulty": "Intermediate",
    "minutes": 90,
    "prerequisites": ["crypto-mathematics"],
    "objectives": [
        "Distinguish block ciphers from stream ciphers and name the typical failure of each",
        "Trace one AES-128 round and one key-expansion step on the FIPS 197 Appendix B example",
        "Relate AES-128, AES-192 and AES-256 to their key words, rounds and round keys",
        "Explain why raw AES blocks (ECB) leak patterns and which modes real systems use instead",
        "Encrypt and decrypt files with AES-GCM from a trusted library and detect tampering",
    ],
    "lessons": [
        {
            "id": "crypto-symmetric-encryption-1",
            "title": "Block ciphers and stream ciphers",
            "paragraphs": [
                "Symmetric encryption uses one secret key in both directions. A block cipher is a keyed "
                "permutation of fixed-size blocks: AES maps every 128-bit plaintext block to a 128-bit "
                "ciphertext block, and because each key defines a one-to-one mapping, the receiver inverts it "
                "with the same key. The design goal is a pseudorandom permutation: without the key, no "
                "feasible attacker can tell AES outputs apart from those of a randomly chosen permutation. A "
                "block cipher on its own is deterministic, so the same key and block always give the same "
                "output. AES (FIPS 197) is the standard block cipher today. DES fell to exhaustive search of "
                "its 56-bit key, and NIST no longer allows Triple DES (TDEA) for new encryption.",
                "A stream cipher expands a key and a nonce into a long keystream and XORs it with the "
                "plaintext: c = p ⊕ keystream. The same operation decrypts, any message length works without "
                "padding, and the ciphertext is exactly as long as the plaintext. ChaCha20 (RFC 8439) is a "
                "dedicated stream cipher. A block cipher becomes a stream cipher in counter mode (CTR): it "
                "encrypts successive counter blocks and uses the outputs as keystream. The older RC4 stream "
                "cipher has biased output, and RFC 7465 prohibits it in TLS. Because XOR is linear, flipping "
                "one ciphertext bit flips exactly the same plaintext bit, so a stream cipher alone lets an "
                "attacker make targeted changes.",
                "Each family fails in its own way. If a stream cipher reuses a key and nonce, both messages "
                "get the same keystream and c₁ ⊕ c₂ = p₁ ⊕ p₂: the key cancels out, and any known or guessed "
                "text in one message reveals the matching bytes of the other. A raw block cipher applied "
                "block by block shows which blocks are equal. Block size matters too: after about 2^(n/2) "
                "blocks under one key, an n-bit block cipher starts to produce repeated blocks (the birthday "
                "bound). For 64-bit ciphers such as TDEA that is about 2³² blocks, or 32 GiB, which the "
                "Sweet32 attack exploited; the 128-bit AES block raises it to about 2⁶⁴ blocks. Neither family "
                "protects integrity on its own: you still need a MAC or an authenticated mode.",
            ],
            "example": (
                "Block cipher: AES-128 on one block (FIPS 197 Appendix C.1)\n"
                "  key        000102030405060708090a0b0c0d0e0f\n"
                "  plaintext  00112233445566778899aabbccddeeff\n"
                "  ciphertext 69c4e0d86a7b0430d8cdb78070b4c55a   same key + same block = same output\n"
                "\n"
                "Stream use of the same cipher (the CTR idea)\n"
                "  keystream  = AES-128(key, 00000000000000000000000000000000)\n"
                "             = c6a13b37878f5b826f4f8162a1c8d879\n"
                "  \"HELLO\"    = 48454c4c4f\n"
                "  ciphertext = 48454c4c4f ⊕ c6a13b3787 = 8ee4777bc8   (5 bytes in, 5 bytes out)"
            ),
            "pitfall": (
                "Reusing a stream cipher's key and nonce for a second message. The keystream repeats, "
                "c₁ ⊕ c₂ = p₁ ⊕ p₂, and the attacker no longer needs the key; a nonce must be unique for every "
                "message under one key."
            ),
            "question": {
                "id": "crypto-symmetric-encryption-1-q",
                "prompt": "A system encrypts two different messages with the same stream-cipher key and the same nonce. What can an eavesdropper compute without the key?",
                "options": [
                    {"id": "a", "text": "Nothing useful, because the key is still secret"},
                    {"id": "b", "text": "c₁ ⊕ c₂ = p₁ ⊕ p₂, so a guessed word in one message reveals the matching bytes of the other"},
                    {"id": "c", "text": "The key itself, by XORing the two ciphertexts"},
                    {"id": "d", "text": "Only the message lengths, because a stream cipher hides everything else"},
                ],
                "answerId": "b",
                "explanation": (
                    "Both ciphertexts are the plaintexts XOR the same keystream, so XORing them cancels the "
                    "keystream and leaves p₁ ⊕ p₂. Guessing text in one message (crib dragging) then reveals the "
                    "other. The key is not recovered, but it is no longer needed."
                ),
                "lessonId": "crypto-symmetric-encryption-1",
            },
            "checks": [
                {"fn": "aes.encryptBlock", "args": ["000102030405060708090a0b0c0d0e0f", "00112233445566778899aabbccddeeff"], "expect": "69c4e0d86a7b0430d8cdb78070b4c55a"},
                {"fn": "aes.encryptBlock", "args": ["000102030405060708090a0b0c0d0e0f", "00000000000000000000000000000000"], "expect": "c6a13b37878f5b826f4f8162a1c8d879"},
                {"fn": "encode.hex", "args": ["HELLO"], "expect": "48454c4c4f"},
            ],
        },
        {
            "id": "crypto-symmetric-encryption-2",
            "title": "AES architecture and transformations",
            "paragraphs": [
                "AES (FIPS 197, updated in May 2023 without changing the algorithm) works on a state of 16 "
                "bytes arranged as a 4×4 matrix and filled column by column: input byte 0 is row 0 of column "
                "0, byte 1 is row 1 of column 0, and so on. Encryption begins with AddRoundKey and then runs "
                "Nr rounds. Each round applies SubBytes, ShiftRows, MixColumns and AddRoundKey; the final "
                "round leaves out MixColumns. Byte arithmetic happens in the finite field GF(2⁸): addition is "
                "XOR, and multiplication multiplies two polynomials over GF(2) and reduces the product modulo "
                "x⁸ + x⁴ + x³ + x + 1 (written 0x11b).",
                "SubBytes replaces each byte through the S-box: take the multiplicative inverse in GF(2⁸) (0 "
                "stays 0), then apply a fixed affine map, so S(00) = 63 and S(53) = ed. It is the only "
                "non-linear step; without it the whole cipher would be an affine map that linear algebra "
                "solves from a handful of known plaintexts. ShiftRows rotates row r of the state left by r "
                "positions, moving bytes into other columns. MixColumns multiplies every column by a fixed "
                "matrix over GF(2⁸) with rows (02 03 01 01), (01 02 03 01), (01 01 02 03) and (03 01 01 02), "
                "so each output byte depends on all four bytes of its column. Together, ShiftRows and "
                "MixColumns spread one changed byte over the whole state within two rounds.",
                "AddRoundKey XORs the state with a 16-byte round key; it is the only step that uses the key. "
                "The key expansion stretches the cipher key into 4(Nr + 1) words of 32 bits. Each new word "
                "w[i] is w[i − Nk] XOR w[i − 1], except that every Nk-th word first passes through RotWord "
                "(rotate the four bytes), SubWord (S-box on each byte) and an XOR with a round constant Rcon, "
                "which keeps the rounds from being identical. For AES-128 any single round key determines "
                "all the others and the cipher key, so the expanded key is as secret as the key. Table-based "
                "software AES also leaks key bytes through cache timing (course 22); real code uses hardware "
                "AES instructions or a constant-time library.",
            ],
            "example": (
                "FIPS 197 Appendix B, AES-128, state written column by column\n"
                "key                   2b7e151628aed2a6abf7158809cf4f3c\n"
                "plaintext             3243f6a8885a308d313198a2e0370734\n"
                "initial AddRoundKey   193de3bea0f4e22b9ac68d2ae9f84808\n"
                "round 1 SubBytes      d42711aee0bf98f1b8b45de51e415230   S(19) = d4\n"
                "round 1 ShiftRows     d4bf5d30e0b452aeb84111f11e2798e5\n"
                "round 1 MixColumns    046681e5e0cb199a48f8d37a2806264c   column d4 bf 5d 30 becomes 04 66 81 e5\n"
                "round key 1           a0fafe1788542cb123a339392a6c7605\n"
                "after round 1         a49c7ff2689f352b6b5bea43026a5049\n"
                "...\n"
                "after round 10        3925841d02dc09fbdc118597196a0b32   (the ciphertext)\n"
                "\n"
                "Key expansion, first word of round key 1:\n"
                "  RotWord(w[3] = 09cf4f3c) = cf4f3c09, SubWord = 8a84eb01, XOR Rcon 01000000 = 8b84eb01\n"
                "  w[4] = 8b84eb01 XOR w[0] 2b7e1516 = a0fafe17"
            ),
            "pitfall": (
                "Filling the state row by row. FIPS 197 fills it column by column, so ShiftRows and MixColumns "
                "applied to a row-major array give wrong results that still look random; always test a new "
                "trace against Appendix B before trusting it."
            ),
            "question": {
                "id": "crypto-symmetric-encryption-2-q",
                "prompt": "Which AES step is the only non-linear transformation, and why does that matter?",
                "options": [
                    {"id": "a", "text": "ShiftRows, because rotating rows cannot be undone without the key"},
                    {"id": "b", "text": "MixColumns, because it multiplies bytes in GF(2⁸)"},
                    {"id": "c", "text": "SubBytes; without it AES would be an affine map that known plaintexts and linear algebra could solve"},
                    {"id": "d", "text": "AddRoundKey, because XOR with a secret value is non-linear"},
                ],
                "answerId": "c",
                "explanation": (
                    "ShiftRows, MixColumns and AddRoundKey are all linear (or affine) over GF(2). The S-box, built "
                    "from the field inverse, is what stops an attacker from writing the cipher as a set of linear "
                    "equations in the key bits. Its design also resists linear and differential cryptanalysis."
                ),
                "lessonId": "crypto-symmetric-encryption-2",
            },
            "checks": [
                {"fn": "aes.encryptBlock", "args": ["2b7e151628aed2a6abf7158809cf4f3c", "3243f6a8885a308d313198a2e0370734"], "expect": "3925841d02dc09fbdc118597196a0b32"},
            ],
        },
        {
            "id": "crypto-symmetric-encryption-3",
            "title": "AES key sizes and rounds",
            "paragraphs": [
                "FIPS 197 defines three key lengths that share the same 128-bit block. AES-128 has Nk = 4 key "
                "words and Nr = 10 rounds, AES-192 has Nk = 6 and Nr = 12, and AES-256 has Nk = 8 and Nr = 14. "
                "The rule is Nr = Nk + 6. The key expansion produces 4(Nr + 1) words: 44, 52 or 60 words, that "
                "is 11, 13 or 15 round keys. Longer keys get more rounds so that every key bit influences the "
                "state well before the output. AES-256 adds one extra SubWord step in the middle of each "
                "eight-word group of its key schedule. The block size never changes, so modes, padding rules "
                "and nonce limits are identical for all three.",
                "No practical attack on full AES is known. Trying all 2¹²⁸ AES-128 keys is far beyond any "
                "classical computer, and the best published shortcut (biclique cryptanalysis) still needs about "
                "2¹²⁶ operations. Related-key attacks on AES-192 and AES-256 assume keys with attacker-chosen "
                "relations, which a correct system never creates. Grover's quantum search would need about "
                "2⁶⁴ sequential steps for AES-128 in theory, with very large overheads. NIST defines its "
                "post-quantum security categories by AES key search (category 1 matches AES-128, category 3 "
                "AES-192, category 5 AES-256), so AES remains in use. Many teams pick AES-256 for data that "
                "must stay confidential for decades.",
                "Key length is rarely what breaks real systems. Keys derived from weak passwords, keys stored "
                "beside the data they protect, and reused nonces cause most failures. A 256-bit key derived "
                "from a six-digit PIN has only about 20 bits of entropy (10⁶ ≈ 2²⁰), so an attacker tries a "
                "million PINs instead of 2²⁵⁶ keys. Generate keys with a cryptographically secure random "
                "generator, or derive them from passwords with a slow, memory-hard function such as Argon2id "
                "and a random salt (course 13). Keep keys in a key store or hardware module, separate from the "
                "ciphertext, and rotate them by policy (course 14).",
            ],
            "example": (
                "One plaintext, three key sizes (FIPS 197 Appendix C)\n"
                "plaintext 00112233445566778899aabbccddeeff\n"
                "\n"
                "AES-128  Nk 4  Nr 10  11 round keys\n"
                "  key        000102030405060708090a0b0c0d0e0f\n"
                "  ciphertext 69c4e0d86a7b0430d8cdb78070b4c55a\n"
                "AES-192  Nk 6  Nr 12  13 round keys\n"
                "  key        000102030405060708090a0b0c0d0e0f1011121314151617\n"
                "  ciphertext dda97ca4864cdfe06eaf70a0ec0d7191\n"
                "AES-256  Nk 8  Nr 14  15 round keys\n"
                "  key        000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f\n"
                "  ciphertext 8ea2b7ca516745bfeafc49904b496089"
            ),
            "pitfall": (
                "Assuming a longer key repairs a weak key source. AES-256 with a key derived from a short PIN "
                "or a dictionary word falls to guessing the PIN or the word, not to a search of 2²⁵⁶ keys."
            ),
            "question": {
                "id": "crypto-symmetric-encryption-3-q",
                "prompt": "A developer switches a system from AES-128 to AES-256. What changes in the cipher?",
                "options": [
                    {"id": "a", "text": "The block grows to 256 bits, so the nonce limits of the mode double"},
                    {"id": "b", "text": "It runs 14 rounds with 15 round keys; the 128-bit block, the modes and their nonce rules stay the same"},
                    {"id": "c", "text": "Nothing inside the cipher; the longer key is simply truncated to 128 bits"},
                    {"id": "d", "text": "Encryption becomes safe against nonce reuse because the key is longer"},
                ],
                "answerId": "b",
                "explanation": (
                    "Nr = Nk + 6 gives 14 rounds for Nk = 8, and the schedule yields Nr + 1 = 15 round keys. AES "
                    "always uses 128-bit blocks, so modes, padding and nonce rules are unchanged, and a reused "
                    "nonce is exactly as harmful as before."
                ),
                "lessonId": "crypto-symmetric-encryption-3",
            },
            "checks": [
                {"fn": "aes.encryptBlock", "args": ["000102030405060708090a0b0c0d0e0f", "00112233445566778899aabbccddeeff"], "expect": "69c4e0d86a7b0430d8cdb78070b4c55a"},
                {"fn": "aes.encryptBlock", "args": ["000102030405060708090a0b0c0d0e0f1011121314151617", "00112233445566778899aabbccddeeff"], "expect": "dda97ca4864cdfe06eaf70a0ec0d7191"},
                {"fn": "aes.encryptBlock", "args": ["000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f", "00112233445566778899aabbccddeeff"], "expect": "8ea2b7ca516745bfeafc49904b496089"},
            ],
        },
        {
            "id": "crypto-symmetric-encryption-4",
            "title": "Modes of operation and their security implications",
            "paragraphs": [
                "AES encrypts exactly one 16-byte block. A mode of operation defines how to process longer "
                "messages, how to start with an IV or nonce, and what to do with a final partial block. "
                "Applying AES to each block independently is ECB mode (electronic codebook). Equal plaintext "
                "blocks give equal ciphertext blocks, so structure leaks: an encrypted bitmap still shows its "
                "outline, and records that start the same look the same. An attacker can also cut, reorder or "
                "replay blocks without detection. SP 800-38A specifies ECB, but ECB is not acceptable for "
                "encrypting data.",
                "CBC (cipher block chaining) XORs each plaintext block with the previous ciphertext block "
                "before encrypting it, starting from a random, unpredictable IV, so equal blocks no longer "
                "look equal. It needs padding, decrypts serially and offers no integrity; when a server "
                "reveals whether the padding was valid, a padding-oracle attack decrypts messages. CTR "
                "(counter) mode encrypts a counter to build a keystream: it runs in parallel, needs no "
                "padding, and must never reuse a counter value under one key. GCM (Galois/Counter Mode, SP "
                "800-38D) adds an authentication tag to CTR encryption, so it is an AEAD mode: any change to "
                "the ciphertext or to the associated data makes decryption fail.",
                "For engineers the rules are short. Use an AEAD mode from a vetted library, such as AES-GCM or "
                "ChaCha20-Poly1305 (RFC 8439); never build a mode from raw block calls. Give every message a "
                "fresh 96-bit nonce, or a counter that never repeats under the key, and respect the number of "
                "messages allowed per key. Treat a failed decryption as an error and release no plaintext. "
                "Store the nonce next to the ciphertext: it is not secret, it only has to be unique. Course "
                "10 studies each mode, the IV rules and AEAD in depth.",
            ],
            "example": (
                "AES-128 key K = 000102030405060708090a0b0c0d0e0f\n"
                "Two equal plaintext blocks P = 00112233445566778899aabbccddeeff\n"
                "\n"
                "ECB  C1 = AES(K, P) = 69c4e0d86a7b0430d8cdb78070b4c55a\n"
                "     C2 = AES(K, P) = 69c4e0d86a7b0430d8cdb78070b4c55a   (the repeat is visible)\n"
                "\n"
                "CBC  IV = 0f0e0d0c0b0a09080706050403020100 (random in practice; fixed here to show the steps)\n"
                "     C1 = AES(K, P ⊕ IV) = AES(K, 0f1f2f3f4f5f6f7f8f9fafbfcfdfefff) = 16628846f7334843bc7321cc79661680\n"
                "     C2 = AES(K, P ⊕ C1) = AES(K, 1673aa75b3662e3434ea8b77b5bbf87f) = ab128cff7d5afa25b6a07d9766c6b7c4\n"
                "     equal plaintext blocks, different ciphertext blocks"
            ),
            "pitfall": (
                "Saying 'we use AES' as if that settled security. AES-ECB, AES-CBC without a MAC and AES-GCM "
                "with a repeated nonce are all AES, and all three can leak data or allow forgery; the mode and "
                "the nonce rules decide the outcome."
            ),
            "question": {
                "id": "crypto-symmetric-encryption-4-q",
                "prompt": "Why is AES in ECB mode unsuitable for encrypting a database column that holds account types such as 'gold' and 'basic'?",
                "options": [
                    {"id": "a", "text": "ECB cannot encrypt values shorter than 16 bytes"},
                    {"id": "b", "text": "ECB is much slower than every other mode"},
                    {"id": "c", "text": "Equal values give equal ciphertexts, so anyone can group rows by account type and count them without the key"},
                    {"id": "d", "text": "ECB uses a weaker key schedule than CBC"},
                ],
                "answerId": "c",
                "explanation": (
                    "ECB is deterministic per block: the same key and value always produce the same ciphertext. "
                    "That leaks equality and frequency, which is often exactly what matters. Padding handles short "
                    "values, and the key schedule is the same in every mode."
                ),
                "lessonId": "crypto-symmetric-encryption-4",
            },
            "checks": [
                {"fn": "aes.encryptBlock", "args": ["000102030405060708090a0b0c0d0e0f", "00112233445566778899aabbccddeeff"], "expect": "69c4e0d86a7b0430d8cdb78070b4c55a"},
                {"fn": "aes.encryptBlock", "args": ["000102030405060708090a0b0c0d0e0f", "0f1f2f3f4f5f6f7f8f9fafbfcfdfefff"], "expect": "16628846f7334843bc7321cc79661680"},
                {"fn": "aes.encryptBlock", "args": ["000102030405060708090a0b0c0d0e0f", "1673aa75b3662e3434ea8b77b5bbf87f"], "expect": "ab128cff7d5afa25b6a07d9766c6b7c4"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "AES rounds and key schedule size",
            "equation": "Nr = Nk + 6;  round keys = Nr + 1;  key-schedule words = 4 · (Nr + 1)",
            "symbols": "Nk: key length in 32-bit words (4, 6 or 8); Nr: number of rounds",
            "assumptions": "The block is always 128 bits (Nb = 4 words) in FIPS 197; only the key length varies.",
            "example": "AES-256: Nk = 8, so Nr = 14, there are 15 round keys and 4 × 15 = 60 key-schedule words",
        },
        {
            "title": "Multiplication by x in GF(2⁸)",
            "equation": "xtime(b) = (b ≪ 1) ⊕ (1b if bit 7 of b is 1, else 00)",
            "symbols": "b: a byte read as a polynomial over GF(2); ≪ 1: shift left by one bit (multiply by x); ⊕: XOR, the field addition",
            "assumptions": "Reduction modulo the AES polynomial m(x) = x⁸ + x⁴ + x³ + x + 1 (0x11b); a product by any constant is a XOR of xtime powers.",
            "example": "{57} • {13} = {57} • ({01} ⊕ {02} ⊕ {10}) = {57} ⊕ {ae} ⊕ {07} = {fe}",
        },
        {
            "title": "One AES round",
            "equation": "Sᵣ = AddRoundKey(MixColumns(ShiftRows(SubBytes(Sᵣ₋₁))), Kᵣ) for r = 1 … Nr − 1; round Nr omits MixColumns",
            "symbols": "Sᵣ: the 4×4 byte state after round r, with S₀ = plaintext ⊕ K₀; Kᵣ: round key r",
            "assumptions": "State bytes are filled column by column, and all byte arithmetic is in GF(2⁸).",
            "example": "FIPS 197 Appendix B: S₀ = 193de3bea0f4e22b9ac68d2ae9f84808 and S₁ = a49c7ff2689f352b6b5bea43026a5049",
        },
    ],
    "lab": {
        "tool": "aes",
        "preset": {
            "keyHex": "2b7e151628aed2a6abf7158809cf4f3c",
            "plaintextHex": "3243f6a8885a308d313198a2e0370734",
            "flipBit": -1,
        },
        "title": "AES round visualizer: FIPS 197 Appendix B",
        "brief": (
            "Follow AES-128 from the FIPS 197 Appendix B plaintext to its ciphertext: the state after SubBytes, "
            "ShiftRows, MixColumns and AddRoundKey in every round, the eleven round keys, the effect of longer "
            "keys, and how one flipped plaintext bit spreads through the rounds."
        ),
    },
    "steps": [
        "Press **Run** with the preset. Check that the ciphertext is 3925841d02dc09fbdc118597196a0b32 and that "
        "the round-key list has 11 entries, from the cipher key to d014f9a8c9ee2589e13f0cc8b6630ca6.",
        "Press **Step** to walk through round 1. After SubBytes the first byte 19 has become d4; after "
        "ShiftRows the first column reads d4 bf 5d 30; after MixColumns it reads 04 66 81 e5; after "
        "AddRoundKey the state is a49c7ff2689f352b6b5bea43026a5049.",
        "Set **Flip plaintext bit** to 0 and press **Run**. Read the number of differing state bits per round: "
        "1 bit before round 1, at most 32 bits (one column) after round 1, and roughly half of the 128 bits "
        "from round 2 or 3 onward.",
        "Set **Flip plaintext bit** back to -1. Enter 000102030405060708090a0b0c0d0e0f in **Key (hex)** and "
        "00112233445566778899aabbccddeeff in **Plaintext (hex)**, then press **Run**: FIPS 197 Appendix C.1 "
        "gives 69c4e0d86a7b0430d8cdb78070b4c55a after 10 rounds.",
        "Extend **Key (hex)** to 000102030405060708090a0b0c0d0e0f1011121314151617 and press **Run** (AES-192, "
        "12 rounds, dda97ca4864cdfe06eaf70a0ec0d7191), then to the 32-byte key ending in 1c1d1e1f (AES-256, "
        "14 rounds, 8ea2b7ca516745bfeafc49904b496089).",
    ],
    "expected": (
        "With the preset the ciphertext is 3925841d02dc09fbdc118597196a0b32, as in FIPS 197 Appendix B. The "
        "state after the initial AddRoundKey is 193de3bea0f4e22b9ac68d2ae9f84808 (read column by column), round "
        "1 ends with a49c7ff2689f352b6b5bea43026a5049, round key 1 is a0fafe1788542cb123a339392a6c7605 and the "
        "last of the 11 round keys is d014f9a8c9ee2589e13f0cc8b6630ca6."
    ),
    "challenge": {
        "task": (
            "Build a small file encryption and decryption tool (a command-line program or script) on a trusted "
            "library: pyca/cryptography in Python or Web Crypto in a browser. It encrypts a file into a new "
            "file with AES-256-GCM, decrypts it back, and refuses to output anything for a modified file or a "
            "wrong key. Do not implement AES or GCM yourself."
        ),
        "acceptance": [
            "Uses AESGCM (pyca/cryptography) or crypto.subtle AES-GCM with a 256-bit key from a CSPRNG, or a key derived from a password with Argon2id (or PBKDF2-HMAC-SHA-256 with at least 600,000 iterations) and a random 16-byte salt.",
            "Generates a fresh random 96-bit nonce for every encryption and stores it, with the salt and a format version, in a file header.",
            "Passes the header and the original file name as associated data, so changing any header byte or renaming the file makes decryption fail.",
            "Decrypting a file with one flipped byte, a truncated tag or the wrong key raises an error and writes no plaintext file.",
            "A round-trip test shows decrypt(encrypt(f)) = f for an empty file, a 1-byte file and a file larger than 1 MiB, and two encryptions of the same file differ.",
            "Keys and passwords never appear in the encrypted file, in logs or in command-line arguments.",
        ],
    },
    "practice": [
        {
            "id": "crypto-symmetric-encryption-p1",
            "prompt": "In the FIPS 197 Appendix B trace, the first state column is d4 bf 5d 30 before MixColumns and 04 66 81 e5 after it. What does this show?",
            "options": [
                {"id": "a", "text": "Each MixColumns output byte depends on all four bytes of its column, so one changed byte affects the whole column"},
                {"id": "b", "text": "MixColumns only reorders the bytes inside a column"},
                {"id": "c", "text": "MixColumns is the step where the round key enters the state"},
                {"id": "d", "text": "MixColumns applies the S-box a second time to make the round non-linear"},
            ],
            "answerId": "a",
            "explanation": (
                "MixColumns multiplies the column by a fixed matrix over GF(2⁸): 04 = 02·d4 ⊕ 03·bf ⊕ 5d ⊕ 30 "
                "= b3 ⊕ da ⊕ 5d ⊕ 30. Every output byte mixes all four inputs, and ShiftRows then carries that "
                "spread to other columns. The key enters only in AddRoundKey, and only SubBytes is non-linear."
            ),
            "lessonId": "crypto-symmetric-encryption-2",
        },
        {
            "id": "crypto-symmetric-encryption-p2",
            "prompt": "A backup tool encrypts archives with AES-256-GCM under a key computed as SHA-256 of a four-digit PIN. How many guesses does an attacker with one archive need in the worst case?",
            "options": [
                {"id": "a", "text": "2²⁵⁶, because the key is 256 bits long"},
                {"id": "b", "text": "2¹²⁸, because Grover's algorithm halves the key length"},
                {"id": "c", "text": "2⁶⁴, the birthday bound of the 128-bit block"},
                {"id": "d", "text": "10,000, one per PIN, each tested by trying to decrypt and checking the tag"},
            ],
            "answerId": "d",
            "explanation": (
                "A key has no more entropy than its source. There are only 10⁴ PINs, and a GCM tag that verifies "
                "confirms the right guess. Real tools derive keys from passwords with a slow, salted function "
                "such as Argon2id and still need long passphrases."
            ),
            "lessonId": "crypto-symmetric-encryption-3",
        },
        {
            "id": "crypto-symmetric-encryption-p3",
            "prompt": "Why does the 128-bit AES block matter, compared with a 64-bit block cipher such as TDEA, when one key protects a lot of data?",
            "options": [
                {"id": "a", "text": "Repeated cipher blocks become likely only after about 2⁶⁴ blocks instead of about 2³² blocks (32 GiB), which puts birthday attacks such as Sweet32 out of reach"},
                {"id": "b", "text": "A 128-bit block makes the key 128 bits long"},
                {"id": "c", "text": "A 128-bit block removes the need for an IV or a nonce"},
                {"id": "d", "text": "Only 128-bit block ciphers can run in counter mode"},
            ],
            "answerId": "a",
            "explanation": (
                "By the birthday bound, an n-bit block cipher starts repeating blocks after about 2^(n/2) blocks "
                "under one key. For 64-bit blocks that is 32 GiB, which Sweet32 exploited against TDEA and "
                "Blowfish in TLS and VPN traffic; for AES it is about 2⁶⁴ blocks. Key length and IV rules are "
                "separate questions."
            ),
            "lessonId": "crypto-symmetric-encryption-1",
        },
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            {
                "id": "crypto-symmetric-encryption-e1",
                "prompt": "Mallory intercepts a message encrypted with a stream cipher and no MAC, and she knows it reads 'PAY 100'. What can she do without the key?",
                "options": [
                    {"id": "a", "text": "Nothing, because the ciphertext looks random without the key"},
                    {"id": "b", "text": "Recover the key by XORing the ciphertext with the plaintext"},
                    {"id": "c", "text": "Decrypt every other message sent under the same key with other nonces"},
                    {"id": "d", "text": "XOR the ciphertext with 'PAY 100' ⊕ 'PAY 900' so that it decrypts to 'PAY 900'"},
                ],
                "answerId": "d",
                "explanation": (
                    "Stream encryption is c = p ⊕ keystream, so XORing a known difference into c changes p by the "
                    "same difference. Knowing p reveals the keystream for this nonce only, not the key, and other "
                    "nonces use other keystreams. Only a MAC or an AEAD tag stops such changes."
                ),
                "lessonId": "crypto-symmetric-encryption-1",
            },
            {
                "id": "crypto-symmetric-encryption-e2",
                "prompt": "What do the round constants (Rcon) in the AES key expansion achieve?",
                "options": [
                    {"id": "a", "text": "They make each step of the key schedule different, so the rounds are not identical copies that slide attacks could exploit"},
                    {"id": "b", "text": "They hide the cipher key from cache-timing attacks"},
                    {"id": "c", "text": "They let decryption skip the key expansion"},
                    {"id": "d", "text": "They supply the non-linearity that SubBytes lacks"},
                ],
                "answerId": "a",
                "explanation": (
                    "Rcon holds powers of x in GF(2⁸) (01, 02, 04, …, 1b, 36) and is XORed into every Nk-th word. "
                    "Without it every group of key words would be derived the same way, and self-similar rounds "
                    "open the door to slide attacks. Non-linearity comes from SubWord and SubBytes, and Rcon gives "
                    "no side-channel protection."
                ),
                "lessonId": "crypto-symmetric-encryption-2",
            },
            {
                "id": "crypto-symmetric-encryption-e3",
                "prompt": "Data must stay confidential for 30 years, and the team worries about future quantum computers. Which symmetric choice is most reasonable?",
                "options": [
                    {"id": "a", "text": "Replace AES with RSA-4096 encryption for the bulk data"},
                    {"id": "b", "text": "Encrypt three times with AES-128 under the same key"},
                    {"id": "c", "text": "Keep AES-128 but double its number of rounds in a custom implementation"},
                    {"id": "d", "text": "Use AES-256 in an AEAD mode from a vetted library; Grover's search at most halves the effective key length in theory"},
                ],
                "answerId": "d",
                "explanation": (
                    "Generic quantum key search gives at most a square-root speedup, and its steps are sequential "
                    "and costly, so AES-256 keeps a wide margin. RSA falls to Shor's algorithm outright, triple "
                    "encryption under one key adds nothing, and a hand-modified AES is an unanalysed cipher."
                ),
                "lessonId": "crypto-symmetric-encryption-3",
            },
            {
                "id": "crypto-symmetric-encryption-e4",
                "prompt": "A service encrypts each 16-byte customer record separately with AES under one key, with no IV and no tag. What follows?",
                "options": [
                    {"id": "a", "text": "Nothing harmful, as long as the key is 256 bits long"},
                    {"id": "b", "text": "Equal records encrypt to equal ciphertexts, and an attacker can swap or replay records without detection"},
                    {"id": "c", "text": "The records cannot be decrypted, because there is no IV"},
                    {"id": "d", "text": "Only the record lengths leak, which is acceptable"},
                ],
                "answerId": "b",
                "explanation": (
                    "This is ECB: deterministic per block, so equality leaks, and with no tag nothing binds a block "
                    "to its position or detects a replay. A longer key changes neither. An AEAD mode with a unique "
                    "nonce per record and the record id as associated data fixes both problems."
                ),
                "lessonId": "crypto-symmetric-encryption-4",
            },
            {
                "id": "crypto-symmetric-encryption-e5",
                "prompt": "Your file tool uses AES-GCM, and one byte of an encrypted file changed on disk. What should decryption do?",
                "options": [
                    {"id": "a", "text": "Decrypt everything and mark the damaged 16-byte block"},
                    {"id": "b", "text": "Write the decrypted file and print a warning afterwards"},
                    {"id": "c", "text": "Reject the file with an authentication error and write no plaintext at all"},
                    {"id": "d", "text": "Retry with the following nonce values until the tag matches"},
                ],
                "answerId": "c",
                "explanation": (
                    "The GCM tag covers the whole ciphertext and the associated data, and decryption either returns "
                    "all of the plaintext or fails. Writing unverified plaintext hands attacker-controlled data to the "
                    "next program, and trying other nonces would just be a forgery search."
                ),
                "lessonId": "crypto-symmetric-encryption-4",
            },
        ],
    },
    "sources": [
        {"title": "NIST FIPS 197 (updated 2023): Advanced Encryption Standard (AES)", "url": "https://csrc.nist.gov/pubs/fips/197/final"},
        {"title": "NIST SP 800-38A: Recommendation for Block Cipher Modes of Operation: Methods and Techniques", "url": "https://csrc.nist.gov/pubs/sp/800/38/a/final"},
        {"title": "NIST SP 800-38D: Recommendation for Block Cipher Modes of Operation: Galois/Counter Mode (GCM) and GMAC", "url": "https://csrc.nist.gov/pubs/sp/800/38/d/final"},
        {"title": "RFC 8439: ChaCha20 and Poly1305 for IETF Protocols", "url": "https://www.rfc-editor.org/rfc/rfc8439"},
        {"title": "pyca/cryptography: Authenticated encryption (AESGCM)", "url": "https://cryptography.io/en/latest/hazmat/primitives/aead/"},
    ],
}

MODES = {
    "id": "crypto-encryption-modes",
    "version": 1,
    "order": 10,
    "level": "intermediate",
    "category": "symmetric",
    "title": "Block Cipher Modes and Authenticated Encryption",
    "summary": (
        "Why ECB leaks, how CBC chains blocks and CTR builds a keystream, how GCM adds an authentication tag, "
        "what IVs and nonces must guarantee, and how AEAD encrypts data while detecting any change to it or to "
        "its associated data."
    ),
    "difficulty": "Intermediate",
    "minutes": 100,
    "prerequisites": ["crypto-symmetric-encryption"],
    "objectives": [
        "Compute ECB, CBC and CTR blocks for the SP 800-38A examples and explain what each mode leaks",
        "Describe how GCM derives its hash key, its counter blocks and its authentication tag (SP 800-38D)",
        "State the IV and nonce requirements of CBC, CTR and GCM, including the 2³² limit for random GCM IVs",
        "Explain what GCM nonce reuse exposes: the XOR of the plaintexts and the authentication key H",
        "Use an AEAD interface with associated data and reject tampered messages without releasing plaintext",
    ],
    "lessons": [
        {
            "id": "crypto-encryption-modes-1",
            "title": "ECB and CBC modes",
            "paragraphs": [
                "SP 800-38A (2001) defines five confidentiality modes for a 128-bit block cipher: ECB, CBC, CFB, "
                "OFB and CTR. ECB encrypts every block independently: Cᵢ = E(K, Pᵢ). It needs no IV and decrypts "
                "in parallel, but it is deterministic per block, so equal plaintext blocks under one key always "
                "give equal ciphertext blocks. Images keep their outline, repeated records stay visibly "
                "repeated, and an attacker can cut, reorder or replay blocks without detection. The only "
                "acceptable use of ECB is a single block inside another construction, for example computing "
                "the GCM hash key H = E(K, 0¹²⁸); whole messages never use it.",
                "CBC chains the blocks: Cᵢ = E(K, Pᵢ ⊕ Cᵢ₋₁) with C₀ = IV, and decryption computes Pᵢ = "
                "D(K, Cᵢ) ⊕ Cᵢ₋₁. Equal plaintext blocks now give different ciphertext blocks, as long as the IV "
                "is unpredictable: SP 800-38A Appendix C asks for a fresh random IV or an IV made by encrypting a "
                "unique nonce. A predictable IV made the BEAST attack on TLS 1.0 possible. CBC only handles whole "
                "blocks, so messages are padded, usually with PKCS#7: append n bytes of value n, and a message "
                "that already fills its blocks gains a whole padding block. Encryption is serial; decryption "
                "can run in parallel.",
                "CBC has no integrity. Flipping a bit in Cᵢ garbles all of Pᵢ and flips the same bit of Pᵢ₊₁, "
                "so an attacker who knows the plaintext can edit the next block at will. Worse, if a receiver "
                "reveals whether the padding of a modified ciphertext was valid, through an error message or a "
                "timing difference, the padding-oracle attack (2002) decrypts whole messages byte by byte, with "
                "about 128 queries per byte on average. Lucky Thirteen later did the same through timing in "
                "TLS. CBC is acceptable only inside encrypt-then-MAC with a constant-time tag check, and modern "
                "protocols replace it with AEAD.",
            ],
            "example": (
                "SP 800-38A F.1.1 and F.2.1, AES-128 key K = 2b7e151628aed2a6abf7158809cf4f3c\n"
                "P1 = 6bc1bee22e409f96e93d7e117393172a   P2 = ae2d8a571e03ac9c9eb76fac45af8e51\n"
                "\n"
                "ECB  C1 = E(K, P1) = 3ad77bb40d7a3660a89ecaf32466ef97\n"
                "     C2 = E(K, P2) = f5d3d58503b9699de785895a96fdbaaf\n"
                "CBC  IV = 000102030405060708090a0b0c0d0e0f\n"
                "     P1 ⊕ IV = 6bc0bce12a459991e134741a7f9e1925  →  C1 = 7649abac8119b246cee98e9b12e9197d\n"
                "     P2 ⊕ C1 = d86421fb9f1a1eda505ee1375746972c  →  C2 = 5086cb9b507219ee95db113a917678b2\n"
                "\n"
                "PKCS#7: a 32-byte message gains 16 bytes of value 10 (hex), so its CBC ciphertext is 48 bytes"
            ),
            "pitfall": (
                "Using a counter, a timestamp or the last block of the previous message as the CBC IV. CBC needs "
                "an unpredictable IV; a predictable one lets an attacker who chooses plaintexts test guesses about "
                "earlier blocks, as BEAST did against TLS 1.0."
            ),
            "question": {
                "id": "crypto-encryption-modes-1-q",
                "prompt": "One bit of ciphertext block Cᵢ of an AES-CBC message is flipped in transit. What happens when the receiver decrypts?",
                "options": [
                    {"id": "a", "text": "Only the same bit of Pᵢ flips, and everything else decrypts correctly"},
                    {"id": "b", "text": "Pᵢ turns into random-looking bytes and the same bit flips in Pᵢ₊₁; all other blocks decrypt correctly"},
                    {"id": "c", "text": "Every block from Pᵢ to the end of the message decrypts to garbage"},
                    {"id": "d", "text": "Decryption stops with an authentication error"},
                ],
                "answerId": "b",
                "explanation": (
                    "Pᵢ = D(K, Cᵢ) ⊕ Cᵢ₋₁, so the changed Cᵢ passes through the block cipher and Pᵢ is garbled. "
                    "Pᵢ₊₁ = D(K, Cᵢ₊₁) ⊕ Cᵢ uses Cᵢ only through XOR, so exactly that bit flips. Later blocks are "
                    "unaffected, and plain CBC has no tag that could notice the change."
                ),
                "lessonId": "crypto-encryption-modes-1",
            },
            "checks": [
                {"fn": "aes.encryptBlock", "args": ["2b7e151628aed2a6abf7158809cf4f3c", "6bc1bee22e409f96e93d7e117393172a"], "expect": "3ad77bb40d7a3660a89ecaf32466ef97"},
                {"fn": "aes.encryptBlock", "args": ["2b7e151628aed2a6abf7158809cf4f3c", "ae2d8a571e03ac9c9eb76fac45af8e51"], "expect": "f5d3d58503b9699de785895a96fdbaaf"},
                {"fn": "aes.encryptBlock", "args": ["2b7e151628aed2a6abf7158809cf4f3c", "6bc0bce12a459991e134741a7f9e1925"], "expect": "7649abac8119b246cee98e9b12e9197d"},
                {"fn": "aes.encryptBlock", "args": ["2b7e151628aed2a6abf7158809cf4f3c", "d86421fb9f1a1eda505ee1375746972c"], "expect": "5086cb9b507219ee95db113a917678b2"},
            ],
        },
        {
            "id": "crypto-encryption-modes-2",
            "title": "CTR and GCM modes",
            "paragraphs": [
                "CTR mode turns a block cipher into a stream cipher. It encrypts a sequence of counter blocks "
                "T₁, T₂, … and XORs the outputs with the plaintext: Cᵢ = Pᵢ ⊕ E(K, Tᵢ). Decryption is the same "
                "operation, so only the encryption direction of AES is needed. Blocks can be processed in "
                "parallel or in any order, and the last keystream block is simply cut to the message length, so "
                "there is no padding and no padding oracle. The one requirement is strict: no counter block may "
                "ever repeat under the same key, across all messages. Like every stream cipher, CTR is "
                "malleable: a bit flipped in the ciphertext flips the same plaintext bit.",
                "GCM (SP 800-38D) combines CTR encryption with GHASH, a polynomial hash over GF(2¹²⁸). The hash "
                "key is H = E(K, 0¹²⁸). With the recommended 96-bit IV the pre-counter block is J₀ = IV ‖ 0³¹ ‖ 1, "
                "and the plaintext is encrypted in CTR mode starting from inc₃₂(J₀), which increments only the "
                "last 32 bits. GHASH absorbs the associated data A, the ciphertext C and a final block holding "
                "both lengths. The tag is T = MSB_t(GHASH_H(A, C) ⊕ E(K, J₀)). Masking the hash with E(K, J₀) "
                "makes the tag unpredictable, and it is also why each IV may be used only once.",
                "Tags may be 128, 120, 112, 104 or 96 bits long; SP 800-38D allows 64 and 32 bits only for "
                "special applications with strict limits, so use 128 bits. One invocation may process at most "
                "2³⁹ − 256 bits of plaintext, about 64 GiB, because the 32-bit block counter must not wrap. GCM "
                "is fast on processors with AES and carry-less multiplication instructions, which is why TLS 1.3 "
                "(RFC 9846), SSH and IPsec use it widely. ChaCha20-Poly1305 (RFC 8439) is the usual alternative "
                "on hardware without AES instructions, and it has the same nonce-uniqueness rule.",
            ],
            "example": (
                "CTR, SP 800-38A F.5.1 (K = 2b7e151628aed2a6abf7158809cf4f3c)\n"
                "  T1 = f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff   E(K, T1) = ec8cdf7398607cb0f2d21675ea9ea1e4\n"
                "  P1 = 6bc1bee22e409f96e93d7e117393172a   C1 = P1 ⊕ E(K, T1) = 874d6191b620e3261bef6864990db6ce\n"
                "\n"
                "GCM, Test Case 2 of the GCM specification: K = 0¹²⁸, IV = 0⁹⁶, P = 0¹²⁸, no associated data\n"
                "  H         = E(K, 00000000000000000000000000000000) = 66e94bd4ef8a2c3b884cfa59ca342b2e\n"
                "  J0        = 00000000000000000000000000000001   E(K, J0)        = 58e2fccefa7e3061367f1d57a4e7455a\n"
                "  inc32(J0) = 00000000000000000000000000000002   E(K, inc32(J0)) = 0388dace60b6a392f328c2b971b2fe78\n"
                "  C = P ⊕ E(K, inc32(J0)) = 0388dace60b6a392f328c2b971b2fe78\n"
                "  T = GHASH_H(A, C) ⊕ E(K, J0) = ab6e47d42cec13bdf53a67b21257bddf"
            ),
            "pitfall": (
                "Treating CTR or GCM ciphertext as protected against changes because it looks random. CTR alone "
                "is malleable bit for bit; only GCM's tag, checked before any plaintext is used, detects a change."
            ),
            "question": {
                "id": "crypto-encryption-modes-2-q",
                "prompt": "In GCM with a 96-bit IV, which block masks the GHASH value to form the tag, and which block encrypts the first plaintext block?",
                "options": [
                    {"id": "a", "text": "E(K, J₀) masks the tag; E(K, inc₃₂(J₀)) encrypts the first plaintext block"},
                    {"id": "b", "text": "H = E(K, 0¹²⁸) masks the tag; E(K, J₀) encrypts the first plaintext block"},
                    {"id": "c", "text": "The IV itself masks the tag; H encrypts the first plaintext block"},
                    {"id": "d", "text": "E(K, inc₃₂(J₀)) masks the tag; E(K, J₀) encrypts the first plaintext block"},
                ],
                "answerId": "a",
                "explanation": (
                    "J₀ = IV ‖ 0³¹ ‖ 1 is reserved for the tag mask, and the plaintext counter starts at inc₃₂(J₀). "
                    "Test Case 2 shows both: E(K, J₀) = 58e2fcce… and C = E(K, inc₃₂(J₀)) = 0388dace…. H is only "
                    "the GHASH key and never touches the plaintext."
                ),
                "lessonId": "crypto-encryption-modes-2",
            },
            "checks": [
                {"fn": "aes.encryptBlock", "args": ["2b7e151628aed2a6abf7158809cf4f3c", "f0f1f2f3f4f5f6f7f8f9fafbfcfdfeff"], "expect": "ec8cdf7398607cb0f2d21675ea9ea1e4"},
                {"fn": "aes.encryptBlock", "args": ["00000000000000000000000000000000", "00000000000000000000000000000000"], "expect": "66e94bd4ef8a2c3b884cfa59ca342b2e"},
                {"fn": "aes.encryptBlock", "args": ["00000000000000000000000000000000", "00000000000000000000000000000001"], "expect": "58e2fccefa7e3061367f1d57a4e7455a"},
                {"fn": "aes.encryptBlock", "args": ["00000000000000000000000000000000", "00000000000000000000000000000002"], "expect": "0388dace60b6a392f328c2b971b2fe78"},
            ],
        },
        {
            "id": "crypto-encryption-modes-3",
            "title": "Initialization vectors and nonces",
            "paragraphs": [
                "An IV (initialization vector) or nonce (number used once) makes the encryption of the same "
                "plaintext under the same key give a different ciphertext each time. The modes ask for "
                "different properties. CBC needs an unpredictable IV: random, or a unique nonce encrypted with "
                "the key. CTR and GCM need uniqueness only: the value may be public and even predictable, but "
                "it must never repeat under the same key. Neither IVs nor nonces are secret. They travel in the "
                "clear next to the ciphertext, usually as a prefix, and the receiver reads them from there.",
                "SP 800-38D recommends 96-bit IVs and allows two ways to build them. The deterministic "
                "construction joins a fixed field, such as a device or sender id, with an invocation counter, so "
                "uniqueness follows from never resetting the counter. The RBG-based construction draws random "
                "IVs; then the total number of invocations with one key must not exceed 2³², because q random "
                "96-bit values collide with probability about q²/2⁹⁷, which reaches about 2⁻³³ at q = 2³². IVs "
                "of other lengths are hashed into J₀ with GHASH and fall under the same 2³² limit. NIST has "
                "decided to revise SP 800-38D; Rev. 1 is at the pre-draft stage in 2026, so check for changes.",
                "Reusing a GCM nonce under one key is catastrophic in two ways. First, the CTR keystream repeats, "
                "so C₁ ⊕ C₂ = P₁ ⊕ P₂ and known text in one message exposes the other. Second, the two tags give "
                "an attacker a polynomial equation whose roots include the hash key H. This 'forbidden attack' "
                "recovers H, after which the attacker can compute valid tags for altered ciphertexts under any "
                "nonce for which one valid message was seen. Reuse happens through counters reset after a crash "
                "or restore, cloned virtual machines, weak random generators and senders sharing a key. "
                "Defences: per-sender counters, fresh keys per session (HKDF), or a misuse-resistant mode such as "
                "AES-GCM-SIV (RFC 8452).",
            ],
            "example": (
                "Two messages under the same key and nonce (the CTR keystream repeats)\n"
                "p1 = \"ATTACK AT DAWN. RETREAT AT DUSK.\"   p2 = \"MEET AT THE OLD MILL BY NOON!!!!\"\n"
                "c1 ⊕ c2 = p1 ⊕ p2 = 0c111115630a74610068016118026a001f0c181e65030d000f1b6f0a74726a0f\n"
                "(the key has cancelled out)\n"
                "\n"
                "Crib dragging: guess that p1 starts with \"ATTACK\"\n"
                "  \"ATTACK\"                  = 41545441434b\n"
                "  first 6 bytes of p1 ⊕ p2  = 0c111115630a\n"
                "  41545441434b ⊕ 0c111115630a = 4d4545542041 = \"MEET A\"   (6 bytes of p2 recovered)\n"
                "\n"
                "Random 96-bit nonces: Pr[a repeat] ≈ q²/2⁹⁷\n"
                "  q = 2³² messages under one key: 2⁶⁴/2⁹⁷ = 2⁻³³ ≈ 1.2 × 10⁻¹⁰ (the SP 800-38D limit)"
            ),
            "pitfall": (
                "Drawing random GCM nonces forever under one long-lived key. After 2³² messages the random-IV "
                "limit of SP 800-38D is reached; rotate keys well before that or use the counter-based "
                "(deterministic) construction."
            ),
            "question": {
                "id": "crypto-encryption-modes-3-q",
                "prompt": "A fleet of 5,000 devices shares one AES-GCM key, and each device numbers its messages with its own counter starting at 0, used directly as the 96-bit nonce. What is wrong?",
                "options": [
                    {"id": "a", "text": "Nothing; GCM nonces only need to be unpredictable, and the counters are hidden from outsiders"},
                    {"id": "b", "text": "The counters are too short to fill 96 bits"},
                    {"id": "c", "text": "Counters are allowed for CBC IVs but never for GCM nonces"},
                    {"id": "d", "text": "Different devices produce the same nonces under the same key, so keystreams repeat and the hash key H can be recovered"},
                ],
                "answerId": "d",
                "explanation": (
                    "GCM needs every (key, nonce) pair to be unique across all senders. Every device's message 0 "
                    "uses the same nonce. The deterministic construction must put a unique fixed field, such as the "
                    "device id, next to the counter, or each device needs its own key."
                ),
                "lessonId": "crypto-encryption-modes-3",
            },
            "checks": [
                {"fn": "encode.hex", "args": ["ATTACK"], "expect": "41545441434b"},
                {"fn": "encode.hex", "args": ["MEET A"], "expect": "4d4545542041"},
            ],
        },
        {
            "id": "crypto-encryption-modes-4",
            "title": "Authenticated encryption with associated data (AEAD)",
            "paragraphs": [
                "AEAD is the interface that modern protocols use (RFC 5116). Encryption takes a key, a nonce, "
                "the plaintext and associated data, and returns a ciphertext with a tag. Decryption takes the "
                "same key, nonce and associated data with the ciphertext, and returns either the whole plaintext "
                "or a single failure, never partial output. The plaintext stays confidential, and both the "
                "plaintext and the associated data are protected against modification. Associated data carries "
                "context that must stay readable but bound to the message: a protocol header, a record number, a "
                "file name or a key id. Changing any of it makes decryption fail.",
                "Before AEAD modes, engineers combined a cipher and a MAC by hand, and the order matters. "
                "Encrypt-then-MAC, with the MAC over the IV and ciphertext and checked before decrypting, is the "
                "generic composition with a security proof. MAC-then-encrypt, used by TLS up to version 1.2 with "
                "CBC, led to padding-oracle and Lucky Thirteen attacks, and encrypt-and-MAC can leak plaintext "
                "equality through a deterministic MAC. AES-GCM, ChaCha20-Poly1305 (RFC 8439) and AES-CCM build "
                "the right composition in, and TLS 1.3 (RFC 9846) allows only AEAD ciphers.",
                "Using AEAD correctly still takes discipline. Check the tag before acting on any plaintext, and "
                "do not stream decrypted data to the next program before verification. Compare tags in constant "
                "time; libraries do this for you. Keep the full 128-bit tag. Put everything the receiver relies "
                "on, such as message type, sequence number and sender, into the associated data or the "
                "plaintext. Report every failure the same way, so that error messages do not become an oracle. "
                "Limit the data per key, and remember that AEAD alone does not stop replay: the receiver needs "
                "sequence numbers or a record of nonces it has accepted.",
            ],
            "example": (
                "GCM specification Test Case 4 (AES-128, with associated data)\n"
                "K  = feffe9928665731c6d6a8f9467308308\n"
                "IV = cafebabefacedbaddecaf888\n"
                "A  = feedfacedeadbeeffeedfacedeadbeefabaddad2   (20 bytes, authenticated, not encrypted)\n"
                "P  = d9313225f88406e5a55909c5aff5269a86a7a9531534f7da2e4c303d8a318a72\n"
                "     1c3c0c95956809532fcf0e2449a6b525b16aedf5aa0de657ba637b39   (60 bytes)\n"
                "H        = E(K, 0¹²⁸) = b83b533708bf535d0aa6e52980d53b78\n"
                "E(K, J0) = 3247184b3c4f69a44dbcd22887bbb418   (the tag mask)\n"
                "C  = 42831ec2217774244b7221b784d0d49ce3aa212f2c02a4e035c17e2329aca12e\n"
                "     21d514b25466931c7d8f6a5aac84aa051ba30b396a0aac973d58e091   (60 bytes)\n"
                "T  = 5bc94fbc3221a5db94fae95ae7121a47\n"
                "Change one bit of A, C or T, or use another IV: decryption returns FAIL and no plaintext"
            ),
            "pitfall": (
                "Decrypting a large AEAD message in pieces and passing each piece on before the final tag check. "
                "Modified data then reaches the next program; buffer the message, or use a chunked format in "
                "which every chunk carries its own tag and position."
            ),
            "question": {
                "id": "crypto-encryption-modes-4-q",
                "prompt": "An AES-GCM message travels with the associated data 'to: alice'. An attacker changes it to 'to: mallory' and leaves the ciphertext and tag untouched. What happens at the receiver?",
                "options": [
                    {"id": "a", "text": "Decryption succeeds, because associated data is not encrypted"},
                    {"id": "b", "text": "Decryption succeeds, and the header is silently restored to 'to: alice'"},
                    {"id": "c", "text": "Decryption fails, because the tag also authenticates the associated data"},
                    {"id": "d", "text": "Only the first plaintext block is garbled"},
                ],
                "answerId": "c",
                "explanation": (
                    "GHASH absorbs the associated data before the ciphertext, so the tag depends on every bit of A. "
                    "Associated data is readable, not changeable: any edit makes the recomputed tag differ, and the "
                    "receiver gets a failure instead of plaintext."
                ),
                "lessonId": "crypto-encryption-modes-4",
            },
            "checks": [
                {"fn": "aes.encryptBlock", "args": ["feffe9928665731c6d6a8f9467308308", "00000000000000000000000000000000"], "expect": "b83b533708bf535d0aa6e52980d53b78"},
                {"fn": "aes.encryptBlock", "args": ["feffe9928665731c6d6a8f9467308308", "cafebabefacedbaddecaf88800000001"], "expect": "3247184b3c4f69a44dbcd22887bbb418"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "CBC encryption and decryption",
            "equation": "Cᵢ = E(K, Pᵢ ⊕ Cᵢ₋₁) with C₀ = IV;  Pᵢ = D(K, Cᵢ) ⊕ Cᵢ₋₁",
            "symbols": "Pᵢ, Cᵢ: plaintext and ciphertext block i; E, D: block cipher encryption and decryption under key K; IV: initialization vector",
            "assumptions": "The IV is unpredictable and fresh for every message; the message is padded to whole blocks (PKCS#7); integrity needs a separate MAC.",
            "example": "SP 800-38A F.2.1: C₁ = E(K, 6bc0bce12a459991e134741a7f9e1925) = 7649abac8119b246cee98e9b12e9197d",
        },
        {
            "title": "GCM tag",
            "equation": "T = MSB_t(GHASH_H(A, C) ⊕ E(K, J₀)), with H = E(K, 0¹²⁸) and J₀ = IV ‖ 0³¹ ‖ 1",
            "symbols": "A: associated data; C: ciphertext; H: hash key; J₀: pre-counter block; t: tag length in bits",
            "assumptions": "96-bit IV used once per key; t = 128 recommended; GHASH works in GF(2¹²⁸).",
            "example": "Test Case 1 (empty P and A): GHASH is 0, so T = E(K, J₀) = 58e2fccefa7e3061367f1d57a4e7455a",
        },
        {
            "title": "Random-nonce collision bound",
            "equation": "Pr[two of q random n-bit nonces are equal] ≈ q² / 2ⁿ⁺¹",
            "symbols": "q: number of messages under one key; n: nonce length in bits (96 for GCM)",
            "assumptions": "Nonces drawn independently and uniformly; the approximation holds while q² is much smaller than 2ⁿ.",
            "example": "q = 2³², n = 96: 2⁶⁴ / 2⁹⁷ = 2⁻³³ ≈ 1.2 × 10⁻¹⁰",
        },
    ],
    "lab": {
        "tool": "modes",
        "preset": {
            "demo": "ecb-image",
            "image": "logo",
            "message": "ATTACK AT DAWN. RETREAT AT DUSK.",
            "message2": "MEET AT THE OLD MILL BY NOON!!!!",
            "flipByte": 3,
            "crib": "ATTACK",
            "tamper": "none",
            "aad": "header:v1",
        },
        "title": "Block cipher modes: patterns, chaining, keystream reuse and tags",
        "brief": (
            "Compare ECB, CBC and CTR on a 32×32 image, flip one CBC ciphertext byte, encrypt two messages with "
            "a reused CTR keystream and recover text by crib dragging, then tamper with an AES-GCM message and "
            "watch authentication fail."
        ),
    },
    "steps": [
        "With **Demonstration** set to ecb-image and **Image** set to logo, press **Run**. Compare the three "
        "pictures: ECB keeps the outline of the logo, while CBC and CTR look like uniform noise.",
        "Change **Image** to stripes and then to checker, pressing **Run** each time. ECB repeats a ciphertext "
        "block wherever the image repeats a 16-byte block, so the pattern survives encryption.",
        "Set **Demonstration** to cbc-flip, keep **Flip ciphertext byte** at 3 and press **Run**. The block that "
        "holds the flipped byte decrypts to garbage, the same position in the next block changes by exactly the "
        "flipped bits, and CBC reports no error.",
        "Set **Demonstration** to ctr-reuse and press **Run**. **Message** and **Second message** share one key "
        "and counter, so c₁ ⊕ c₂ equals p₁ ⊕ p₂ and starts 0c111115630a. The **Crib** ATTACK at offset 0 "
        "reveals MEET A from the second message.",
        "Set **Demonstration** to gcm-tamper with **Tamper with** set to none and press **Run**: the message "
        "verifies and decrypts. Then choose ciphertext, aad, tag and nonce in **Tamper with** in turn: every run "
        "fails authentication and shows no plaintext.",
        "Set **Tamper with** back to none, change **Associated data** to header:v2 and press **Run**. Sender and "
        "receiver use the same associated data, so it verifies again: associated data is authenticated, not "
        "secret.",
    ],
    "expected": (
        "With the preset (ecb-image, logo) the ECB picture still shows the outline of the logo, because equal "
        "16-byte blocks of pixels encrypt to equal ciphertext blocks under the teaching key, while the CBC and "
        "CTR pictures show no visible structure."
    ),
    "challenge": {
        "task": (
            "Develop a small authenticated-encryption tool for messages or records with AES-GCM or "
            "ChaCha20-Poly1305 from a vetted library (pyca/cryptography, Web Crypto or libsodium). It encrypts "
            "data with its context bound as associated data and detects every unauthorized modification before "
            "any plaintext is used."
        ),
        "acceptance": [
            "Uses a library AEAD (AESGCM, ChaCha20Poly1305 or crypto.subtle AES-GCM) with a 256-bit key and the full 128-bit tag; no hand-built mode or MAC.",
            "Nonces are 96 bits and never repeat under a key: a sender id plus a per-sender counter, or random nonces with the key rotated long before 2³² messages; a short design note explains the choice.",
            "Binds the context (format version, sender, recipient, message number) as associated data, and the receiver rejects a message whose context does not match.",
            "A test suite flips one bit in the ciphertext, the tag, the nonce and the associated data in turn and also truncates a message; every case fails with the same generic error and returns no plaintext.",
            "A replay test shows that the receiver rejects a message number it has already accepted.",
            "The design note explains why a reused nonce would expose P₁ ⊕ P₂ and the GHASH key H.",
        ],
    },
    "practice": [
        {
            "id": "crypto-encryption-modes-p1",
            "prompt": "An image with large single-colour areas is encrypted with AES in ECB mode. Why is its outline still visible?",
            "options": [
                {"id": "a", "text": "ECB leaves every fourth byte of the image unencrypted"},
                {"id": "b", "text": "The image header is encrypted with a different key from the pixels"},
                {"id": "c", "text": "Equal 16-byte plaintext blocks encrypt to equal ciphertext blocks under one key, so uniform areas stay uniform"},
                {"id": "d", "text": "AES-128 is too short for images; AES-256 would hide the outline"},
            ],
            "answerId": "c",
            "explanation": (
                "ECB is a fixed codebook per key: identical inputs give identical outputs. Regions of identical "
                "pixels become regions of identical ciphertext blocks, so edges between regions remain. A longer "
                "key gives a different codebook with the same weakness."
            ),
            "lessonId": "crypto-encryption-modes-1",
        },
        {
            "id": "crypto-encryption-modes-p2",
            "prompt": "Which statement about IV and nonce requirements is correct?",
            "options": [
                {"id": "a", "text": "CBC and GCM both require the IV to be kept secret, like the key"},
                {"id": "b", "text": "CBC needs an unpredictable IV; GCM needs a nonce that is unique under the key and may be a counter"},
                {"id": "c", "text": "GCM nonces must be random; counters are forbidden"},
                {"id": "d", "text": "A CBC IV is best taken from a counter that starts at 0 for every message"},
            ],
            "answerId": "b",
            "explanation": (
                "CBC's security against chosen-plaintext attacks needs IVs the attacker cannot predict (SP "
                "800-38A Appendix C). GCM only needs uniqueness, and SP 800-38D's deterministic construction is "
                "exactly a fixed field plus a counter. In both modes the IV is public."
            ),
            "lessonId": "crypto-encryption-modes-3",
        },
        {
            "id": "crypto-encryption-modes-p3",
            "prompt": "Why does CTR mode need no padding?",
            "options": [
                {"id": "a", "text": "AES in CTR mode works on 1-byte blocks"},
                {"id": "b", "text": "The authentication tag takes the place of the padding"},
                {"id": "c", "text": "CTR can only encrypt messages whose length is a multiple of 16 bytes"},
                {"id": "d", "text": "It XORs the plaintext with keystream, and the last keystream block is simply cut to the message length"},
            ],
            "answerId": "d",
            "explanation": (
                "CTR never feeds plaintext into the block cipher; AES only encrypts counter blocks. The ciphertext "
                "is plaintext XOR keystream, byte for byte, so any length works. That also removes the padding "
                "oracle that troubles CBC."
            ),
            "lessonId": "crypto-encryption-modes-2",
        },
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            {
                "id": "crypto-encryption-modes-e1",
                "prompt": "A server decrypts AES-CBC records protected with MAC-then-encrypt and answers 'bad padding' and 'bad MAC' with different errors. What can an attacker do?",
                "options": [
                    {"id": "a", "text": "Decrypt records byte by byte by sending modified ciphertexts and watching which error comes back"},
                    {"id": "b", "text": "Nothing, because the MAC protects every record"},
                    {"id": "c", "text": "Read the AES key directly from the error messages"},
                    {"id": "d", "text": "Learn only the record lengths"},
                ],
                "answerId": "a",
                "explanation": (
                    "The padding check runs before the MAC check, so the error type tells the attacker whether a "
                    "forged last block had valid padding. Each answer reveals one byte relation, and about 128 "
                    "queries per byte decrypt the record. Encrypt-then-MAC or an AEAD mode removes the oracle."
                ),
                "lessonId": "crypto-encryption-modes-1",
            },
            {
                "id": "crypto-encryption-modes-e2",
                "prompt": "Two services exchange messages with AES-CTR, unique counters and no MAC. Which attack remains possible?",
                "options": [
                    {"id": "a", "text": "Recovering the key by XORing two ciphertexts"},
                    {"id": "b", "text": "Seeing repeated plaintext blocks, as in ECB"},
                    {"id": "c", "text": "Flipping ciphertext bits to make predictable changes, such as an amount, that go undetected"},
                    {"id": "d", "text": "Reading plaintext through keystream reuse"},
                ],
                "answerId": "c",
                "explanation": (
                    "With unique counters the keystream never repeats and CTR does not leak equal blocks, but "
                    "C = P ⊕ keystream is malleable: XORing a difference into C changes P by the same difference. "
                    "Only a tag, as in GCM, detects it."
                ),
                "lessonId": "crypto-encryption-modes-2",
            },
            {
                "id": "crypto-encryption-modes-e3",
                "prompt": "A service sends 2³⁴ messages under one AES-GCM key with random 96-bit nonces. What is the problem?",
                "options": [
                    {"id": "a", "text": "None, because 96-bit nonces cannot collide"},
                    {"id": "b", "text": "It exceeds the 2³² random-IV limit of SP 800-38D; the chance of a repeated nonce grows to about 2⁻²⁹, so the key must be rotated earlier"},
                    {"id": "c", "text": "GCM's 32-bit block counter wraps after 2³² messages and corrupts the data"},
                    {"id": "d", "text": "The tags become shorter after 2³² messages"},
                ],
                "answerId": "b",
                "explanation": (
                    "q²/2⁹⁷ with q = 2³⁴ gives 2⁶⁸/2⁹⁷ = 2⁻²⁹, sixteen times the collision probability at the SP "
                    "800-38D limit of 2³² invocations. One repeat exposes P₁ ⊕ P₂ and the hash key H. The 32-bit "
                    "block counter limits the length of each message, not the number of messages."
                ),
                "lessonId": "crypto-encryption-modes-3",
            },
            {
                "id": "crypto-encryption-modes-e4",
                "prompt": "Which data belongs in the associated data of an AEAD message rather than in the plaintext?",
                "options": [
                    {"id": "a", "text": "The encryption key, so the receiver can find it"},
                    {"id": "b", "text": "A password the receiver must keep confidential"},
                    {"id": "c", "text": "The tag, so that it is authenticated too"},
                    {"id": "d", "text": "Header fields such as version, record number and recipient id that routers must read but nobody may change"},
                ],
                "answerId": "d",
                "explanation": (
                    "Associated data is sent in the clear but covered by the tag, which fits routing and context "
                    "fields. Secrets belong in the plaintext or nowhere in the message, and the tag is the output of "
                    "the authentication, not an input to it."
                ),
                "lessonId": "crypto-encryption-modes-4",
            },
            {
                "id": "crypto-encryption-modes-e5",
                "prompt": "Two messages were sent with the same AES-GCM key and the same nonce. Besides the confidentiality of those two messages, what is lost?",
                "options": [
                    {"id": "a", "text": "The GHASH key H can be recovered, so the attacker can forge valid tags under nonces for which a valid message was seen"},
                    {"id": "b", "text": "Nothing else; the tags stay unforgeable"},
                    {"id": "c", "text": "The AES key K is recovered directly from the two ciphertexts"},
                    {"id": "d", "text": "Only the lengths of future messages"},
                ],
                "answerId": "a",
                "explanation": (
                    "The two tags share the mask E(K, J₀), so their XOR is a known polynomial in H whose roots an "
                    "attacker can find. With H and one valid message per nonce, tags for altered ciphertexts follow. "
                    "K itself stays unknown, but authentication is gone."
                ),
                "lessonId": "crypto-encryption-modes-3",
            },
        ],
    },
    "sources": [
        {"title": "NIST SP 800-38A: Recommendation for Block Cipher Modes of Operation: Methods and Techniques", "url": "https://csrc.nist.gov/pubs/sp/800/38/a/final"},
        {"title": "NIST SP 800-38D: Recommendation for Block Cipher Modes of Operation: Galois/Counter Mode (GCM) and GMAC", "url": "https://csrc.nist.gov/pubs/sp/800/38/d/final"},
        {"title": "RFC 5116: An Interface and Algorithms for Authenticated Encryption", "url": "https://www.rfc-editor.org/rfc/rfc5116"},
        {"title": "RFC 8452: AES-GCM-SIV: Nonce Misuse-Resistant Authenticated Encryption", "url": "https://www.rfc-editor.org/rfc/rfc8452"},
        {"title": "RFC 8439: ChaCha20 and Poly1305 for IETF Protocols", "url": "https://www.rfc-editor.org/rfc/rfc8439"},
    ],
}

PUBLIC_KEY = {
    "id": "crypto-public-key",
    "version": 1,
    "order": 11,
    "level": "intermediate",
    "category": "public-key",
    "title": "Public-Key Cryptography",
    "summary": (
        "Public and private keys, the number theory behind RSA, textbook RSA encryption and why it needs OAEP "
        "padding, and a first look at elliptic curves, worked through with the toy key p = 61, q = 53 and a "
        "real RSA-OAEP run."
    ),
    "difficulty": "Intermediate",
    "minutes": 100,
    "prerequisites": ["crypto-number-theory"],
    "objectives": [
        "Explain how a key pair separates encryption from decryption and why public keys must be authenticated",
        "Compute an RSA key pair from p, q and e, including φ(n), d and the CRT parameters",
        "Encrypt and decrypt with textbook RSA and show why it is deterministic and malleable without OAEP",
        "Add and double points on a small elliptic curve and compare ECC and RSA key sizes",
        "Use RSA-OAEP and hybrid encryption from a library and plan for the NIST IR 8547 transition dates",
    ],
    "lessons": [
        {
            "id": "crypto-public-key-1",
            "title": "Public keys and private keys",
            "paragraphs": [
                "Symmetric encryption needs both parties to share a secret key first, and a group of n people "
                "needs n(n − 1)/2 such keys. Public-key (asymmetric) cryptography splits the key in two. The "
                "public key can be published: anyone can use it to encrypt a message or to verify a signature. "
                "The private key stays with its owner, who alone can decrypt or sign. Security rests on a "
                "trapdoor one-way problem: computing with the public key is easy, but inverting it without the "
                "private key is believed infeasible, such as factoring a 3072-bit RSA modulus or computing a "
                "discrete logarithm on an elliptic curve.",
                "Public-key operations are slow and work on short inputs. RSA-3072 encrypts at most a few "
                "hundred bytes per operation and is thousands of times slower than AES. Real systems therefore "
                "use hybrid encryption: a fresh random symmetric key encrypts the data with an AEAD mode, and "
                "the public-key step only protects that key, either by RSA-OAEP encryption or by key agreement "
                "such as ECDH or a key-encapsulation mechanism (KEM). TLS 1.3, encrypted e-mail (OpenPGP and "
                "S/MIME) and secure messengers all follow this pattern.",
                "A public key solves the secrecy problem but not the authenticity problem. If an attacker can "
                "replace Bob's public key with their own, Alice encrypts to the attacker. Public keys must "
                "therefore be authenticated: by a certificate signed by an authority, by a fingerprint compared "
                "over another channel, or by trust on first use (course 12). The private key must stay private "
                "for its whole life: generate it on the device that uses it, protect it with access controls or "
                "hardware, and never send it over a network. A leaked private key exposes every past message "
                "encrypted to it unless the protocol has forward secrecy.",
            ],
            "example": (
                "Key distribution for a team of 100 people\n"
                "  pairwise symmetric keys: 100 × 99 / 2 = 4950 shared secrets to create and protect\n"
                "  public-key:              100 key pairs; each person publishes one public key\n"
                "\n"
                "Toy RSA key pair (teaching values, never a real key)\n"
                "  public key   (n, e) = (3233, 17)    anyone encrypts:      c = m^17 mod 3233\n"
                "  private key  d = 2753               only the owner decrypts: m = c^2753 mod 3233\n"
                "  m = 65:  65^17 mod 3233 = 2790,  2790^2753 mod 3233 = 65"
            ),
            "pitfall": (
                "Trusting a public key because it arrived with the message or from a directory nobody "
                "authenticates. An attacker who swaps in their own public key reads everything; verify keys "
                "through certificates or fingerprints."
            ),
            "question": {
                "id": "crypto-public-key-1-q",
                "prompt": "Why do real systems encrypt a file with AES and use RSA or ECDH only to protect the AES key?",
                "options": [
                    {"id": "a", "text": "RSA cannot encrypt binary data, only text"},
                    {"id": "b", "text": "Public-key operations are slow and limited to short inputs, so a random symmetric key protects the data and the public-key step protects that key"},
                    {"id": "c", "text": "AES is more secure than RSA at every key size"},
                    {"id": "d", "text": "Encrypting the data itself with RSA would reveal the private key"},
                ],
                "answerId": "b",
                "explanation": (
                    "This is hybrid encryption. RSA-2048 with OAEP carries at most 190 bytes per operation and is "
                    "far slower than AES, while an AEAD mode handles any length quickly and detects tampering. The "
                    "public-key step solves key distribution for one short key."
                ),
                "lessonId": "crypto-public-key-1",
            },
            "checks": [
                {"fn": "math.modPow", "args": ["65", "17", "3233"], "expect": "2790"},
                {"fn": "math.modPow", "args": ["2790", "2753", "3233"], "expect": "65"},
                {"fn": "math.modInverse", "args": ["17", "3120"], "expect": "2753"},
            ],
        },
        {
            "id": "crypto-public-key-2",
            "title": "RSA mathematical foundations",
            "paragraphs": [
                "RSA (Rivest, Shamir and Adleman, 1977) works modulo n = p·q, the product of two large secret "
                "primes. Euler's totient φ(n) = (p − 1)(q − 1) counts the integers below n that are coprime to "
                "n, and Euler's theorem says m^φ(n) ≡ 1 (mod n) for every m coprime to n. The public exponent e "
                "must satisfy gcd(e, φ(n)) = 1, and the private exponent d is its inverse, e·d ≡ 1 (mod φ(n)), "
                "found with the extended Euclidean algorithm. Then (mᵉ)ᵈ = m^(1 + k·φ(n)) ≡ m (mod n), which is "
                "why decryption undoes encryption. By the Chinese remainder theorem the identity also holds "
                "for the rare m that share a factor with n.",
                "Security rests on factoring. Anyone who factors n learns φ(n) and then d, so p and q must be "
                "large, random, independent and secret. A 2048-bit modulus is the current minimum (about 112-bit "
                "security) and 3072 bits give about 128-bit security (SP 800-57 Part 1). The primes must not be "
                "close together, or Fermat's method finds them; they must come from a strong random generator, "
                "because keys that share a prime fall to a simple gcd; and d must not be small, or Wiener's "
                "attack recovers it. FIPS 186-5 computes d modulo λ(n) = lcm(p − 1, q − 1), which gives a "
                "smaller d that works the same way.",
                "Implementations speed up decryption with the Chinese remainder theorem (CRT). They store dP = d "
                "mod (p − 1), dQ = d mod (q − 1) and qInv = q⁻¹ mod p, compute m₁ = c^dP mod p and m₂ = c^dQ mod "
                "q, and recombine with h = qInv·(m₁ − m₂) mod p and m = m₂ + h·q. Working with numbers of half "
                "the size makes decryption about four times faster. CRT also creates a risk: if a hardware fault "
                "corrupts one half, the faulty output reveals a prime factor through a gcd (a fault attack "
                "published in 1997), so libraries check each result before releasing it.",
            ],
            "example": (
                "Toy key: p = 61, q = 53, e = 17 (teaching values only)\n"
                "n = 61 × 53 = 3233             factorization 53 × 61\n"
                "φ(n) = 60 × 52 = 3120          3120 = 2^4 × 3 × 5 × 13, gcd(17, 3120) = 1\n"
                "Extended Euclid on (3120, 17):\n"
                "  3120 = 183 × 17 + 9\n"
                "    17 = 1 × 9 + 8\n"
                "     9 = 1 × 8 + 1\n"
                "  1 = 2 × 3120 − 367 × 17, so d = −367 + 3120 = 2753\n"
                "Check: 17 × 2753 = 46801 = 15 × 3120 + 1\n"
                "λ(n) = lcm(60, 52) = 780 and 17⁻¹ mod 780 = 413 (the FIPS 186-5 form of d)\n"
                "CRT: dP = 2753 mod 60 = 53, dQ = 2753 mod 52 = 49, qInv = 53⁻¹ mod 61 = 38"
            ),
            "pitfall": (
                "Choosing e without checking gcd(e, φ(n)) = 1. With p = 61 and q = 53, φ(n) = 3120 is divisible "
                "by 3, so e = 3 has no inverse and no private key exists; key generators choose primes with "
                "gcd(e, p − 1) = gcd(e, q − 1) = 1."
            ),
            "question": {
                "id": "crypto-public-key-2-q",
                "prompt": "Why does knowing the factors p and q of an RSA modulus let anyone compute the private exponent d?",
                "options": [
                    {"id": "a", "text": "Because d always equals p + q − 1"},
                    {"id": "b", "text": "Because the public key stores p in its lowest bits"},
                    {"id": "c", "text": "Because p and q give φ(n) = (p − 1)(q − 1), and d is the inverse of e modulo φ(n), which the extended Euclidean algorithm finds quickly"},
                    {"id": "d", "text": "Because d = n mod e for every RSA key"},
                ],
                "answerId": "c",
                "explanation": (
                    "The public key (n, e) hides d only because φ(n) is unknown. With p and q, φ(n) is one "
                    "multiplication away, and the extended Euclidean algorithm inverts e in a few steps, as the "
                    "trace for 17 and 3120 shows. That is why RSA's security is tied to factoring."
                ),
                "lessonId": "crypto-public-key-2",
            },
            "checks": [
                {"fn": "math.factorize", "args": ["3233"], "expect": "53 × 61"},
                {"fn": "math.totient", "args": ["3233"], "expect": "3120"},
                {"fn": "math.factorize", "args": ["3120"], "expect": "2^4 × 3 × 5 × 13"},
                {"fn": "math.gcd", "args": ["17", "3120"], "expect": "1"},
                {"fn": "math.modInverse", "args": ["17", "3120"], "expect": "2753"},
                {"fn": "math.modInverse", "args": ["17", "780"], "expect": "413"},
                {"fn": "math.mod", "args": ["2753", "60"], "expect": "53"},
                {"fn": "math.mod", "args": ["2753", "52"], "expect": "49"},
                {"fn": "math.modInverse", "args": ["53", "61"], "expect": "38"},
            ],
        },
        {
            "id": "crypto-public-key-3",
            "title": "RSA encryption and decryption",
            "paragraphs": [
                "Textbook RSA encrypts a number 0 ≤ m < n as c = mᵉ mod n and decrypts with m = cᵈ mod n. Both "
                "use square-and-multiply: read the exponent bits from the left, square for every bit and also "
                "multiply by the base for every 1 bit, so a 3072-bit exponent costs about 3072 squarings instead "
                "of an astronomical number of multiplications. The usual public exponent is e = 65537 = 2¹⁶ + 1, "
                "which needs only 16 squarings and one multiplication. Encryption and signature verification are "
                "therefore fast, while decryption with a full-size d is much slower.",
                "Textbook RSA is not secure encryption. It is deterministic, so an attacker who can guess the "
                "message encrypts each candidate with the public key and compares. It is malleable: c·2ᵉ mod n "
                "decrypts to 2m mod n, so ciphertexts can be transformed without the key. With a small e and a "
                "short message, mᵉ can be smaller than n; then no reduction happens, and an ordinary integer "
                "e-th root returns m. The same message encrypted with e = 3 for three recipients can also be "
                "recovered with the CRT (the broadcast attack).",
                "Real RSA encryption pads the message first. OAEP (RSAES-OAEP in RFC 8017) mixes the message "
                "with a random seed through hash-based masks, so every encryption of the same message differs "
                "and altered ciphertexts are rejected during decoding. With a 2048-bit key (256 bytes) and "
                "SHA-256, OAEP carries at most 256 − 2·32 − 2 = 190 bytes. The older PKCS#1 v1.5 encryption "
                "padding falls to a padding-oracle attack published in 1998 and should not be used in new "
                "designs. Use a library's RSA-OAEP only for short secrets such as a wrapped key, and plan ahead: "
                "NIST IR 8547 deprecates RSA after 2030 and disallows it after 2035.",
            ],
            "example": (
                "Encrypt m = 65 with (n, e) = (3233, 17); 17 = 10001 in binary\n"
                "  bit 1: 1 × 65 = 65            bit 0: 65² ≡ 992           bit 0: 992² ≡ 1232\n"
                "  bit 0: 1232² ≡ 1547           bit 1: 1547² ≡ 789, then 789 × 65 ≡ 2790   (all mod 3233)\n"
                "  c = 65^17 mod 3233 = 2790;  decryption: 2790^2753 mod 3233 = 65\n"
                "With CRT: m₁ = 2790^53 mod 61 = 4, m₂ = 2790^49 mod 53 = 12,\n"
                "  h = 38 × (4 − 12 + 61) mod 61 = 2014 mod 61 = 1, m = 12 + 1 × 53 = 65\n"
                "\n"
                "Textbook weaknesses\n"
                "  deterministic: 65 encrypts to 2790 every time\n"
                "  malleable:     2^17 mod 3233 = 1752; 2790 × 1752 mod 3233 = 3017, which decrypts to 130 = 2 × 65\n"
                "  small e:       n = 1013 × 1019 = 1032247, e = 3, m = 42: c = 42³ mod n = 74088 = 42³ exactly,\n"
                "                 so the ordinary cube root of 74088 gives 42 without the key"
            ),
            "pitfall": (
                "Encrypting messages directly with textbook RSA. Without OAEP, equal messages give equal "
                "ciphertexts, ciphertexts can be multiplied into new valid ones, and short messages with a small "
                "e fall to an ordinary root."
            ),
            "question": {
                "id": "crypto-public-key-3-q",
                "prompt": "Voters encrypt 'yes' or 'no' with textbook RSA under the election's public key. Why can an observer learn every vote?",
                "options": [
                    {"id": "a", "text": "Textbook RSA is deterministic, so the observer encrypts 'yes' and 'no' with the public key and compares the results"},
                    {"id": "b", "text": "The observer can factor any RSA modulus quickly"},
                    {"id": "c", "text": "RSA ciphertexts reveal the length of the private key"},
                    {"id": "d", "text": "Messages shorter than the modulus are sent without encryption"},
                ],
                "answerId": "a",
                "explanation": (
                    "With only two possible messages, an attacker who has the public key computes both ciphertexts "
                    "and matches them. OAEP's random seed makes each encryption different, which defeats this "
                    "guess-and-compare attack without any factoring."
                ),
                "lessonId": "crypto-public-key-3",
            },
            "checks": [
                {"fn": "math.modPow", "args": ["65", "2", "3233"], "expect": "992"},
                {"fn": "math.modPow", "args": ["65", "4", "3233"], "expect": "1232"},
                {"fn": "math.modPow", "args": ["65", "8", "3233"], "expect": "1547"},
                {"fn": "math.modPow", "args": ["65", "16", "3233"], "expect": "789"},
                {"fn": "math.modPow", "args": ["65", "17", "3233"], "expect": "2790"},
                {"fn": "math.modPow", "args": ["2790", "2753", "3233"], "expect": "65"},
                {"fn": "math.modPow", "args": ["2790", "53", "61"], "expect": "4"},
                {"fn": "math.modPow", "args": ["2790", "49", "53"], "expect": "12"},
                {"fn": "math.mod", "args": ["2014", "61"], "expect": "1"},
                {"fn": "math.modPow", "args": ["2", "17", "3233"], "expect": "1752"},
                {"fn": "math.mod", "args": ["4888080", "3233"], "expect": "3017"},
                {"fn": "math.modPow", "args": ["3017", "2753", "3233"], "expect": "130"},
                {"fn": "math.factorize", "args": ["1032247"], "expect": "1013 × 1019"},
                {"fn": "math.modPow", "args": ["42", "3", "1032247"], "expect": "74088"},
            ],
        },
        {
            "id": "crypto-public-key-4",
            "title": "Elliptic curve cryptography fundamentals",
            "paragraphs": [
                "An elliptic curve over a prime field F_p is the set of points (x, y) with y² = x³ + ax + b (mod "
                "p), plus a point at infinity O that acts as zero. Two points add by the chord-and-tangent rule: "
                "draw the line through P and Q, take its third intersection with the curve and reflect it across "
                "the x-axis. With the slope λ = (y₂ − y₁)/(x₂ − x₁), or λ = (3x₁² + a)/(2y₁) when doubling a "
                "point, the sum is x₃ = λ² − x₁ − x₂ and y₃ = λ(x₁ − x₃) − y₁, all modulo p. Division means "
                "multiplying by a modular inverse.",
                "The points form a group, and scalar multiplication kP = P + P + … + P is computed with "
                "double-and-add in about log₂ k steps. Going back from kP to k is the elliptic-curve discrete "
                "logarithm problem (ECDLP). For well-chosen curves the best known attacks take about √n steps, "
                "where n is the order of the group, so a 256-bit curve gives about 128-bit security. RSA needs a "
                "3072-bit modulus for the same level, because factoring has faster, sub-exponential algorithms. "
                "Small keys and fast operations are why ECDH key agreement (X25519, P-256) and ECDSA or EdDSA "
                "signatures dominate modern protocols.",
                "Curves must be chosen with care: the group order needs a large prime factor, and anomalous or "
                "pairing-friendly curves allow special attacks. Use standard curves (P-256 and the others in SP "
                "800-186, Curve25519 and Curve448 in RFC 7748) through a vetted library, and validate received "
                "points, because invalid-curve points can leak a private key. ECC is not post-quantum: Shor's "
                "algorithm solves the ECDLP as easily as it factors, so NIST IR 8547 puts ECDH and ECDSA on the "
                "same timeline as RSA, deprecated after 2030 and disallowed after 2035. Course 17 studies "
                "elliptic curves in depth.",
            ],
            "example": (
                "Toy curve y² = x³ + 2x + 3 over F₉₇ (teaching values; the whole group has 100 points)\n"
                "P = (3, 6): 6² = 36 and 3³ + 2·3 + 3 = 36, so P lies on the curve\n"
                "Double P:\n"
                "  λ = (3·3² + 2) · (2·6)⁻¹ = 29 · 12⁻¹ (mod 97), and 12⁻¹ mod 97 = 89\n"
                "  λ = 29 · 89 = 2581 ≡ 59 (mod 97)\n"
                "  x₃ = 59² − 2·3 = 3475 ≡ 80 (mod 97)\n"
                "  y₃ = 59 · (3 − 80) − 6 ≡ 59 · 20 − 6 = 1174 ≡ 10 (mod 97)\n"
                "2P = (80, 10); P has order 5, so 5P = O (far too small for real use)\n"
                "\n"
                "Equal security levels (SP 800-57 Part 1): 128 bits = AES-128 = 256-bit curve = 3072-bit RSA"
            ),
            "pitfall": (
                "Implementing curve arithmetic or choosing curve parameters yourself. Home-made curves can have "
                "weak group orders, and code that skips point validation or is not constant-time leaks keys; use "
                "X25519 or P-256 from a vetted library."
            ),
            "question": {
                "id": "crypto-public-key-4-q",
                "prompt": "Why does a 256-bit elliptic-curve key give about the same security as a 3072-bit RSA key?",
                "options": [
                    {"id": "a", "text": "Elliptic-curve keys are always used twice, which doubles their strength"},
                    {"id": "b", "text": "RSA keys consist mostly of padding"},
                    {"id": "c", "text": "Elliptic curves resist quantum computers, so they need fewer bits"},
                    {"id": "d", "text": "The best known ECDLP attacks need about √n steps (about 2¹²⁸ for a 256-bit group), while factoring has faster sub-exponential algorithms"},
                ],
                "answerId": "d",
                "explanation": (
                    "Generic attacks such as Pollard's rho solve the ECDLP in about √n steps, and no faster general "
                    "method is known for good curves. Factoring large integers has the sub-exponential number field "
                    "sieve, so RSA moduli must be much longer. Neither family resists Shor's algorithm."
                ),
                "lessonId": "crypto-public-key-4",
            },
            "checks": [
                {"fn": "math.modInverse", "args": ["12", "97"], "expect": "89"},
                {"fn": "math.mod", "args": ["2581", "97"], "expect": "59"},
                {"fn": "math.mod", "args": ["3475", "97"], "expect": "80"},
                {"fn": "math.mod", "args": ["1174", "97"], "expect": "10"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "RSA key generation",
            "equation": "n = p·q;  φ(n) = (p − 1)(q − 1);  e·d ≡ 1 (mod φ(n)) with gcd(e, φ(n)) = 1",
            "symbols": "p, q: secret primes; n: public modulus; e: public exponent; d: private exponent",
            "assumptions": "p and q are large, random and independent (2048-bit n at least); FIPS 186-5 uses λ(n) = lcm(p − 1, q − 1) in place of φ(n).",
            "example": "p = 61, q = 53: n = 3233, φ(n) = 3120, e = 17, d = 2753 because 17 × 2753 = 46801 = 15 × 3120 + 1",
        },
        {
            "title": "RSA encryption and decryption (textbook form)",
            "equation": "c ≡ mᵉ (mod n);  m ≡ cᵈ (mod n)",
            "symbols": "m: message as an integer, 0 ≤ m < n; c: ciphertext; (n, e): public key; d: private key",
            "assumptions": "Textbook form only: real encryption applies OAEP padding (RFC 8017) to m before exponentiation.",
            "example": "65¹⁷ mod 3233 = 2790 and 2790²⁷⁵³ mod 3233 = 65",
        },
        {
            "title": "Elliptic-curve point doubling",
            "equation": "λ = (3x₁² + a)·(2y₁)⁻¹ mod p;  x₃ = λ² − 2x₁ mod p;  y₃ = λ(x₁ − x₃) − y₁ mod p",
            "symbols": "(x₁, y₁): the point P; a: curve coefficient of y² = x³ + ax + b; p: field prime; (x₃, y₃) = 2P",
            "assumptions": "y₁ ≠ 0 (otherwise 2P = O); for P ≠ Q use λ = (y₂ − y₁)·(x₂ − x₁)⁻¹ and x₃ = λ² − x₁ − x₂.",
            "example": "y² = x³ + 2x + 3 over F₉₇, P = (3, 6): λ = 29 · 89 mod 97 = 59, so 2P = (80, 10)",
        },
    ],
    "lab": {
        "tool": "rsa",
        "preset": {"p": "61", "q": "53", "e": "17", "message": "65", "attack": "none", "bits": 16},
        "title": "RSA workbench: from two primes to a key pair",
        "brief": (
            "Build an RSA key from p = 61, q = 53 and e = 17, follow the extended Euclidean algorithm to d, "
            "encrypt and decrypt m = 65 with square-and-multiply and the CRT, try the textbook weaknesses, and "
            "compare with a real 2048-bit RSA-OAEP run."
        ),
    },
    "steps": [
        "Press **Run** with the preset. Read n = 3233, φ(n) = 3120, gcd(e, φ(n)) = 1 and the extended-Euclid "
        "trace that ends with d = 2753.",
        "Follow the square-and-multiply table for **Message m** = 65 and **Public exponent e** = 17 (binary "
        "10001): it ends at c = 2790, and decryption returns 65. Compare the CRT parameters dP = 53, dQ = 49 "
        "and qInv = 38 with lesson 2.",
        "Change **Public exponent e** to 3 and press **Run**: gcd(3, 3120) = 3, so no private exponent exists. "
        "Set it back to 17.",
        "Choose each **Textbook RSA weakness** in turn (deterministic, malleability, small-e) and press **Run**. "
        "Note that the same message always gives the same ciphertext and that a ciphertext can be transformed "
        "without the private key.",
        "Press **Generate primes**: it draws new teaching-size primes, so your n, φ(n) and d differ from the "
        "preset. A modulus this small can be factored instantly and is never secure.",
        "Press **Run real RSA-OAEP**: a fresh 2048-bit key encrypts the message twice, the two 256-byte "
        "ciphertexts differ, and both decrypt to the same message.",
    ],
    "expected": (
        "With the preset the workbench shows n = 3233, φ(n) = 3120, gcd(17, 3120) = 1 and d = 2753, encrypts "
        "m = 65 to c = 2790 and decrypts it back to 65, and lists the CRT parameters dP = 53, dQ = 49 and "
        "qInv = 38."
    ),
    "challenge": {
        "task": (
            "Build a public-key encryption demonstration on an established library (pyca/cryptography, Web "
            "Crypto or an equivalent audited library). A recipient generates an RSA key pair; a sender encrypts "
            "a file for that recipient with hybrid encryption, in which RSA-OAEP wraps a fresh AES-256-GCM key; "
            "the recipient decrypts it. Use the toy RSA of this course only to explain the mathematics."
        ),
        "acceptance": [
            "Generates an RSA key of at least 2048 bits (3072 recommended) with e = 65537 through the library; the private key is kept in memory or stored encrypted and is never printed.",
            "Encrypts with RSA-OAEP using SHA-256 for the hash and for MGF1, and shows that encrypting the same message twice gives different ciphertexts.",
            "Encrypts the file with AES-256-GCM under a fresh random key and wraps only that key with RSA-OAEP, so files far larger than the OAEP limit (190 bytes for a 2048-bit key) work.",
            "Decryption fails with an error and outputs nothing for a modified ciphertext, a modified wrapped key or the wrong private key.",
            "The sender checks the recipient's public-key fingerprint before encrypting, and a short note explains why that check matters.",
            "The note also explains the NIST IR 8547 timeline (deprecated after 2030, disallowed after 2035) and how the design could move to ML-KEM (FIPS 203).",
        ],
    },
    "practice": [
        {
            "id": "crypto-public-key-p1",
            "prompt": "With p = 61, q = 53 and e = 7, what is the private exponent d (computed modulo φ(n))?",
            "options": [
                {"id": "a", "text": "462, the inverse of 7 modulo n = 3233"},
                {"id": "b", "text": "1783, the inverse of 7 modulo φ(n) = 3120"},
                {"id": "c", "text": "2753, the same d as for e = 17"},
                {"id": "d", "text": "446, which is 3120 / 7 rounded up"},
            ],
            "answerId": "b",
            "explanation": (
                "gcd(7, 3120) = 1, so 7 has an inverse modulo φ(n): 7 × 1783 = 12481 = 4 × 3120 + 1. Inverting "
                "modulo n instead of φ(n) is a common mistake that gives a useless exponent, and d changes "
                "whenever e changes."
            ),
            "lessonId": "crypto-public-key-2",
        },
        {
            "id": "crypto-public-key-p2",
            "prompt": "Why does RSA-OAEP use a random seed for every encryption?",
            "options": [
                {"id": "a", "text": "To make the ciphertext shorter than the modulus"},
                {"id": "b", "text": "To let the receiver decrypt without the private key"},
                {"id": "c", "text": "So that encrypting the same message twice gives different ciphertexts, which defeats guess-and-compare attacks on predictable messages"},
                {"id": "d", "text": "To replace the public exponent e"},
            ],
            "answerId": "c",
            "explanation": (
                "Textbook RSA is deterministic, so anyone with the public key can test guesses. OAEP masks the "
                "message with hash outputs driven by a fresh random seed; the receiver removes the masks after "
                "decryption and rejects malformed encodings. The ciphertext is always as long as the modulus."
            ),
            "lessonId": "crypto-public-key-3",
        },
        {
            "id": "crypto-public-key-p3",
            "prompt": "When doubling P = (3, 6) on y² = x³ + 2x + 3 over F₉₇, which step needs a modular inverse?",
            "options": [
                {"id": "a", "text": "Reducing x₃ = 59² − 6 modulo 97"},
                {"id": "b", "text": "Checking that 6² = 3³ + 2·3 + 3 (mod 97)"},
                {"id": "c", "text": "Squaring the slope λ"},
                {"id": "d", "text": "The slope λ = (3x₁² + a)·(2y₁)⁻¹, because division modulo p is multiplication by an inverse (12⁻¹ = 89 mod 97)"},
            ],
            "answerId": "d",
            "explanation": (
                "Fields have no ordinary division, so 29/12 becomes 29 · 12⁻¹ = 29 · 89 ≡ 59 (mod 97). The other "
                "steps only add, multiply and reduce. Real libraries often use projective coordinates to avoid an "
                "inverse in every step."
            ),
            "lessonId": "crypto-public-key-4",
        },
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            {
                "id": "crypto-public-key-e1",
                "prompt": "Bob publishes his RSA public key on a forum. Mallory replaces it with her own key in the copy that Alice reads. What can Mallory do?",
                "options": [
                    {"id": "a", "text": "Nothing, because she does not know Bob's private key"},
                    {"id": "b", "text": "Only read the length of Alice's messages"},
                    {"id": "c", "text": "Factor Bob's modulus with the help of her own key"},
                    {"id": "d", "text": "Decrypt what Alice sends, then re-encrypt it to Bob's real key so that neither notices"},
                ],
                "answerId": "d",
                "explanation": (
                    "Alice encrypts to whatever key she believes is Bob's. Mallory decrypts with her private key and "
                    "forwards the message re-encrypted to Bob: a man-in-the-middle. Authenticating the public key, "
                    "by a certificate or a fingerprint check, is what prevents it."
                ),
                "lessonId": "crypto-public-key-1",
            },
            {
                "id": "crypto-public-key-e2",
                "prompt": "Two devices generated RSA keys with a weak random generator, and their moduli n₁ and n₂ share the prime p. What can an attacker do with the two public keys?",
                "options": [
                    {"id": "a", "text": "Compute gcd(n₁, n₂) = p, divide to get both other primes, and derive both private keys"},
                    {"id": "b", "text": "Nothing, because factoring each 2048-bit modulus is still infeasible"},
                    {"id": "c", "text": "Only forge signatures, not decrypt"},
                    {"id": "d", "text": "Learn p only if the two devices use the same public exponent"},
                ],
                "answerId": "a",
                "explanation": (
                    "The Euclidean algorithm computes gcd(n₁, n₂) in microseconds even for 2048-bit numbers. A shared "
                    "factor makes both moduli trivial to factor, and then φ(n) and d follow. Good randomness at key "
                    "generation is part of RSA's security."
                ),
                "lessonId": "crypto-public-key-2",
            },
            {
                "id": "crypto-public-key-e3",
                "prompt": "An attacker intercepts a textbook-RSA ciphertext c of an amount m and sends c·2ᵉ mod n to the bank instead. What does the bank decrypt?",
                "options": [
                    {"id": "a", "text": "An error, because the ciphertext was modified"},
                    {"id": "b", "text": "2m mod n, because textbook RSA is malleable"},
                    {"id": "c", "text": "m + 2, because the attacker added to the exponent"},
                    {"id": "d", "text": "A random number that has nothing to do with m"},
                ],
                "answerId": "b",
                "explanation": (
                    "(c·2ᵉ)ᵈ = cᵈ·2ᵉᵈ ≡ m·2 (mod n). With the toy key, 2790 × 1752 mod 3233 = 3017 decrypts to 130 = "
                    "2 × 65. OAEP decoding rejects such transformed ciphertexts, and textbook RSA has no integrity "
                    "check at all."
                ),
                "lessonId": "crypto-public-key-3",
            },
            {
                "id": "crypto-public-key-e4",
                "prompt": "A developer must encrypt a 10 MB file for the owner of a 2048-bit RSA key. What is the right design?",
                "options": [
                    {"id": "a", "text": "Split the file into 190-byte pieces and encrypt each with RSA-OAEP"},
                    {"id": "b", "text": "Encrypt the file with textbook RSA, which has no length limit"},
                    {"id": "c", "text": "Encrypt the file with AES-256-GCM under a fresh random key and encrypt only that 32-byte key with RSA-OAEP"},
                    {"id": "d", "text": "Use the RSA private key as an AES key"},
                ],
                "answerId": "c",
                "explanation": (
                    "Hybrid encryption uses each primitive for what it does well: AES-GCM encrypts and authenticates "
                    "bulk data, and RSA-OAEP protects one short key. Thousands of RSA blocks would be slow and would "
                    "not bind the pieces together; textbook RSA is never acceptable."
                ),
                "lessonId": "crypto-public-key-1",
            },
            {
                "id": "crypto-public-key-e5",
                "prompt": "Which statement about elliptic-curve cryptography and quantum computers is correct?",
                "options": [
                    {"id": "a", "text": "ECC is post-quantum secure because the ECDLP is harder than factoring"},
                    {"id": "b", "text": "Shor's algorithm would solve the ECDLP just as it factors RSA moduli, so NIST IR 8547 deprecates ECDH and ECDSA after 2030 and disallows them after 2035"},
                    {"id": "c", "text": "Only curves smaller than 256 bits are affected"},
                    {"id": "d", "text": "Quantum computers affect RSA but leave ECDSA signatures untouched"},
                ],
                "answerId": "b",
                "explanation": (
                    "Shor's algorithm solves both factoring and discrete logarithms in polynomial time, so every "
                    "classical public-key scheme in this course is quantum-vulnerable. NIST IR 8547 sets the same "
                    "dates for RSA and ECC; ML-KEM and ML-DSA are the replacements."
                ),
                "lessonId": "crypto-public-key-4",
            },
        ],
    },
    "sources": [
        {"title": "RFC 8017: PKCS #1: RSA Cryptography Specifications Version 2.2", "url": "https://www.rfc-editor.org/rfc/rfc8017"},
        {"title": "NIST SP 800-56B Rev. 2: Pair-Wise Key-Establishment Using Integer Factorization Cryptography", "url": "https://csrc.nist.gov/pubs/sp/800/56/b/r2/final"},
        {"title": "NIST SP 800-57 Part 1 Rev. 5: Recommendation for Key Management: Part 1 – General", "url": "https://csrc.nist.gov/pubs/sp/800/57/pt1/r5/final"},
        {"title": "NIST IR 8547: Transition to Post-Quantum Cryptography Standards", "url": "https://csrc.nist.gov/pubs/ir/8547/final"},
        {"title": "RFC 7748: Elliptic Curves for Security", "url": "https://www.rfc-editor.org/rfc/rfc7748"},
    ],
}

SIGNATURES = {
    "id": "crypto-digital-signatures",
    "version": 1,
    "order": 12,
    "level": "intermediate",
    "category": "signatures",
    "title": "Digital Signatures",
    "summary": (
        "What a digital signature proves, how RSA signs a hash with PSS or PKCS#1 v1.5 encoding, how ECDSA "
        "and Ed25519 work and how a reused nonce leaks a key, and why a valid signature means little until "
        "the public key is trusted."
    ),
    "difficulty": "Intermediate",
    "minutes": 100,
    "prerequisites": ["crypto-hashing-introduction", "crypto-public-key"],
    "objectives": [
        "Explain what a valid signature proves, how it differs from a MAC and what it does not prove",
        "Sign and verify with toy hash-then-sign RSA and explain why PSS or PKCS#1 v1.5 encoding is required",
        "Recover an ECDSA private key from two signatures that reuse a nonce, and explain Ed25519's deterministic nonces",
        "Verify Ed25519 signatures against the RFC 8032 test vectors and detect tampered messages, signatures and keys",
        "Decide when a public key can be trusted, using fingerprints, certificates and trust on first use",
    ],
    "lessons": [
        {
            "id": "crypto-digital-signatures-1",
            "title": "Digital signatures and authentication",
            "paragraphs": [
                "A digital signature scheme has three algorithms: key generation, Sign(private key, message) and "
                "Verify(public key, message, signature). A valid signature shows that the message has not "
                "changed since it was signed and that it was signed with the private key that matches the "
                "public key. The security goal is existential unforgeability under chosen-message attack "
                "(EUF-CMA): even after seeing signatures on messages of their choice, an attacker cannot produce "
                "a valid signature on any new message. Anyone with the public key can verify, so signatures "
                "protect software updates, documents, certificates and protocol handshakes.",
                "A MAC also gives integrity and authenticity, but with a shared secret key: whoever can verify "
                "a MAC can also create one. That works between two parties who trust each other, but it cannot "
                "convince a third party of who produced a message. A signature can, because only the holder of "
                "the private key can sign. This property is often called non-repudiation. In practice it is "
                "weaker than the word suggests: a stolen key, malware on the signer's device or a misleading "
                "user interface can all produce real signatures that the owner never intended, so legal "
                "non-repudiation also depends on key protection and process.",
                "Signatures do not encrypt: the message stays readable, and the signature travels with it. They "
                "also do not say when something was signed or whether it is the latest version, so an old "
                "signed message can be replayed; protocols therefore sign timestamps, sequence numbers or a "
                "challenge chosen by the verifier. Every practical scheme signs a hash of the message "
                "(hash-then-sign), so signature security also depends on collision resistance. An attacker who "
                "finds two messages with the same hash gets one signature that is valid for both. That is why "
                "SHA-1 is no longer accepted for new signatures; the first practical SHA-1 collision was "
                "published in 2017.",
            ],
            "example": (
                "Ed25519, RFC 8032 section 7.1, TEST 2 (a published test key, never a real one)\n"
                "private key  4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb\n"
                "public key   3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c   (32 bytes)\n"
                "message      72   (one byte)\n"
                "signature    92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da\n"
                "             085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00   (64 bytes)\n"
                "Verify(public key, 72, signature) = valid\n"
                "Verify(public key, 73, signature) = invalid   (one bit of the message changed)\n"
                "\n"
                "With HMAC-SHA-256 instead, the verifier holds the same secret key as the sender,\n"
                "so a valid tag cannot show a third party which of the two created it."
            ),
            "pitfall": (
                "Reading 'the signature verifies' as 'the message is current and meant for me'. Without a "
                "timestamp, a sequence number or the intended recipient inside the signed data, an old or "
                "redirected signed message verifies just as well."
            ),
            "question": {
                "id": "crypto-digital-signatures-1-q",
                "prompt": "Two firms exchange purchase orders. Why can an HMAC tag not show a judge which firm created a disputed order, while a digital signature can?",
                "options": [
                    {"id": "a", "text": "HMAC tags are shorter than signatures"},
                    {"id": "b", "text": "HMAC uses SHA-256, which is not allowed in contracts"},
                    {"id": "c", "text": "Both firms hold the same HMAC key, so either could have computed the tag; only the private-key holder can create a signature"},
                    {"id": "d", "text": "HMAC tags expire after a day, while signatures last forever"},
                ],
                "answerId": "c",
                "explanation": (
                    "A MAC is symmetric: the verification key is the creation key. Anything one firm can verify, it "
                    "could also have produced. A signature separates the roles, so a valid signature points to the "
                    "holder of the private key, provided that key was well protected."
                ),
                "lessonId": "crypto-digital-signatures-1",
            },
        },
        {
            "id": "crypto-digital-signatures-2",
            "title": "RSA signatures: hash-then-sign, PSS and PKCS#1 v1.5",
            "paragraphs": [
                "An RSA signature uses the key pair in the opposite direction: the signer computes s = EMᵈ mod n, "
                "and anyone verifies by checking that sᵉ mod n = EM, where EM is an encoding of the message hash "
                "that fills the modulus. Raw 'textbook' signing of the message itself is insecure. It is "
                "malleable, because s₁·s₂ mod n is a valid signature on m₁·m₂ mod n. It also allows existential "
                "forgery: pick any s, compute m = sᵉ mod n, and (m, s) verifies. Hashing first and encoding the "
                "hash in a fixed structure blocks both attacks.",
                "RFC 8017 defines two encodings. RSASSA-PKCS1-v1_5 is deterministic: the bytes 00 01, a run of "
                "FF bytes, 00, a DigestInfo that names the hash function, and the hash itself. It is still widely "
                "used and allowed by FIPS 186-5, but verifiers must check the whole encoding strictly; lax "
                "parsers that ignored trailing bytes allowed signature forgery when e = 3. RSASSA-PSS adds a "
                "random salt and masks the encoding, which gives a security proof that ties forgery to inverting "
                "RSA. Prefer PSS for new designs, with SHA-256 and a salt as long as the hash.",
                "RSA signatures are as long as the modulus: 256 bytes for RSA-2048 and 384 bytes for RSA-3072. "
                "Verification with e = 65537 is fast while signing is slow, so RSA suits sign-once, verify-often "
                "uses such as software updates and certificates. Sign through a library, never with your own "
                "modular exponentiation: real implementations combine CRT with fault checks, blinding against "
                "timing attacks and constant-time code. Like RSA encryption, RSA signatures are quantum-"
                "vulnerable and fall under the NIST IR 8547 dates (deprecated after 2030, disallowed after "
                "2035); ML-DSA (FIPS 204) is the post-quantum replacement.",
            ],
            "example": (
                "Toy hash-then-sign RSA with n = 3233, e = 17, d = 2753 (teaching values only)\n"
                "m  = \"I owe Bob 10 coins\"\n"
                "SHA-256(m) = bda116d322afa1b66b845f99f12c2d6cc8e86fbf7208d91a85f81d2df04ff48e\n"
                "h  = SHA-256(m) read as an integer, mod 3233 = 1421\n"
                "s  = 1421^2753 mod 3233 = 91          (signing uses the private key)\n"
                "verify: 91^17 mod 3233 = 1421 = h     valid\n"
                "\n"
                "m' = \"I owe Bob 99 coins\"\n"
                "SHA-256(m') = 0195e5a2b96f25eb22f38bd0537b792382e1e0cce23e3c191fb7e971f0637aea\n"
                "h' = 1776, but 91^17 mod 3233 = 1421   invalid\n"
                "Only 3233 values of h exist, so collisions are easy: the toy shows the idea, not security."
            ),
            "pitfall": (
                "Signing raw data or a bare hash with textbook RSA. Without the PKCS#1 v1.5 or PSS encoding, "
                "signatures can be multiplied together or forged from a random s; always call the library's sign "
                "function with an explicit padding."
            ),
            "question": {
                "id": "crypto-digital-signatures-2-q",
                "prompt": "Why must RSA signatures use an encoding such as PSS instead of signing the message number directly?",
                "options": [
                    {"id": "a", "text": "Textbook RSA signatures are malleable and existentially forgeable: s₁·s₂ signs m₁·m₂, and any s is a valid signature on sᵉ mod n"},
                    {"id": "b", "text": "The private exponent is too small to sign a message directly"},
                    {"id": "c", "text": "PSS makes signatures shorter than the modulus"},
                    {"id": "d", "text": "Textbook signatures cannot be verified with the public key"},
                ],
                "answerId": "a",
                "explanation": (
                    "The RSA function is multiplicative and anyone can run it forwards, so raw signatures combine and "
                    "can be produced for messages the attacker does not choose. A hash plus a strict encoding makes "
                    "such outputs fail verification. The signature length always equals the modulus length."
                ),
                "lessonId": "crypto-digital-signatures-2",
            },
            "checks": [
                {"fn": "hash.sha256", "args": ["I owe Bob 10 coins"], "expect": "bda116d322afa1b66b845f99f12c2d6cc8e86fbf7208d91a85f81d2df04ff48e"},
                {"fn": "math.mod", "args": ["85771748290287912044017197285698854596945211950280104094536401931565341340814", "3233"], "expect": "1421"},
                {"fn": "math.modPow", "args": ["1421", "2753", "3233"], "expect": "91"},
                {"fn": "math.modPow", "args": ["91", "17", "3233"], "expect": "1421"},
                {"fn": "hash.sha256", "args": ["I owe Bob 99 coins"], "expect": "0195e5a2b96f25eb22f38bd0537b792382e1e0cce23e3c191fb7e971f0637aea"},
                {"fn": "math.mod", "args": ["717157948188518413824497849045744957190596466383534838805601243677371628266", "3233"], "expect": "1776"},
            ],
        },
        {
            "id": "crypto-digital-signatures-3",
            "title": "ECDSA and EdDSA",
            "paragraphs": [
                "FIPS 186-5 (2023) specifies RSA signatures, ECDSA and EdDSA; DSA is no longer approved for "
                "creating signatures. An ECDSA private key is a number d and the public key is the point Q = dG. "
                "To sign a hash z, truncated to the bit length of the group order n, the signer picks a secret "
                "nonce k and computes r = x(kG) mod n and s = k⁻¹(z + r·d) mod n. The verifier computes w = s⁻¹, "
                "u₁ = z·w and u₂ = r·w, and accepts if x(u₁G + u₂Q) mod n = r. A P-256 signature is 64 bytes as "
                "r ‖ s (the Web Crypto format) or about 70 to 72 bytes in DER encoding.",
                "Everything depends on the nonce k. If the same k signs two different messages, r is the same, "
                "and the equations s₁ = k⁻¹(z₁ + r·d) and s₂ = k⁻¹(z₂ + r·d) give k = (z₁ − z₂)/(s₁ − s₂) and "
                "then d = (s₁·k − z₁)/r. Even a few biased bits of k across many signatures let lattice attacks "
                "recover d. ECDSA therefore needs a strong random generator for every signature, or deterministic "
                "nonces derived from the key and the message (RFC 6979, also allowed by FIPS 186-5). With random "
                "nonces, signing the same message twice gives two different valid signatures.",
                "EdDSA (RFC 8032) removes the nonce problem by design. Ed25519 hashes the 32-byte private key "
                "with SHA-512: one half becomes the secret scalar and the other half a secret prefix. The nonce "
                "is r = SHA-512(prefix ‖ message), so it is unique for each message and needs no random "
                "generator, and the same message always gives the same 64-byte signature. Ed25519 offers about "
                "128-bit security with 32-byte public keys and complete, fast formulas that are easy to implement "
                "in constant time. It appears in FIPS 186-5, TLS 1.3, SSH and many signing tools.",
            ],
            "example": (
                "Toy ECDSA on y² = x³ + 7 over F₂₁₁ (teaching values only)\n"
                "G = (3, 33), group order n = 199 (prime), private key d = 42, public key Q = dG = (51, 192)\n"
                "The signer reuses k = 23 for two messages: kG = (96, 130), so r = 96 both times\n"
                "z = leftmost 8 bits of SHA-256 (the bit length of n), digests from lesson 2:\n"
                "  z₁ = 0xbd = 189 (\"I owe Bob 10 coins\"),  z₂ = 0x01 = 1 (\"I owe Bob 99 coins\")\n"
                "k⁻¹ mod 199 = 26\n"
                "s₁ = 26 · (189 + 96·42) = 26 · 4221 = 109746 ≡ 97 (mod 199)\n"
                "s₂ = 26 · (1 + 96·42)   = 26 · 4033 = 104858 ≡ 184 (mod 199)\n"
                "\n"
                "Attacker, knowing only (r, s₁, z₁) and (r, s₂, z₂):\n"
                "  s₁ − s₂ = 97 − 184 ≡ 112 (mod 199), and 112⁻¹ mod 199 = 16\n"
                "  k = (z₁ − z₂) · 16 = 188 · 16 = 3008 ≡ 23 (mod 199)\n"
                "  d = (s₁·k − z₁) · r⁻¹ = (97·23 − 189) · 85 = 2042 · 85 = 173570 ≡ 42 (mod 199)   (96⁻¹ mod 199 = 85)"
            ),
            "pitfall": (
                "Generating ECDSA nonces with a weak or repeated random value, for example after a virtual "
                "machine snapshot is restored. One repeated k reveals the private key; use RFC 6979 deterministic "
                "nonces or Ed25519."
            ),
            "question": {
                "id": "crypto-digital-signatures-3-q",
                "prompt": "Why does Ed25519 need no random number generator at signing time?",
                "options": [
                    {"id": "a", "text": "Ed25519 signatures contain no nonce at all"},
                    {"id": "b", "text": "Its nonce is SHA-512(prefix ‖ message) with a secret prefix, so it is unpredictable to others and unique for each message"},
                    {"id": "c", "text": "It reuses one fixed nonce, which is safe on Edwards curves"},
                    {"id": "d", "text": "The verifier supplies the nonce during verification"},
                ],
                "answerId": "b",
                "explanation": (
                    "The nonce still exists (it becomes the point R in the signature), but it is derived "
                    "deterministically from secret key material and the message. Different messages get unrelated "
                    "nonces and the same message gets the same one, so the ECDSA nonce-reuse attack cannot happen."
                ),
                "lessonId": "crypto-digital-signatures-3",
            },
            "checks": [
                {"fn": "math.modInverse", "args": ["23", "199"], "expect": "26"},
                {"fn": "math.mod", "args": ["109746", "199"], "expect": "97"},
                {"fn": "math.mod", "args": ["104858", "199"], "expect": "184"},
                {"fn": "math.modInverse", "args": ["112", "199"], "expect": "16"},
                {"fn": "math.mod", "args": ["3008", "199"], "expect": "23"},
                {"fn": "math.modInverse", "args": ["96", "199"], "expect": "85"},
                {"fn": "math.mod", "args": ["173570", "199"], "expect": "42"},
            ],
        },
        {
            "id": "crypto-digital-signatures-4",
            "title": "Signature verification and key trust",
            "paragraphs": [
                "Verification answers one narrow question: was this exact message signed with the private key "
                "that matches this public key? Doing it correctly takes care. Use the algorithm and parameters "
                "fixed by your protocol, not ones named inside the message, to prevent algorithm-confusion "
                "attacks. Reject malformed encodings, such as non-canonical or over-long signatures. Verify the "
                "bytes you will actually use, not a re-serialized copy, and treat every error as invalid. "
                "Libraries handle the mathematics, but deciding what was signed and with which key remains the "
                "application's job.",
                "The hard part is the key trust problem: why believe that this public key belongs to Alice? A "
                "fingerprint is a short hash of the public key, such as SHA-256 of its encoding, which people "
                "compare over a separate trusted channel. Trust on first use (TOFU), as in SSH, records the key "
                "at the first connection and warns if it ever changes; it fails if the first connection is "
                "already attacked. A certificate (X.509, RFC 5280) is a statement 'this key belongs to this "
                "name', signed by a certificate authority (CA). The verifier follows the chain to a trust anchor "
                "it already holds and checks names, validity dates, key usage and revocation.",
                "Certificates move trust rather than create it: a compromised or careless CA can issue a "
                "certificate for any name. Certificate Transparency (RFC 6962, updated by RFC 9162) logs certificates publicly so "
                "that domain owners can spot wrong ones, and short certificate lifetimes limit the damage, "
                "because revocation through CRLs and OCSP is unreliable in practice. For software updates and "
                "internal systems, pinning a known key or fingerprint is often simpler. Plan key rotation from "
                "the start: sign the new key with the old one, publish both fingerprints, and retire the old key "
                "on a fixed date.",
            ],
            "example": (
                "Ed25519 public key (RFC 8032 TEST 1):\n"
                "  d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a\n"
                "SHA-256 of the 32 raw key bytes:\n"
                "  21fe31dfa154a261626bf854046fd2271b7bed4b6abe45aa58877ef47f9721b9\n"
                "The same key in OpenSSH format:\n"
                "  ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAINdamAGCsQq31Uv+08lkBzoO4XLz2qYjJa8CGmj3B1Ea\n"
                "OpenSSH fingerprint = SHA-256 of the decoded key blob, in Base64 without padding:\n"
                "  SHA256:bbXpuKG6zhzdmnxq256TlqzFBzRl2f6OOg722cYNbU8\n"
                "Two fingerprints only match if both sides hash the same encoding: compare like with like."
            ),
            "pitfall": (
                "Accepting a public key because a signature made with that same key verifies. A self-signed "
                "message proves only possession of the private key, not identity; the key itself must be "
                "authenticated by a fingerprint, a certificate chain or a pinned value."
            ),
            "question": {
                "id": "crypto-digital-signatures-4-q",
                "prompt": "An update client downloads update.bin, update.sig and the vendor's public key from the same server, then verifies the signature. What does this protect against?",
                "options": [
                    {"id": "a", "text": "An attacker who controls the server, because the signature is valid"},
                    {"id": "b", "text": "Nothing at all, because signatures cannot protect binary files"},
                    {"id": "c", "text": "Every attack, as long as the key is at least 3072 bits"},
                    {"id": "d", "text": "Only accidental corruption; an attacker who controls the server replaces all three files with a matching key and signature"},
                ],
                "answerId": "d",
                "explanation": (
                    "Verification against a key from the same untrusted source only proves internal consistency. "
                    "The client must hold the vendor's key, or its fingerprint, from an earlier trusted install or a "
                    "certificate chain. Key size is irrelevant when the key itself is the attacker's."
                ),
                "lessonId": "crypto-digital-signatures-4",
            },
        },
    ],
    "formulas": [
        {
            "title": "RSA hash-then-sign",
            "equation": "s = EM(H(m))ᵈ mod n;  accept if sᵉ mod n = EM(H(m))",
            "symbols": "H: hash function; EM: PSS or PKCS#1 v1.5 encoding of the hash; (n, e): public key; d: private key; s: signature",
            "assumptions": "The encoding fills the modulus and is checked strictly; a 2048-bit or larger modulus; the toy below reduces the hash mod n only to show the arithmetic.",
            "example": "Toy key n = 3233: h = 1421, s = 1421²⁷⁵³ mod 3233 = 91, and 91¹⁷ mod 3233 = 1421",
        },
        {
            "title": "ECDSA signing",
            "equation": "r = x(kG) mod n;  s = k⁻¹(z + r·d) mod n",
            "symbols": "G: base point of prime order n; d: private key; k: secret per-signature nonce; z: truncated message hash; (r, s): signature",
            "assumptions": "k is uniformly random (or RFC 6979 deterministic), secret and never reused; r ≠ 0 and s ≠ 0.",
            "example": "Toy curve with n = 199: k = 23, r = 96, z = 189, d = 42, so s = 26 · 4221 mod 199 = 97",
        },
        {
            "title": "Private key from a reused ECDSA nonce",
            "equation": "k = (z₁ − z₂)·(s₁ − s₂)⁻¹ mod n;  d = (s₁·k − z₁)·r⁻¹ mod n",
            "symbols": "(r, s₁), (r, s₂): two signatures with the same r; z₁, z₂: their message hashes; n: group order",
            "assumptions": "Both signatures come from the same key and the same nonce, and z₁ ≠ z₂.",
            "example": "n = 199: k = 188 · 112⁻¹ = 188 · 16 ≡ 23, then d = (97·23 − 189) · 85 = 173570 ≡ 42",
        },
    ],
    "lab": {
        "tool": "signatures",
        "preset": {"algorithm": "Ed25519", "message": "I owe Bob 10 coins", "tamper": "none"},
        "title": "Digital signatures: sign, verify, tamper",
        "brief": (
            "Generate a fresh Ed25519 key pair, sign a short message and verify it, then tamper with the message, "
            "the signature or the public key, compare Ed25519's deterministic signatures with ECDSA's randomized "
            "ones, and inspect hash-then-sign RSA with teaching numbers."
        ),
    },
    "steps": [
        "Press **Run** with the preset: a fresh Ed25519 key pair signs the **Message**. Note the 32-byte public "
        "key, the 64-byte signature (128 hex digits) and the verification result: valid.",
        "Press **Sign again**: the Ed25519 signature is identical, because its nonce is derived from the private "
        "key and the message.",
        "Set **Tamper with** to message, then signature, then public-key, pressing **Run** each time. Every change "
        "makes verification fail. Set it back to none.",
        "Change **Algorithm** to ECDSA-P256, press **Run** and then **Sign again**: the two signatures differ, "
        "because each uses a fresh random nonce, and both verify.",
        "Change **Algorithm** to RSA-toy and press **Run** to follow hash-then-sign with teaching numbers. Tamper "
        "with the message and watch verification fail; a modulus this small is never secure.",
        "Return **Algorithm** to Ed25519 and press **Run** again: a new key pair is generated, so the public key "
        "and the signature both change. A verifier that accepts whatever key arrives with a message learns "
        "nothing (lesson 4).",
    ],
    "expected": (
        "With the preset a fresh Ed25519 key pair signs 'I owe Bob 10 coins'. The tool shows a 32-byte public "
        "key, a 64-byte signature (128 hex digits) and the result valid; the key and signature differ for every "
        "learner because the key is generated per run."
    ),
    "challenge": {
        "task": (
            "Create a signed document verification application on a vetted library (pyca/cryptography, Web "
            "Crypto or libsodium). A signer signs documents with Ed25519 (or ECDSA P-256 or RSA-PSS); a "
            "verifier checks a document, its detached signature and the signer's key before accepting it."
        ),
        "acceptance": [
            "Generates the signer's Ed25519 key pair with the library and keeps the private key encrypted or in a key store; it is never printed or committed.",
            "Signs the exact document bytes together with metadata (document name, version, timestamp, signer id) in one canonical encoding, and writes a detached signature file.",
            "The verifier pins the signer's public key by its SHA-256 fingerprint or a certificate chain obtained through a separate channel, never from the document package itself.",
            "Tests show that changing one byte of the document, the metadata, the signature or the key makes verification fail, and that the RFC 8032 TEST 1-3 vectors verify.",
            "The verifier rejects an older signed version (replay) by comparing the signed version or timestamp with the newest one it has accepted.",
            "A short note compares the choice with ECDSA (nonce risk) and RSA-PSS (size) and names ML-DSA (FIPS 204) for the post-quantum transition.",
        ],
    },
    "practice": [
        {
            "id": "crypto-digital-signatures-p1",
            "prompt": "A reviewer finds two ECDSA signatures on different messages from the same key that have the same r value. What should the reviewer conclude?",
            "options": [
                {"id": "a", "text": "Nothing; equal r values happen by chance in about half of all signatures"},
                {"id": "b", "text": "The nonce k was reused, so k and then the private key d can be computed from the two signatures and hashes; the key must be replaced"},
                {"id": "c", "text": "The messages must have been identical"},
                {"id": "d", "text": "The verifier is broken, but the key is safe"},
            ],
            "answerId": "b",
            "explanation": (
                "r = x(kG) mod n, so equal r values on different messages almost certainly mean equal k. Two "
                "linear equations in k and d then give both, as the toy example shows with d = 42. Revoke the "
                "key and fix the nonce generation, for example with RFC 6979."
            ),
            "lessonId": "crypto-digital-signatures-3",
        },
        {
            "id": "crypto-digital-signatures-p2",
            "prompt": "Why is RSA-PSS preferred over PKCS#1 v1.5 for new signature designs?",
            "options": [
                {"id": "a", "text": "PSS signatures are half as long"},
                {"id": "b", "text": "PSS works without a hash function"},
                {"id": "c", "text": "PSS is randomized with a salt and has a security proof that ties forgery to inverting RSA, while v1.5 is deterministic and has a history of parsing flaws"},
                {"id": "d", "text": "PKCS#1 v1.5 signatures can be verified only by the signer"},
            ],
            "answerId": "c",
            "explanation": (
                "Both encodings are allowed by FIPS 186-5 and both produce signatures as long as the modulus. PSS's "
                "salted, masked encoding comes with a reduction to the RSA problem; v1.5 has no comparable proof, "
                "and lenient v1.5 parsers have allowed forgeries."
            ),
            "lessonId": "crypto-digital-signatures-2",
        },
        {
            "id": "crypto-digital-signatures-p3",
            "prompt": "Alice reads the fingerprint of Bob's signing key to him during a video call on which they recognize each other, and it matches what Bob sees. What have they achieved?",
            "options": [
                {"id": "a", "text": "They authenticated the public key through a second channel, so a key swapped by a man in the middle on the first channel would have been noticed"},
                {"id": "b", "text": "They made Bob's private key safe against theft"},
                {"id": "c", "text": "They turned the key into a certificate"},
                {"id": "d", "text": "Nothing, because fingerprints can be computed by anyone"},
            ],
            "answerId": "a",
            "explanation": (
                "Anyone can compute a fingerprint of a key they hold, which is exactly why comparing it matters: if "
                "Alice's copy had been replaced, its fingerprint would differ from Bob's. The check authenticates "
                "the public key; it does nothing for the private key's safety."
            ),
            "lessonId": "crypto-digital-signatures-4",
        },
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            {
                "id": "crypto-digital-signatures-e1",
                "prompt": "Which property does a digital signature provide that an HMAC tag does not?",
                "options": [
                    {"id": "a", "text": "Detection of changed messages"},
                    {"id": "b", "text": "Confidentiality of the message"},
                    {"id": "c", "text": "Protection against replay without extra data"},
                    {"id": "d", "text": "Public verifiability: anyone with the public key can verify, but only the private-key holder can sign"},
                ],
                "answerId": "d",
                "explanation": (
                    "Both detect changes; neither encrypts or stops replay on its own. The difference is asymmetry: "
                    "a MAC key both creates and checks tags, while a signature key pair separates signing from "
                    "verification, so verifiers cannot forge."
                ),
                "lessonId": "crypto-digital-signatures-1",
            },
            {
                "id": "crypto-digital-signatures-e2",
                "prompt": "A verifier of RSA PKCS#1 v1.5 signatures checks the prefix 00 01 FF … 00, the DigestInfo and the hash, but ignores any bytes after the hash. With e = 3, what can go wrong?",
                "options": [
                    {"id": "a", "text": "Nothing, because the hash is still compared"},
                    {"id": "b", "text": "An attacker can build an encoding with chosen trailing bytes whose integer cube root works as a signature, forging signatures without the private key"},
                    {"id": "c", "text": "Valid signatures are rejected at random"},
                    {"id": "d", "text": "The private key leaks with every verification"},
                ],
                "answerId": "b",
                "explanation": (
                    "With e = 3, verification computes s³. If trailing bytes are ignored, the attacker places the "
                    "right prefix and hash at the top and adjusts the free low bytes until the number is a perfect "
                    "cube, so no private key is needed. Strict verifiers rebuild the full expected encoding and "
                    "compare it byte for byte."
                ),
                "lessonId": "crypto-digital-signatures-2",
            },
            {
                "id": "crypto-digital-signatures-e3",
                "prompt": "A program signs the same message twice with Ed25519 and twice with ECDSA P-256 (random nonces). What does it observe?",
                "options": [
                    {"id": "a", "text": "All four signatures are identical"},
                    {"id": "b", "text": "The two Ed25519 signatures differ and the two ECDSA signatures are identical"},
                    {"id": "c", "text": "The two Ed25519 signatures are identical; the two ECDSA signatures differ, and all four verify"},
                    {"id": "d", "text": "Only the first signature of each pair verifies"},
                ],
                "answerId": "c",
                "explanation": (
                    "Ed25519 derives its nonce from the key and the message, so it is deterministic. ECDSA with random "
                    "nonces gives a new (r, s) each time, and every one of them verifies. RFC 6979 makes ECDSA "
                    "deterministic too."
                ),
                "lessonId": "crypto-digital-signatures-3",
            },
            {
                "id": "crypto-digital-signatures-e4",
                "prompt": "A browser receives a certificate for shop.example issued by an intermediate CA. What must it check before trusting the server's key?",
                "options": [
                    {"id": "a", "text": "The chain up to a trusted root, every signature in it, the name, the validity dates, the key usage and the revocation status"},
                    {"id": "b", "text": "Only that the server's handshake signature verifies with the key in the certificate"},
                    {"id": "c", "text": "Only that the certificate has not expired"},
                    {"id": "d", "text": "That the server signed its own certificate"},
                ],
                "answerId": "a",
                "explanation": (
                    "A certificate is only as good as the path to an anchor the browser already trusts (RFC 5280 path "
                    "validation). The handshake signature proves possession of the key, and only the validated chain "
                    "binds that key to the name shop.example."
                ),
                "lessonId": "crypto-digital-signatures-4",
            },
            {
                "id": "crypto-digital-signatures-e5",
                "prompt": "A valid signed message says 'transfer 10 coins to Bob'. An attacker records it and sends it again the next day. What stops the second transfer?",
                "options": [
                    {"id": "a", "text": "The signature expires after one use"},
                    {"id": "b", "text": "The signature no longer verifies the second time"},
                    {"id": "c", "text": "The public key changes every day"},
                    {"id": "d", "text": "Nothing in the signature itself; the signed data must contain a unique id, sequence number or timestamp that the receiver checks"},
                ],
                "answerId": "d",
                "explanation": (
                    "A signature is a fixed function of the key and the message, so a copy verifies forever. Replay "
                    "protection is the application's job: sign a nonce, counter or time window and reject repeats."
                ),
                "lessonId": "crypto-digital-signatures-1",
            },
        ],
    },
    "sources": [
        {"title": "NIST FIPS 186-5: Digital Signature Standard (DSS)", "url": "https://csrc.nist.gov/pubs/fips/186-5/final"},
        {"title": "RFC 8032: Edwards-Curve Digital Signature Algorithm (EdDSA)", "url": "https://www.rfc-editor.org/rfc/rfc8032"},
        {"title": "RFC 8017: PKCS #1: RSA Cryptography Specifications Version 2.2", "url": "https://www.rfc-editor.org/rfc/rfc8017"},
        {"title": "RFC 6979: Deterministic Usage of the DSA and ECDSA", "url": "https://www.rfc-editor.org/rfc/rfc6979"},
        {"title": "RFC 5280: Internet X.509 Public Key Infrastructure Certificate and CRL Profile", "url": "https://www.rfc-editor.org/rfc/rfc5280"},
    ],
}

COURSES = [SYMMETRIC, MODES, PUBLIC_KEY, SIGNATURES]
