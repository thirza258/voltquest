"""Cryptography Engineering Academy, expert level, second half: courses 29-32 (docs/CRYPTOGRAPHY.md §5).

Every number in an example was computed with Python 3 or Node 25 (pyca/cryptography 50 for the
companions); lesson checks repeat the values that the §7.2 check functions can recompute. Merkle values
with the RFC 9162 0x00/0x01 prefixes cannot be recomputed by hash.sha256 (it hashes text only), so they
were computed with hashlib and cross-checked against the RFC 6962 reference roots of transparency-dev/merkle.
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
# Course 29 — Homomorphic Encryption
# ---------------------------------------------------------------------------------------------------
HE = "crypto-homomorphic"

HOMOMORPHIC = {
    "id": HE,
    "version": 1,
    "order": 29,
    "level": "expert",
    "category": "homomorphic",
    "title": "Homomorphic Encryption",
    "summary": "Compute on data you cannot read: the RSA and Paillier homomorphisms with checkable numbers, "
               "the fully homomorphic families BGV, BFV, CKKS and TFHE, and why noise growth forces "
               "bootstrapping.",
    "difficulty": "Advanced",
    "minutes": 100,
    "prerequisites": ["crypto-public-key"],
    "objectives": [
        "Explain what a homomorphic scheme lets an untrusted server compute and what it does not protect",
        "Encrypt, add and scale Paillier ciphertexts by hand and decrypt the result",
        "Compare BGV, BFV, CKKS and TFHE by data type, noise management and standardization status",
        "Trace noise growth under addition and multiplication and explain what bootstrapping refreshes",
        "Measure the size and time overhead of encrypted computation against plaintext computation",
    ],
    "lessons": [
        {
            "id": HE + "-1",
            "title": "Computing on encrypted data",
            "paragraphs": [
                "A homomorphic encryption scheme lets someone who holds only ciphertexts compute a function "
                "of the hidden plaintexts. Formally there is an evaluation algorithm Eval with "
                "Dec(Eval(f, c₁, …, cₙ)) = f(m₁, …, mₙ). The party that evaluates never needs the private "
                "key and never sees a plaintext; it returns an encrypted result to the key holder, who "
                "decrypts it. This changes the usual pattern of outsourced processing, where data must be "
                "decrypted on the server before any work is done. Typical uses are encrypted sums for "
                "statistics, private queries against a database and model inference on encrypted inputs. "
                "The price is cost: every operation works on large ciphertexts instead of machine words.",
                "The word homomorphism comes from algebra: a map that preserves an operation. Textbook RSA "
                "already has one. Because m₁ᵉ · m₂ᵉ = (m₁m₂)ᵉ, the product of two RSA ciphertexts is an "
                "encryption of the product of the plaintexts modulo n. The same property is a weakness when "
                "nobody asked for it. An attacker who sees an RSA ciphertext can multiply it by an "
                "encryption of 2 and obtain a valid ciphertext of twice the secret without knowing the "
                "secret. This is malleability. Real RSA encryption uses OAEP padding precisely to destroy "
                "this structure, so RSA-OAEP is not homomorphic, and it should not be.",
                "Homomorphic schemes are malleable by design, so they can never reach IND-CCA2 security, "
                "where an attacker may ask for decryptions of modified ciphertexts. The right target is "
                "IND-CPA: ciphertexts must be randomized so that two encryptions of the same value look "
                "unrelated. The usual threat model is an honest-but-curious server that follows the "
                "protocol but tries to learn the data. Homomorphic encryption hides inputs from that "
                "server. It does not prove that the server computed the requested function: a server can "
                "return an encryption of any value it can construct. Integrity needs separate tools, such "
                "as verifiable computation (course 30) or several independent servers.",
            ],
            "example": "Textbook RSA, n = 61 × 53 = 3233, e = 17, d = 2753 (teaching key)\n"
                       "E(7)  = 7^17 mod 3233  = 2369\n"
                       "E(11) = 11^17 mod 3233 = 3061\n"
                       "E(7) × E(11) = 2369 × 3061 = 7251509\n"
                       "7251509 mod 3233 = 3123 = E(77)\n"
                       "D(3123) = 3123^2753 mod 3233 = 77 = 7 × 11\n"
                       "Malleability: E(2) = 2^17 mod 3233 = 1752\n"
                       "E(7) × E(2) mod 3233 = 2549 = 14^17 mod 3233 = E(14), built without the key",
            "pitfall": "Assuming that encrypted processing also means correct processing. Homomorphic "
                       "encryption hides the data from the server, but the server can still return the "
                       "encryption of a wrong result; integrity needs verification or redundancy.",
            "question": _q(HE + "-1-q", HE + "-1",
                           "A server holds Paillier ciphertexts of salaries and the public key, but not the "
                           "private key. Which statement is correct?",
                           ["It can decrypt the total, because it computed the total itself.",
                            "It can compute an encryption of the total that only the key holder can read, "
                            "but nothing proves it multiplied the right ciphertexts.",
                            "It learns the total but not the individual salaries.",
                            "It cannot combine ciphertexts at all without the private key."],
                           "b",
                           "Evaluation needs only the public key and yields a ciphertext, so the server "
                           "learns nothing. Homomorphic encryption gives confidentiality, not integrity: a "
                           "dishonest server could return any ciphertext it can build."),
            "checks": [
                {"fn": "math.modPow", "args": ["7", "17", "3233"], "expect": "2369"},
                {"fn": "math.modPow", "args": ["11", "17", "3233"], "expect": "3061"},
                {"fn": "math.mod", "args": ["7251509", "3233"], "expect": "3123"},
                {"fn": "math.modPow", "args": ["3123", "2753", "3233"], "expect": "77"},
                {"fn": "math.modPow", "args": ["2", "17", "3233"], "expect": "1752"},
                {"fn": "math.modPow", "args": ["14", "17", "3233"], "expect": "2549"},
            ],
        },
        {
            "id": HE + "-2",
            "title": "Partially homomorphic schemes: RSA, ElGamal and Paillier",
            "paragraphs": [
                "Partially homomorphic schemes support one operation without limit. Textbook RSA "
                "multiplies, but it is deterministic: equal plaintexts give equal ciphertexts, and anyone "
                "can test a guess by encrypting it. ElGamal in a prime-order group is also multiplicative: "
                "the component-wise product of (g^r₁, m₁·h^r₁) and (g^r₂, m₂·h^r₂) encrypts m₁m₂ with "
                "randomness r₁ + r₂, and it is IND-CPA secure under the decisional Diffie–Hellman "
                "assumption. Exponential ElGamal encrypts gᵐ instead of m, which turns the product into a "
                "sum of exponents. Decryption then ends with a discrete logarithm, so it only works when "
                "the result is small, such as a vote count.",
                "Paillier's scheme (1999) is additive and needs no discrete logarithm. The public key is "
                "n = pq with g = n + 1; a ciphertext is c = gᵐ · rⁿ mod n² with a fresh random r coprime "
                "to n. Multiplying ciphertexts adds the plaintexts modulo n, and raising a ciphertext to a "
                "public power k multiplies its plaintext by k. Security rests on the decisional composite "
                "residuosity assumption: deciding whether a number is an n-th power modulo n² is believed "
                "hard without the factors of n. Because the ciphertext lives modulo n², it is twice as "
                "long as n: a 3072-bit modulus turns each value into a 768-byte ciphertext. ISO/IEC "
                "18033-6:2019 standardizes exponential ElGamal and Paillier.",
                "A somewhat homomorphic scheme supports both addition and multiplication, but only for a "
                "limited number of operations. The Boneh–Goh–Nissim scheme (2005) allows any number of "
                "additions and one multiplication, enough for quadratic formulas such as an encrypted dot "
                "product. Lattice-based schemes behave the same way for a deeper but still bounded "
                "circuit, because each operation adds noise (lesson 4). The choice starts from the "
                "function you need: sums and weighted sums fit Paillier or exponential ElGamal at a modest "
                "cost, while comparisons, products of encrypted values and other non-linear functions need "
                "fully homomorphic encryption.",
            ],
            "example": "Paillier, p = 293, q = 433, g = n + 1 (teaching values)\n"
                       "n = 126869, n² = 16095743161\n"
                       "λ = lcm(292, 432) = 292 × 432 / gcd(292, 432) = 126144 / 4 = 31536\n"
                       "μ = λ⁻¹ mod n = 42173\n"
                       "E(42), r = 17: gᵐ mod n² = 1 + 42n = 5328499;  rⁿ mod n² = 2448436613\n"
                       "  c₁ = 5328499 × 2448436613 = 13046492043933887 mod n² = 6946069532\n"
                       "E(58), r = 31: gᵐ mod n² = 7358403;  rⁿ mod n² = 13785709726\n"
                       "  c₂ = 101440807804927578 mod n² = 10138860321\n"
                       "c₁ × c₂ = 70425228764901839772 mod n² = 9052203707\n"
                       "Decrypt: 9052203707^λ mod n² = 13796242537\n"
                       "  L = (13796242537 − 1) / n = 108744\n"
                       "  m = 108744 × 42173 = 4586060712 mod n = 100 = 42 + 58",
            "pitfall": "Fixing or reusing r. With a fixed r Paillier becomes deterministic: equal values give "
                       "equal ciphertexts and a guess can be tested by encrypting it. Draw a fresh r from a "
                       "CSPRNG for every encryption; the fixed r values here only make the numbers checkable.",
            "question": _q(HE + "-2-q", HE + "-2",
                           "With Paillier ciphertexts c₁ = E(42) and c₂ = E(58) under n = 126869, what does "
                           "c₁ · c₂² mod n² decrypt to?",
                           ["42 × 58² mod n = 14254",
                            "42² + 58 = 1822",
                            "2 × (42 + 58) = 200",
                            "42 + 2 × 58 = 158"],
                           "d",
                           "Multiplying ciphertexts adds plaintexts and raising to a power k multiplies the "
                           "plaintext by k, so c₂² encrypts 116 and c₁ · c₂² encrypts 42 + 116 = 158."),
            "checks": [
                {"fn": "math.gcd", "args": ["292", "432"], "expect": "4"},
                {"fn": "math.modInverse", "args": ["31536", "126869"], "expect": "42173"},
                {"fn": "math.modPow", "args": ["126870", "42", "16095743161"], "expect": "5328499"},
                {"fn": "math.modPow", "args": ["17", "126869", "16095743161"], "expect": "2448436613"},
                {"fn": "math.mod", "args": ["13046492043933887", "16095743161"], "expect": "6946069532"},
                {"fn": "math.modPow", "args": ["126870", "58", "16095743161"], "expect": "7358403"},
                {"fn": "math.modPow", "args": ["31", "126869", "16095743161"], "expect": "13785709726"},
                {"fn": "math.mod", "args": ["101440807804927578", "16095743161"], "expect": "10138860321"},
                {"fn": "math.mod", "args": ["70425228764901839772", "16095743161"], "expect": "9052203707"},
                {"fn": "math.modPow", "args": ["9052203707", "31536", "16095743161"], "expect": "13796242537"},
                {"fn": "math.mod", "args": ["4586060712", "126869"], "expect": "100"},
            ],
        },
        {
            "id": HE + "-3",
            "title": "Fully homomorphic encryption: BGV, BFV, CKKS and TFHE",
            "paragraphs": [
                "Fully homomorphic encryption (FHE) evaluates any function, written as a circuit of "
                "additions and multiplications, on encrypted data. The problem was open for about thirty "
                "years until Craig Gentry's 2009 construction from ideal lattices. His key idea was "
                "bootstrapping: a scheme that can evaluate its own decryption circuit, plus one more "
                "operation, can refresh its ciphertexts and therefore continue without limit (lesson 4). "
                "Gentry's first scheme was far too slow for practice, but it started the line of work that "
                "made FHE usable for selected tasks. Modern schemes base their security on the Learning "
                "With Errors problem over rings, the same family of assumptions as ML-KEM.",
                "Four families are in use. BGV and BFV compute exactly on integers modulo a plaintext "
                "modulus t; batching packs thousands of values into the slots of one ciphertext, so one "
                "homomorphic operation acts on all of them at once. CKKS computes on approximate real or "
                "complex numbers: it treats the noise as part of the rounding error, rescales after each "
                "multiplication and returns results with limited precision, which suits statistics and "
                "machine-learning inference. TFHE and its predecessor FHEW work on bits or small integers "
                "and bootstrap after every gate; programmable bootstrapping evaluates a look-up table while "
                "it refreshes the noise, which makes comparisons cheap. The data type, the circuit depth "
                "and the need for comparisons decide the family.",
                "Standardization is recent. The HomomorphicEncryption.org community published a security "
                "standard in 2018 with lattice parameter tables for 128, 192 and 256-bit security, and "
                "libraries use these tables as defaults. ISO/IEC 18033-6:2019 covers only the partially "
                "homomorphic schemes of lesson 2. ISO/IEC 28033 is the first international FHE series: Part "
                "1 general, Part 2 BGV and BFV, Part 3 CKKS and Part 4 look-up-table arithmetic of the "
                "FHEW/TFHE type. In December 2026 Part 4 was announced as published, while the other parts "
                "were in their final ballot stages with publication expected in 2027; check the ISO "
                "catalogue for each part's current status. For real work use maintained libraries such as "
                "OpenFHE, Microsoft SEAL or TFHE-rs; VoltQuest does not run them in the browser.",
            ],
            "example": "Ciphertext size per value at about 128-bit security\n"
                       "Paillier, 3072-bit n: a ciphertext mod n² has 6144 bits = 768 bytes\n"
                       "CKKS, ring dimension N = 8192, modulus q ≤ 2^218 (HomomorphicEncryption.org table):\n"
                       "  2 polynomials × 8192 coefficients × 218 bits = 3571712 bits = 446464 bytes ≈ 436 KiB\n"
                       "  N/2 = 4096 slots → 446464 / 4096 = 109 bytes per packed value\n"
                       "Plaintext 64-bit value: 8 bytes\n"
                       "Expansion: Paillier 768 / 8 = 96×; packed CKKS 109 / 8 ≈ 14×;\n"
                       "one unpacked CKKS value: 446464 / 8 = 55808×",
            "pitfall": "Treating CKKS results as exact or sharing raw CKKS decryptions. CKKS outputs are "
                       "approximate, and a decryption carries part of the noise, which can leak information "
                       "about the secret key if it is published without the library's protections.",
            "question": _q(HE + "-3-q", HE + "-3",
                           "A service must compare encrypted ages with a threshold of 18 and return an "
                           "encrypted bit. Which family fits best?",
                           ["Paillier, because it adds encrypted values without limit",
                            "CKKS, because it works on real numbers",
                            "TFHE, because programmable bootstrapping evaluates a look-up table such as a "
                            "comparison on small integers",
                            "Exponential ElGamal, because decryption ends with a discrete logarithm"],
                           "c",
                           "A comparison is not a sum, so Paillier and ElGamal cannot do it. CKKS can only "
                           "approximate a step function. TFHE evaluates arbitrary functions of small "
                           "integers through look-up tables during bootstrapping."),
        },
        {
            "id": HE + "-4",
            "title": "Noise growth and bootstrapping",
            "paragraphs": [
                "Lattice-based ciphertexts hide the message under a small random error, the noise. "
                "Decryption removes the large structured part and rounds the noise away, which works only "
                "while the noise stays below a bound set by the parameters. Every homomorphic operation "
                "makes the noise grow. Adding two ciphertexts adds their noise, so additions are cheap. "
                "Multiplying ciphertexts multiplies their noise, so the bit lengths roughly add up: the "
                "noise's bit length grows linearly with the multiplicative depth of the circuit. Once the "
                "noise passes the bound, decryption returns a wrong value without any warning, because the "
                "scheme cannot tell a correct ciphertext from one that has overflowed.",
                "The integer scheme of van Dijk, Gentry, Halevi and Vaikuntanathan (DGHV, 2010) shows this "
                "with plain numbers. The secret key is an odd integer p. A bit m is encrypted as "
                "c = p·q + 2r + m with a large random q and a small random r; the noise is e = 2r + m. "
                "Decryption takes the remainder of c modulo p in the range (−p/2, p/2] and keeps its lowest "
                "bit. Adding ciphertexts adds the noises and XORs the bits; multiplying them multiplies the "
                "noises and ANDs the bits. The lab's noise panel uses this scheme with teaching sizes. Real "
                "DGHV needs integers of millions of bits and is not used in practice.",
                "There are two answers to noise growth. A leveled scheme chooses parameters large enough "
                "for the multiplicative depth of the circuit it must run; BGV and CKKS also shrink the "
                "noise after each multiplication by modulus switching or rescaling, which uses up one level "
                "of a modulus chain. Bootstrapping removes the depth limit: the evaluator holds an "
                "encryption of the secret key and evaluates the decryption circuit homomorphically on the "
                "noisy ciphertext. The result encrypts the same message with noise that depends only on "
                "the decryption circuit. This needs a circular-security assumption, that the key encrypted "
                "under itself is safe to publish, and it costs time: milliseconds per gate in TFHE, much "
                "more for a packed CKKS ciphertext.",
            ],
            "example": "Toy DGHV, secret p = 1009 (decryption is correct while |noise| ≤ 504)\n"
                       "c₁ = 1009 × 50 + 2 × 3 + 1 = 50457    bit 1, noise 7\n"
                       "c₂ = 1009 × 61 + 2 × 5 + 1 = 61560    bit 1, noise 11\n"
                       "c₃ = 1009 × 40 + 2 × 4 + 1 = 40369    bit 1, noise 9\n"
                       "c₁ + c₂ = 112017;  112017 mod 1009 = 18 → bit 0 = 1 XOR 1 ✓\n"
                       "c₁ × c₂ = 3106132920;  3106132920 mod 1009 = 77 → bit 1 = 1 AND 1 ✓\n"
                       "c₁ × c₂ × c₃ = 125391479847480;  mod 1009 = 693 > 504\n"
                       "  centred: 693 − 1009 = −316 → bit 0, but 1 AND 1 AND 1 = 1\n"
                       "  the noise 7 × 11 × 9 = 693 has overflowed: decryption fails silently",
            "pitfall": "Thinking an untrusted server can refresh ciphertexts by decrypting them. The lab's "
                       "Refresh decrypts and re-encrypts with the secret key to show the effect; real "
                       "bootstrapping evaluates decryption homomorphically and never reveals the key.",
            "question": _q(HE + "-4-q", HE + "-4",
                           "In the lab's toy scheme, fresh noise has about 5 bits and the decryption bound is "
                           "about 2^22 for a 24-bit secret. About how many successive multiplications by "
                           "fresh ciphertexts are safe?",
                           ["About 3, because each multiplication adds about 5 bits of noise",
                            "About 20, because each multiplication adds only 1 bit",
                            "Any number, because noise grows only under addition",
                            "None, because the scheme cannot multiply ciphertexts"],
                           "a",
                           "Noise multiplies under multiplication, so its bit length grows by about 5 per "
                           "multiplication: 5, 10, 15, 20 bits after three products, still below 22; a fourth "
                           "or fifth product crosses the bound."),
            "checks": [
                {"fn": "math.mod", "args": ["112017", "1009"], "expect": "18"},
                {"fn": "math.mod", "args": ["3106132920", "1009"], "expect": "77"},
                {"fn": "math.mod", "args": ["125391479847480", "1009"], "expect": "693"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Paillier encryption and decryption (g = n + 1)",
            "equation": "c = gᵐ · rⁿ mod n²;  m = L(c^λ mod n²) · μ mod n, with L(x) = (x − 1) / n, "
                        "λ = lcm(p − 1, q − 1), μ = λ⁻¹ mod n",
            "symbols": "p, q: secret primes; n = pq: public modulus; m: message with 0 ≤ m < n; r: fresh "
                       "random value with gcd(r, n) = 1; c: ciphertext",
            "assumptions": "Decisional composite residuosity for IND-CPA security; p and q of equal length so "
                           "that gcd(n, (p − 1)(q − 1)) = 1; n of at least 3072 bits for 128-bit security",
            "example": "n = 126869, λ = 31536, μ = 42173: E(42) with r = 17 is 6946069532, and "
                       "6946069532^31536 mod n² gives L = 55822, 55822 × 42173 mod n = 42",
        },
        {
            "title": "Paillier homomorphisms",
            "equation": "D(c₁ · c₂ mod n²) = m₁ + m₂ mod n;  D(cᵏ mod n²) = k · m mod n",
            "symbols": "c₁, c₂: ciphertexts of m₁, m₂; k: public integer; D: decryption",
            "assumptions": "Results are reduced modulo n, so sums that reach n wrap around",
            "example": "E(42) · E(58) decrypts to 100; E(42)³ decrypts to 126; E(126860) · E(42) decrypts "
                       "to 126902 − 126869 = 33",
        },
        {
            "title": "DGHV noise",
            "equation": "c = p·q + 2r + m;  m = (c mod p, centred in (−p/2, p/2]) mod 2, correct while "
                        "|2r + m| < p/2",
            "symbols": "p: secret odd integer; q: large random integer; r: small random noise; m: bit",
            "assumptions": "Approximate-GCD hardness for security; noise adds under + and multiplies under ×",
            "example": "p = 1009: noises 7 × 11 = 77 decrypt correctly; 7 × 11 × 9 = 693 > 504 does not",
        },
    ],
    "lab": {
        "tool": "homomorphic",
        "preset": {"panel": "paillier", "p": "293", "q": "433", "m1": "42", "m2": "58", "k": "3",
                   "ops": "add,mul,mul,mul", "secretBits": 24, "noiseBits": 4, "seed": 8},
        "title": "Paillier sums and noise growth",
        "brief": "Add and scale Paillier ciphertexts with the lesson's primes, watch the sum wrap modulo n, "
                 "then follow the noise of an integer FHE-style scheme through additions and multiplications "
                 "until decryption is no longer guaranteed, and compare with a labelled Refresh simulation.",
    },
    "steps": [
        "On the **Paillier** tab keep **Prime p** 293, **Prime q** 433, **m₁** 42, **m₂** 58 and **Scalar k** 3, "
        "then press **Run**. Check n = 126869, n² = 16095743161, λ = 31536 and μ = 42173 against lesson 2.",
        "Read the two ciphertexts, their product modulo n² and its decryption (100). Change **Seed** and press "
        "**Run** again: the random r values and the ciphertexts change, the decrypted results do not.",
        "Set **m₂** to 126860 and press **Run**. The decrypted sum is 33, because 42 + 126860 = 126902 wraps "
        "modulo n. Compare the ciphertexts, which are numbers below n² (up to 34 bits), with the 17-bit "
        "modulus n that bounds every plaintext: that is the size overhead.",
        "Open the **Noise growth** tab with **Operations** add,mul,mul,mul, **Secret size (bits)** 24 and "
        "**Fresh noise (bits)** 4, and press **Run**. The noise grows by about one bit for the addition and "
        "about five bits per multiplication, stays below the bound and every decryption is correct.",
        "Set **Operations** to mul,mul,mul,mul,mul and press **Run**. By the last multiplication the noise has "
        "passed the bound, so decryption is no longer guaranteed. Switch on **Refresh** and run again: the "
        "labelled simulation resets the noise before the bound is reached.",
        "Switch **Refresh** off, press **Run** and then **Compare** to pin the failing run. Raise **Secret size "
        "(bits)** to 48 and press **Run**: the larger bound absorbs the same chain. Read the runs side by side "
        "and press **Explain**.",
    ],
    "expected": "On the Paillier tab the preset gives n = 126869, n² = 16095743161, λ = 31536 and μ = 42173. "
                "The product E(m₁) · E(m₂) mod n² decrypts to 100 = 42 + 58, and the scalar result decrypts to k "
                "times the plaintext it scales (126 = 3 × 42 for E(m₁)³). The ciphertexts themselves depend on the random r values drawn from "
                "the seed; the decrypted results do not.",
    "challenge": {
        "task": "Build a privacy-preserving computation prototype for the fictional Harbor Clinic: two clinics "
                "encrypt their readings m₁ and m₂ under the coordinator's Paillier key, and an evaluator who "
                "holds only the public key computes the weighted score 3·m₁ + m₂ as E(m₁)³ · E(m₂) mod n². Run "
                "it with the lab's defaults, then at a realistic key size with the Python companion, and "
                "document roles, overhead and limits.",
        "acceptance": [
            "Roles and threat model: who holds the private key, what the honest-but-curious evaluator sees "
            "(n and ciphertexts only) and what is out of scope.",
            "The score is evaluated only on ciphertexts, and its decryption equals the plaintext calculation "
            "for the toy inputs and for at least one run with fresh random inputs.",
            "Every encryption uses a fresh random r, shown by encrypting the same value twice and getting two "
            "different ciphertexts.",
            "Overhead measured with a modulus of at least 3072 bits (set MODULUS_BITS = 3072 in the Python "
            "companion): ciphertext size (768 bytes) and time per encryption, evaluation and decryption "
            "against the plaintext calculation.",
            "Limitations: no multiplication of two encrypted values, no proof that the evaluator computed the "
            "right function, toy parameters in the lab; real deployments use an audited library or an FHE "
            "library such as OpenFHE, Microsoft SEAL or TFHE-rs.",
        ],
        "check": {"type": "number", "answer": "184", "normalize": "trim",
                  "hint": "Enter the decryption of E(m₁)³ · E(m₂) mod n² for the lab's default inputs."},
    },
    "practice": [
        _q(HE + "-p1", HE + "-2",
           "Why is the multiplicative homomorphism of textbook RSA unsuitable for private analytics as it is?",
           ["Textbook RSA is deterministic, so equal values give equal ciphertexts and guesses can be tested",
            "RSA ciphertexts cannot be multiplied without the private key",
            "The product of two RSA ciphertexts decrypts to the sum of the plaintexts",
            "RSA needs a discrete logarithm to decrypt a product"],
           "a",
           "Without randomization an observer can encrypt candidate values and compare, so textbook RSA is not "
           "IND-CPA secure. Padding such as OAEP adds randomness but removes the homomorphism."),
        _q(HE + "-p2", HE + "-4",
           "What does the lab's Refresh button do, compared with real bootstrapping?",
           ["Exactly what bootstrapping does, using the public key only",
            "It switches the ciphertext to a smaller modulus, like BGV modulus switching",
            "It decrypts with the secret key and re-encrypts with fresh noise, which only simulates the result "
            "of bootstrapping",
            "It adds a fresh encryption of 0, which removes the noise"],
           "c",
           "Real bootstrapping evaluates the decryption circuit homomorphically with an encrypted secret key, "
           "so the evaluator never sees the key. The lab's simulation needs the key and is labelled as such."),
        _q(HE + "-p3", HE + "-3",
           "Which statement about homomorphic encryption standards at the end of 2026 is accurate?",
           ["No homomorphic scheme has ever been standardized",
            "ISO/IEC 18033-6:2019 standardizes CKKS and TFHE",
            "FIPS 203 standardizes BFV for federal use",
            "ISO/IEC 18033-6:2019 covers Paillier and exponential ElGamal, while the ISO/IEC 28033 series "
            "for FHE was in its final stages"],
           "d",
           "ISO/IEC 18033-6 covers two partially homomorphic schemes. The FHE series ISO/IEC 28033 has parts "
           "for BGV/BFV, CKKS and look-up-table arithmetic; FIPS 203 is ML-KEM, not an FHE standard."),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            _q(HE + "-e1", HE + "-1",
               "Why can no homomorphic encryption scheme be IND-CCA2 secure?",
               ["Because its keys are too short",
                "Because an attacker can transform a challenge ciphertext into a related one and ask the "
                "decryption oracle about it",
                "Because homomorphic ciphertexts are deterministic",
                "Because decryption needs a discrete logarithm"],
               "b",
               "Malleability is the feature: from c = E(m) anyone can build E(m + 1) or E(2m), which the CCA2 "
               "oracle will decrypt and reveal m. IND-CPA is the achievable and required goal."),
            _q(HE + "-e2", HE + "-2",
               "A Paillier key has a 3072-bit modulus n. How large is each ciphertext?",
               ["768 bytes, because ciphertexts are computed modulo n²",
                "384 bytes, the size of n",
                "32 bytes, like an AES-GCM tag plus nonce",
                "6144 bytes, because every bit is encrypted separately"],
               "a",
               "Ciphertexts live modulo n², which has 2 × 3072 = 6144 bits, that is 768 bytes, regardless of "
               "how small the encrypted value is."),
            _q(HE + "-e3", HE + "-4",
               "What does bootstrapping require that ordinary homomorphic evaluation does not?",
               ["The private key, sent to the evaluator",
                "A plaintext copy of the data",
                "A trusted third party that re-encrypts ciphertexts",
                "An encryption of the secret key under itself, which assumes circular security"],
               "d",
               "The evaluator runs the decryption circuit homomorphically on an encrypted secret key. Its "
               "security relies on the assumption that publishing that encrypted key is safe."),
            _q(HE + "-e4", HE + "-3",
               "Which description matches CKKS?",
               ["Exact arithmetic on bits with a bootstrap after every gate",
                "Additive encryption with decryption by discrete logarithm",
                "Approximate arithmetic on real or complex numbers with rescaling after multiplications",
                "Multiplicative encryption that is deterministic"],
               "c",
               "CKKS treats noise as rounding error and rescales to keep it in check, so its results are "
               "approximate. TFHE works gate by gate; exponential ElGamal is additive with a discrete log."),
            _q(HE + "-e5", HE + "-2",
               "With n = 126869, E(126860) · E(42) mod n² decrypts to which value?",
               ["126902",
                "33, because Paillier adds plaintexts modulo n",
                "0, because the sum overflows",
                "126860 × 42 mod n"],
               "b",
               "The plaintext space is the integers modulo n, so 126860 + 42 = 126902 wraps to 126902 − 126869 "
               "= 33. Applications must keep sums below n or detect the wrap."),
        ],
    },
    "sources": [
        {"title": "HomomorphicEncryption.org: Homomorphic Encryption Security Standard",
         "url": "https://homomorphicencryption.org/standard/"},
        {"title": "ISO/IEC 18033-6:2019 Encryption algorithms, Part 6: Homomorphic encryption",
         "url": "https://www.iso.org/standard/67740.html"},
        {"title": "Craig Gentry: A Fully Homomorphic Encryption Scheme (PhD thesis, 2009)",
         "url": "https://crypto.stanford.edu/craig/"},
        {"title": "OpenFHE: open-source fully homomorphic encryption library", "url": "https://openfhe.org/"},
        {"title": "Microsoft SEAL (BFV, BGV and CKKS)", "url": "https://github.com/microsoft/SEAL"},
    ],
}


# ---------------------------------------------------------------------------------------------------
# Course 30 — Advanced Cryptographic Constructions
# ---------------------------------------------------------------------------------------------------
AC = "crypto-advanced-constructions"

CONSTRUCTIONS = {
    "id": AC,
    "version": 1,
    "order": 30,
    "level": "expert",
    "category": "constructions",
    "title": "Advanced Cryptographic Constructions",
    "summary": "Build tamper-evident logs with RFC 9162 Merkle trees, commit to values with hash and Pedersen "
               "commitments, transfer one of two secrets obliviously, and check a claimed computation faster "
               "than redoing it with Freivalds' algorithm.",
    "difficulty": "Advanced",
    "minutes": 105,
    "prerequisites": ["crypto-hashing-introduction", "crypto-zero-knowledge"],
    "objectives": [
        "Compute RFC 9162 Merkle roots and verify inclusion proofs with domain-separated hashes",
        "Explain the hiding and binding properties of hash and Pedersen commitments and how each fails",
        "Trace a 1-out-of-2 oblivious transfer and state what each party learns",
        "Verify a matrix product with Freivalds' check and bound its error probability",
        "Explain what SNARKs and STARKs prove, under which assumptions and at what cost",
    ],
    "lessons": [
        {
            "id": AC + "-1",
            "title": "Merkle trees and authenticated data structures",
            "paragraphs": [
                "A Merkle tree commits to a list of records with one hash, the root. Each record is hashed "
                "into a leaf, each pair of nodes is hashed into a parent, and the hash at the top depends on "
                "every record and its position. Anyone who trusts the root can check that a record is in the "
                "list with an inclusion proof: the sibling hashes on the path from the leaf to the root, "
                "about log₂ n hashes for n records. A log of a million records needs a proof of 20 hashes, "
                "640 bytes with SHA-256, instead of the whole log. Certificate Transparency, software "
                "transparency logs and content-addressed storage are built on this idea.",
                "RFC 9162, Certificate Transparency version 2.0, which obsoletes RFC 6962, fixes the details. "
                "A leaf hash is SHA-256(0x00 ‖ data) and an interior node is SHA-256(0x01 ‖ left ‖ right). "
                "For n > 1 records the tree splits at k, the largest power of two smaller than n, so a tree "
                "of five records is a full tree of four plus a single leaf; no record is duplicated. The "
                "empty tree hashes to SHA-256 of zero bytes. A verifier recomputes the root from the leaf and "
                "the path, deciding at each level from the leaf index and the tree size whether the sibling "
                "goes on the left or on the right, and compares the result with the trusted root.",
                "The two prefix bytes are domain separation, and they are not decoration. Without them an "
                "interior node is the hash of a 64-byte string, the two child hashes, and that string could "
                "also be presented as a record. For four records with leaf hashes h₀ … h₃, the two 64-byte "
                "records h₀‖h₁ and h₂‖h₃ then give the same root as the original four. This is a "
                "second-preimage attack on the tree, not on SHA-256. Trees that duplicate the last node of an "
                "odd level have a related flaw: two different lists share one root. A root also proves "
                "nothing about time or completeness unless the log publishes signed tree heads and "
                "consistency proofs between them.",
            ],
            "example": "RFC 9162 tree over four records (SHA-256; inner values shortened to 16 hex digits)\n"
                       "leaf 0 = H(0x00 ‖ \"doc-001\") = 8742e2d9e6317bdd…\n"
                       "leaf 1 = H(0x00 ‖ \"doc-002\") = f789a5178a1c4442…\n"
                       "leaf 2 = H(0x00 ‖ \"doc-003\") = d4669643280b3be1…\n"
                       "leaf 3 = H(0x00 ‖ \"doc-004\") = debf027b15c2bf99…\n"
                       "n01 = H(0x01 ‖ leaf 0 ‖ leaf 1) = d13659ee441a3864…\n"
                       "n23 = H(0x01 ‖ leaf 2 ‖ leaf 3) = bbafe9e3db9e82d4…\n"
                       "root = H(0x01 ‖ n01 ‖ n23)\n"
                       "     = 8204b931b5006799a62d03bbccfdbd9c7052b955337535c39857ebef601ae9e0\n"
                       "Proof for leaf 2: [leaf 3, n01]\n"
                       "  H(0x01 ‖ n01 ‖ H(0x01 ‖ leaf 2 ‖ leaf 3)) = root ✓\n"
                       "Change \"doc-003\" to \"doc-00X\": root = b86b93a33f9b4d64… and the proof fails",
            "pitfall": "Hashing leaves and interior nodes the same way. Without the 0x00 and 0x01 prefixes a "
                       "64-byte pair of child hashes can pose as a record, so two different lists share one "
                       "root and a forged inclusion proof verifies.",
            "question": _q(AC + "-1-q", AC + "-1",
                           "How does RFC 9162 build the tree for five records?",
                           ["A full tree of the first four records and a single leaf for the fifth, joined "
                            "by one interior node",
                            "Two subtrees of three and two records",
                            "The fifth record is duplicated so that every level has an even count",
                            "Two subtrees of two and three records"],
                           "a",
                           "The split point k is the largest power of two smaller than n, here 4. Nothing is "
                           "duplicated, which avoids the flaw where two different lists share a root."),
        },
        {
            "id": AC + "-2",
            "title": "Commitment schemes",
            "paragraphs": [
                "A commitment scheme is a digital sealed envelope. In the commit phase a party publishes "
                "C = Commit(m, r) for a value m and a random opening value r; later it reveals m and r, and "
                "anyone can recompute C. Two properties matter. Hiding: C reveals nothing about m before the "
                "opening. Binding: the committer cannot find a second pair (m′, r′) with the same C, so it "
                "cannot change its mind. Commitments appear in coin flipping over a network, sealed-bid "
                "auctions, zero-knowledge proofs (the first message of a Schnorr proof is a commitment) and "
                "in registries that must show that a document existed before it was revealed.",
                "A hash commitment C = SHA-256(r ‖ m) is computationally binding if SHA-256 is collision "
                "resistant. Hiding needs the randomness: a hash of the value alone is deterministic, so "
                "anyone can hash every candidate value, which for a coin flip or a vote among four candidates "
                "takes a few guesses. The random r must be long, at least 128 bits and commonly 256, fresh "
                "for every commitment and from a CSPRNG. The encoding of r and m must be unambiguous, for "
                "example a fixed-length r or a length prefix, so that one string cannot be split into two "
                "different pairs. Opening compares digests, which should be done in constant time.",
                "A Pedersen commitment works in a group of prime order q with two generators g and h: "
                "C = gᵐ · hʳ mod p. It is perfectly hiding, because for every possible m some r gives the "
                "same C, and computationally binding under the discrete-logarithm assumption. Binding fails "
                "completely for anyone who knows x = log_g h: from one opening (m, r) they compute an opening "
                "to any m′ with r′ = r + (m − m′)/x mod q. So h must be generated so that nobody knows x, for "
                "example by hashing to the group. Pedersen commitments are also additively homomorphic: "
                "C(m₁, r₁) · C(m₂, r₂) = C(m₁ + m₂, r₁ + r₂), which zero-knowledge range proofs and "
                "confidential amounts use.",
            ],
            "example": "Unsalted hash commitments to a coin flip (anyone can test both values):\n"
                       "SHA-256(\"heads\") = 5c0bc2423c1af18cd0172a4d1f84c01af25a3ee3c5ccd217e8e8a48924fe414e\n"
                       "SHA-256(\"tails\") = ae7a4a6cba2f9fb1d8b9fab5e86d674bd0cd078ee2bfad8f30456c5c9c248d62\n"
                       "Salted, r = 7c1e94b2a05d3f86e2c4b8a1d9f0637e (128 bits, fixed length):\n"
                       "SHA-256(\"7c1e94b2a05d3f86e2c4b8a1d9f0637e|heads\")\n"
                       "  = 8cc624025773af6f41247460c88a2bb1fb529621d63fd8493c43d2edc59f457f\n"
                       "Pedersen, p = 2039, q = 1019, g = 4, h = 9 (teaching values), m = 7, r = 345:\n"
                       "  4^7 mod 2039 = 72;  9^345 mod 2039 = 1672\n"
                       "  C = 72 × 1672 = 120384 mod 2039 = 83\n"
                       "Trapdoor: 4^515 mod 2039 = 9, so whoever knows x = 515 opens\n"
                       "  the same C = 83 to m′ = 100 with r′ = 345 + (7 − 100)/515 mod 1019 = 606",
            "pitfall": "Committing to a low-entropy value with a bare hash. SHA-256(\"heads\") is binding but "
                       "not hiding: anyone can hash both outcomes and read the commitment before it is opened.",
            "question": _q(AC + "-2-q", AC + "-2",
                           "In a Pedersen commitment scheme the committer generated h = g^x and kept x. "
                           "Which property is lost?",
                           ["Hiding, because x reveals m to every observer",
                            "Correctness, because honest openings no longer verify",
                            "Binding, because the committer can open one commitment to any value",
                            "Nothing, because the discrete logarithm is still hard for others"],
                           "c",
                           "With x the committer solves gᵐ hʳ = gᵐ′ hʳ′ for r′ = r + (m − m′)/x mod q. "
                           "Hiding still holds, but the commitment no longer binds."),
            "checks": [
                {"fn": "hash.sha256", "args": ["heads"],
                 "expect": "5c0bc2423c1af18cd0172a4d1f84c01af25a3ee3c5ccd217e8e8a48924fe414e"},
                {"fn": "hash.sha256", "args": ["tails"],
                 "expect": "ae7a4a6cba2f9fb1d8b9fab5e86d674bd0cd078ee2bfad8f30456c5c9c248d62"},
                {"fn": "hash.sha256", "args": ["7c1e94b2a05d3f86e2c4b8a1d9f0637e|heads"],
                 "expect": "8cc624025773af6f41247460c88a2bb1fb529621d63fd8493c43d2edc59f457f"},
                {"fn": "math.modPow", "args": ["4", "7", "2039"], "expect": "72"},
                {"fn": "math.modPow", "args": ["9", "345", "2039"], "expect": "1672"},
                {"fn": "math.mod", "args": ["120384", "2039"], "expect": "83"},
                {"fn": "math.modPow", "args": ["4", "515", "2039"], "expect": "9"},
            ],
        },
        {
            "id": AC + "-3",
            "title": "Oblivious transfer",
            "paragraphs": [
                "In a 1-out-of-2 oblivious transfer (OT) a sender holds two messages m₀ and m₁ and a receiver "
                "holds a choice bit b. At the end the receiver learns m_b and nothing about the other "
                "message, and the sender learns nothing about b. Both conditions are needed: a sender who "
                "sends both messages leaks the other one, and a receiver who asks for one message reveals b. "
                "OT looks like a puzzle, but it is complete for secure computation: any function of two "
                "parties' inputs can be computed securely from OT alone, and garbled circuits (course 28) "
                "use one OT per input bit of the evaluator.",
                "Even, Goldreich and Lempel (1985) gave a simple construction from RSA that is secure against "
                "semi-honest parties. The sender publishes an RSA key (n, e) and two random values x₀ and x₁. "
                "The receiver picks a random k and returns v = (x_b + kᵉ) mod n. The sender computes "
                "k₀ = (v − x₀)ᵈ and k₁ = (v − x₁)ᵈ modulo n and sends m₀ + k₀ and m₁ + k₁. One of k₀ and k₁ "
                "equals k, so the receiver removes it from its chosen message; the other is an RSA "
                "decryption of a value it cannot predict. The sender sees only v, which is uniformly "
                "distributed whatever b is, so it learns nothing about the choice.",
                "Semi-honest security is a real limitation. A malicious receiver who sends "
                "v = (x₀ + x₁)/2 mod n makes k₀ = −k₁, and then the sum of the two masked messages reveals "
                "m₀ + m₁. Protocols for malicious parties add checks or use other assumptions; modern base "
                "OTs are built from elliptic-curve Diffie–Hellman or, for post-quantum security, from "
                "lattice-based KEMs. Public-key operations are slow, so OT extension (Ishai, Kilian, Nissim "
                "and Petrank, 2003) runs about 128 base OTs and turns them into millions of OTs using only "
                "symmetric primitives such as hashing. That is why large secure computations are practical.",
            ],
            "example": "Even–Goldreich–Lempel OT, teaching RSA key n = 3233, e = 17, d = 2753\n"
                       "Sender:   m₀ = 1111, m₁ = 2222; random x₀ = 600, x₁ = 1500\n"
                       "Receiver: choice b = 1, random k = 99\n"
                       "  kᵉ = 99^17 mod 3233 = 281\n"
                       "  v = (x₁ + kᵉ) mod n = 1500 + 281 = 1781\n"
                       "Sender:   k₀ = (v − x₀)ᵈ = 1181^2753 mod 3233 = 134\n"
                       "          k₁ = (v − x₁)ᵈ = 281^2753 mod 3233 = 99\n"
                       "          sends m₀ + k₀ = 1245 and m₁ + k₁ = 2321 (mod n)\n"
                       "Receiver: 2321 − 99 = 2222 = m₁ ✓;  1245 − 99 = 1146 says nothing about m₀\n"
                       "Cheating receiver, v = (600 + 1500)/2 = 1050: k₀ = 1741, k₁ = 1492,\n"
                       "  k₀ + k₁ = 3233 ≡ 0, so (m₀ + k₀) + (m₁ + k₁) ≡ m₀ + m₁ = 3333 ≡ 100 (mod n)",
            "pitfall": "Treating a semi-honest OT as secure against cheating parties. In this protocol a "
                       "receiver that sends v = (x₀ + x₁)/2 mod n learns m₀ + m₁; malicious security needs "
                       "extra checks or a different protocol.",
            "question": _q(AC + "-3-q", AC + "-3",
                           "In the Even–Goldreich–Lempel protocol, why does the sender learn nothing about "
                           "the receiver's choice b?",
                           ["Because the sender never sees any message from the receiver",
                            "Because v = x_b + kᵉ mod n with a random k is uniformly distributed for either "
                            "value of b",
                            "Because the receiver encrypts b with AES first",
                            "Because x₀ and x₁ are kept secret from the receiver"],
                           "b",
                           "kᵉ mod n is uniformly random when k is, so adding x₀ or x₁ gives the same "
                           "distribution. x₀ and x₁ are public; the hiding comes from the receiver's k."),
            "checks": [
                {"fn": "math.modPow", "args": ["99", "17", "3233"], "expect": "281"},
                {"fn": "math.modPow", "args": ["1181", "2753", "3233"], "expect": "134"},
                {"fn": "math.modPow", "args": ["281", "2753", "3233"], "expect": "99"},
                {"fn": "math.modPow", "args": ["450", "2753", "3233"], "expect": "1741"},
                {"fn": "math.modPow", "args": ["2783", "2753", "3233"], "expect": "1492"},
                {"fn": "math.mod", "args": ["3333", "3233"], "expect": "100"},
            ],
        },
        {
            "id": AC + "-4",
            "title": "Verifiable computation and proof systems",
            "paragraphs": [
                "Verifiable computation lets a weak verifier check that a powerful prover computed f(x) "
                "correctly, with much less work than computing f itself. Freivalds' algorithm (1977) is the "
                "classic example. To check a claimed product C = A·B of n × n matrices, pick a random vector r "
                "with entries 0 or 1 and compare A(Br) with Cr. That costs three matrix-vector products, "
                "O(n²) operations, against O(n³) for the schoolbook product. If C is correct the test always "
                "passes. If C is wrong, the difference AB − C has a non-zero row, and a random r exposes it "
                "with probability at least 1/2.",
                "Repetition makes the error small: k independent rounds miss a wrong product with "
                "probability at most 2⁻ᵏ, so 10 rounds leave about 1 chance in 1024 and 40 rounds about 1 in "
                "a trillion. This is the basic pattern of probabilistic verification: a random challenge that "
                "a cheater would have to anticipate. The randomness must come from the verifier and stay "
                "unpredictable to the prover until the claim is fixed; a prover that knows r can tailor C to "
                "pass. Freivalds' check needs no cryptography at all, but it only covers one problem. "
                "General verifiable computation needs proof systems.",
                "A SNARK (succinct non-interactive argument of knowledge) proves that a computation, "
                "expressed as an arithmetic circuit, was carried out correctly, with a short proof, often a "
                "few hundred bytes, and fast verification. Pairing-based SNARKs such as Groth16 need a "
                "trusted setup per circuit, rest on strong assumptions about pairing groups and are not "
                "post-quantum. STARKs need no trusted setup and use only hash functions, which makes them "
                "plausibly post-quantum, at the cost of proofs of tens to hundreds of kilobytes. Both prove "
                "only what the circuit encodes: an under-constrained circuit accepts wrong computations, a "
                "bug found again and again in deployed systems. The ZKProof community works on shared "
                "standards for these systems.",
            ],
            "example": "Freivalds' check of a wrong claim, A = [[2, 3], [1, 4]], B = [[5, 0], [1, 2]]\n"
                       "True product AB = [[13, 6], [9, 8]];  claimed C = [[13, 6], [9, 9]]\n"
                       "r = (1, 0): Br = (5, 1), A(Br) = (13, 9),  Cr = (13, 9)  → passes (missed)\n"
                       "r = (0, 1): Br = (0, 2), A(Br) = (6, 8),   Cr = (6, 9)   → mismatch, caught\n"
                       "r = (1, 1): Br = (5, 3), A(Br) = (19, 17), Cr = (19, 18) → mismatch, caught\n"
                       "r = (0, 0): both sides are (0, 0)                        → passes (missed)\n"
                       "2 of 4 vectors catch the error: 1/2 per round\n"
                       "10 rounds miss it with probability ≤ 2^-10 = 1/1024 ≈ 0.001",
            "pitfall": "Letting the prover choose or predict the random vector. Freivalds' bound holds only "
                       "when the verifier draws r with a good generator after the claimed result is fixed.",
            "question": _q(AC + "-4-q", AC + "-4",
                           "A verifier runs 20 independent rounds of Freivalds' check on a wrong 500 × 500 "
                           "product. What bounds the chance that the error goes unnoticed?",
                           ["1/20, one chance per round",
                            "1/500, one chance per row",
                            "It depends on the size of the entries and can be close to 1",
                            "2⁻²⁰, about one in a million"],
                           "d",
                           "Each round catches a wrong product with probability at least 1/2, independently, "
                           "so all 20 rounds miss it with probability at most (1/2)²⁰ = 2⁻²⁰."),
        },
    ],
    "formulas": [
        {
            "title": "Freivalds' error bound",
            "equation": "Pr[a wrong C passes k rounds] ≤ 2⁻ᵏ, with r drawn uniformly from {0, 1}ⁿ each round",
            "symbols": "A, B, C: n × n matrices; r: random vector; k: number of rounds",
            "assumptions": "The verifier's r is unpredictable to the prover and drawn after C is fixed; "
                           "arithmetic is exact (integers or a field)",
            "example": "k = 10: 2⁻¹⁰ = 1/1024 ≈ 0.001; k = 40: 2⁻⁴⁰ ≈ 9.1 × 10⁻¹³",
        },
        {
            "title": "Merkle inclusion proof size",
            "equation": "|proof| ≤ ⌈log₂ n⌉ hashes",
            "symbols": "n: number of records in the tree; each hash is 32 bytes with SHA-256",
            "assumptions": "SHA-256 is second-preimage resistant; leaves and nodes use distinct prefixes "
                           "(0x00 and 0x01)",
            "example": "n = 1000000: ⌈log₂ 1000000⌉ = 20 hashes × 32 bytes = 640 bytes",
        },
        {
            "title": "Pedersen commitment",
            "equation": "C = gᵐ · hʳ mod p;  C(m₁, r₁) · C(m₂, r₂) = C(m₁ + m₂, r₁ + r₂)",
            "symbols": "g, h: generators of a subgroup of prime order q; m: value; r: random opening value",
            "assumptions": "Nobody knows log_g h; binding rests on the discrete-logarithm assumption, hiding "
                           "is perfect",
            "example": "p = 2039, g = 4, h = 9: C(7, 345) = 83, C(5, 100) = 941, 83 × 941 mod 2039 = 621 = "
                       "C(12, 445)",
        },
    ],
    "lab": {
        "tool": "constructions",
        "preset": {"panel": "merkle", "leaves": "doc-001\ndoc-002\ndoc-003\ndoc-004", "leafIndex": 2,
                   "tamperIndex": -1, "commitValue": "heads", "salted": True,
                   "otMessages": "left secret|right secret", "otChoice": 0, "size": 3, "rounds": 10,
                   "injectError": True, "seed": 12},
        "title": "Merkle proofs, commitments, oblivious transfer and Freivalds' check",
        "brief": "Build an RFC 9162 Merkle tree over four document names and verify an inclusion proof, "
                 "tamper with a leaf, compare salted and unsalted commitments, run a 1-out-of-2 oblivious "
                 "transfer and catch a wrong matrix product with Freivalds' check.",
    },
    "steps": [
        "On the **Merkle tree** tab keep the four **Leaves** doc-001 … doc-004 and press **Run**. Compare the "
        "root with lesson 1 (8204b931…) and find the four leaf hashes and the two interior nodes.",
        "Read the inclusion proof for **Prove leaf** 2: two sibling hashes. Recompute the root in the order "
        "the proof gives and note which sibling goes on the left at each level.",
        "Set **Tamper with leaf** to 2 and press **Run**. The tampered leaf, its parent and the root change, "
        "and the old proof no longer verifies against the published root.",
        "Open the **Commitment** tab with **Value** heads. Run it with **Use a salt** on and then off, and "
        "explain why the unsalted commitment can be opened by anyone who tries the values heads and tails.",
        "Open the **Oblivious transfer** tab, keep **Sender messages** and run it with **Receiver choice** 0 "
        "and then 1. Check that the receiver ends with only the chosen message and the sender's view does not "
        "reveal the choice.",
        "Open the **Freivalds check** tab with **Matrix size** 3, **Rounds** 10 and **Inject an error** on, "
        "then press **Run**; repeat with **Inject an error** off. Relate the rounds that catch the error to "
        "the bound 2⁻¹⁰.",
    ],
    "expected": "With the preset the Merkle tree has four leaves and the root "
                "8204b931b5006799a62d03bbccfdbd9c7052b955337535c39857ebef601ae9e0, computed with "
                "leaf = SHA-256(0x00 ‖ data) and node = SHA-256(0x01 ‖ left ‖ right). The inclusion proof for "
                "the selected leaf consists of two sibling hashes (log₂ 4 = 2) and verifies against the root.",
    "challenge": {
        "task": "Build a tamper-evident document registry for the fictional notary office Larkspur Records. "
                "Documents are added as records of an RFC 9162 Merkle tree whose root is published after every "
                "batch; sealed bids are entered as salted hash commitments and opened later. Show that any "
                "change to a registered document or a sealed bid is detected.",
        "acceptance": [
            "Records are hashed with the 0x00/0x01 prefixes of RFC 9162 and the root of doc-001 … doc-004 "
            "matches the reference value of lesson 1.",
            "Inclusion proofs are generated for every record and verified against the published root; a "
            "modified record, a wrong index and a modified sibling hash are each rejected.",
            "Sealed entries use commitments with a fresh random value of at least 128 bits from a CSPRNG and "
            "an unambiguous encoding, and openings are compared in constant time.",
            "The registry explains what a root does not prove (time, completeness) and how signed tree heads "
            "and consistency proofs between successive roots would cover it.",
            "A short test report shows the second-preimage forgery succeeding on a tree without prefixes and "
            "failing on the registry.",
        ],
        "check": {"type": "text", "answer": "8204b931b5006799a62d03bbccfdbd9c7052b955337535c39857ebef601ae9e0",
                  "normalize": "lower",
                  "hint": "Enter the 64-hex-digit root your registry computes for doc-001, doc-002, doc-003, "
                          "doc-004."},
    },
    "practice": [
        _q(AC + "-p1", AC + "-1",
           "Why does RFC 9162 hash leaves as SHA-256(0x00 ‖ data) and nodes as SHA-256(0x01 ‖ left ‖ right)?",
           ["To make the tree faster to compute",
            "To make the root depend on the order of the records",
            "To encrypt the records before hashing",
            "So that an interior node's input can never be presented as a record, which prevents a "
            "second-preimage forgery of the tree"],
           "d",
           "Without distinct prefixes a 64-byte concatenation of two child hashes is also a valid record, so "
           "a shorter, different list can produce the same root."),
        _q(AC + "-p2", AC + "-2",
           "Which pair describes a Pedersen commitment when nobody knows log_g h?",
           ["Computationally hiding and perfectly binding",
            "Perfectly hiding and computationally binding",
            "Perfectly hiding and perfectly binding",
            "Neither hiding nor binding without a salt"],
           "b",
           "Every value m has some opening r that produces C, so C carries no information about m. Opening to "
           "two values would reveal log_g h, so binding rests on the discrete-logarithm assumption."),
        _q(AC + "-p3", AC + "-4",
           "What does one round of Freivalds' check cost for n × n matrices?",
           ["O(n²): three matrix-vector products",
            "O(n³): one full matrix product",
            "O(n): one row of each matrix",
            "O(log n): a few random positions"],
           "a",
           "Computing Br, then A(Br) and Cr are three matrix-vector products of n² multiplications each, much "
           "cheaper than the O(n³) schoolbook product."),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            _q(AC + "-e1", AC + "-1",
               "A transparency log holds 1,000,000 records. How many SHA-256 hashes does an inclusion proof "
               "contain at most?",
               ["1,000,000, one per record",
                "1,000, the square root",
                "20, because ⌈log₂ 1,000,000⌉ = 20",
                "1, the root"],
               "c",
               "The proof holds one sibling hash per level, at most ⌈log₂ n⌉ = 20 hashes, or 640 bytes."),
            _q(AC + "-e2", AC + "-3",
               "What does OT extension achieve?",
               ["Many OTs from about 128 base OTs plus cheap symmetric operations",
                "1-out-of-n OT without any public-key operation at all",
                "Security against malicious senders for free",
                "OT whose sender learns the receiver's choice"],
               "a",
               "Public-key OTs are slow; extension protocols in the line of Ishai–Kilian–Nissim–Petrank run a "
               "small number of base OTs and derive millions more with hashing."),
            _q(AC + "-e3", AC + "-2",
               "A registry commits to every document as SHA-256(salt ‖ document) with one salt reused for all "
               "documents. What leaks?",
               ["Nothing, because one salt is enough to hide every document",
                "The salt itself, which appears in the digest",
                "The document lengths, because SHA-256 output grows with the input",
                "Whether two committed documents are equal, because equal inputs give equal commitments"],
               "d",
               "A reused salt makes the commitment deterministic across documents: equal documents give equal "
               "digests, and a guessed document can be tested once the salt is known. Use a fresh salt."),
            _q(AC + "-e4", AC + "-4",
               "Which statement about SNARKs and STARKs is accurate?",
               ["Both always need a trusted setup ceremony",
                "STARKs need no trusted setup and rely on hash functions, with larger proofs than "
                "pairing-based SNARKs",
                "SNARK proofs grow linearly with the size of the computation",
                "A valid proof shows the computation is correct even if the circuit is under-constrained"],
               "b",
               "Pairing-based SNARKs such as Groth16 need a setup and give proofs of a few hundred bytes; STARKs "
               "are transparent and hash-based with proofs of tens to hundreds of kilobytes. Neither "
               "can fix a wrong circuit."),
            _q(AC + "-e5", AC + "-3",
               "In a 1-out-of-2 oblivious transfer, what does an honest receiver with choice b = 0 learn?",
               ["Both messages, but the sender does not know it",
                "m₁ only, because the choice is inverted",
                "m₀ and nothing about m₁",
                "m₀ ⊕ m₁"],
               "c",
               "OT's receiver security hides b from the sender, and its sender security means the receiver "
               "gets exactly the chosen message and nothing about the other."),
        ],
    },
    "sources": [
        {"title": "RFC 9162: Certificate Transparency Version 2.0", "url": "https://www.rfc-editor.org/rfc/rfc9162"},
        {"title": "Boneh and Shoup: A Graduate Course in Applied Cryptography", "url": "https://toc.cryptobook.us/"},
        {"title": "Even, Goldreich and Lempel: A Randomized Protocol for Signing Contracts (CACM 1985)",
         "url": "https://doi.org/10.1145/3812.3818"},
        {"title": "ZKProof: community standards for zero-knowledge proofs", "url": "https://zkproof.org/"},
    ],
}


# ---------------------------------------------------------------------------------------------------
# Course 31 — Formal Verification and Cryptographic Research
# ---------------------------------------------------------------------------------------------------
FV = "crypto-formal-verification"

FORMAL = {
    "id": FV,
    "version": 1,
    "order": 31,
    "level": "expert",
    "category": "formal-methods",
    "title": "Formal Verification and Cryptographic Research",
    "summary": "Model protocols the way verification tools do: symbolic and computational models, secrecy and "
               "agreement properties, the Dolev–Yao attacker behind Lowe's attack on Needham–Schroeder, and "
               "how to read and reproduce a verification result.",
    "difficulty": "Advanced",
    "minutes": 110,
    "prerequisites": ["crypto-security-models", "crypto-tls"],
    "objectives": [
        "Distinguish symbolic and computational models and name the tools that work in each",
        "State secrecy, agreement and forward-secrecy properties precisely enough to verify them",
        "Apply Dolev–Yao deduction rules and reconstruct Lowe's attack on Needham–Schroeder public key",
        "Write a reproducible verification report with model files, tool versions, commands and scope",
    ],
    "lessons": [
        {
            "id": FV + "-1",
            "title": "Formal methods in cryptographic engineering",
            "paragraphs": [
                "Cryptographic protocols fail more often in their logic than in their primitives. A protocol "
                "can use perfect encryption and still let an attacker replay, reflect or redirect messages. "
                "Formal methods describe the protocol and its security goals in a precise language and then "
                "check by machine whether any attacker allowed by the model can violate a goal. They have "
                "found flaws in published protocols and now feed into protocol design: TLS 1.3, today RFC "
                "9846, was analysed with several tools while it was being standardized, and the analyses "
                "changed the drafts. The value is not a badge but a precise statement: this protocol, in "
                "this model, under these assumptions, has these properties.",
                "There are two main models. In the symbolic model, named after Dolev and Yao, messages are "
                "terms and cryptography is perfect: a ciphertext opens only with its key and a nonce cannot "
                "be guessed. Proofs can be largely automated and cover an unbounded number of sessions; "
                "Tamarin and ProVerif work in this model. In the computational model messages are bit "
                "strings, the attacker is any probabilistic polynomial-time algorithm, and security is a "
                "bound on its advantage, proved by a sequence of games that reduces to assumptions such as "
                "the IND-CCA security of the encryption. CryptoVerif and EasyCrypt work here. Computational "
                "proofs say more but are harder to produce, so many projects use both.",
                "A third line verifies code rather than designs. HACL* is a cryptographic library written in "
                "the verification language F* and compiled to C, with machine-checked proofs of memory "
                "safety, functional correctness against a mathematical specification and secret-independent "
                "timing for the code it covers. Verified code closes the gap between specification and "
                "implementation, but only for the properties proved and only down to the compiler and the "
                "hardware. Every formal result therefore has a boundary: the attacker model, the abstraction "
                "of the primitives, the number of sessions and the parts of the system left outside. Reading "
                "that boundary is part of using the result.",
            ],
            "example": "What each approach states, and what it leaves out\n"
                       "Symbolic (Tamarin, ProVerif):\n"
                       "  'no Dolev–Yao attacker learns k, for any number of sessions'\n"
                       "  leaves out: bit-level attacks, probabilities, timing\n"
                       "Computational (CryptoVerif, EasyCrypt):\n"
                       "  'Adv(A) ≤ q · Adv_IND-CCA(B) + q² / 2^128 for any A making q sessions'\n"
                       "  leaves out: code below the model, side channels\n"
                       "Verified implementation (HACL*):\n"
                       "  'this C code equals the specification on all inputs, is memory safe\n"
                       "   and its timing does not depend on secret data'\n"
                       "  leaves out: protocol logic, compiler and hardware behaviour",
            "pitfall": "Reading 'formally verified' as 'secure'. A proof holds only in its model: check which "
                       "attacker, which primitives, how many sessions and which parts of the system it covers.",
            "question": _q(FV + "-1-q", FV + "-1",
                           "A team proves its key-exchange protocol secure in ProVerif. Which attack can this "
                           "proof not rule out?",
                           ["An attacker replaying an old protocol message",
                            "A timing side channel in the implementation that leaks the private key",
                            "A man in the middle who substitutes key shares",
                            "A reflection attack that sends A's own message back to A"],
                           "b",
                           "Replays, substitutions and reflections are message manipulations that the "
                           "symbolic attacker performs. Timing is outside the symbolic model, so the proof "
                           "says nothing about it."),
        },
        {
            "id": FV + "-2",
            "title": "Security properties of protocols",
            "paragraphs": [
                "A verification is only as good as its stated goals. Secrecy says that the attacker never "
                "learns a value, such as a session key, in any run. Authentication is subtler, and Lowe's "
                "hierarchy separates its levels. Aliveness: if B completes a run apparently with A, then A "
                "has run the protocol at some point. Weak agreement: A was running the protocol with B. "
                "Non-injective agreement: A was running with B and both agree on the data, such as the "
                "nonces and the key. Injective agreement adds that every completed run of B matches a "
                "different run of A, which rules out replays. Most protocols need injective agreement on the "
                "key and both identities.",
                "Tools express these goals with events. The model emits running(A, B, t) when A is about to "
                "send its last message with data t, and commit(B, A, t) when B accepts. Agreement then "
                "reads: whenever commit(B, A, t) happens and A and B are honest, a matching running(A, B, t) "
                "happened earlier. In ProVerif this is a correspondence query between events, in Tamarin a "
                "lemma over the trace with time points; the injective versions match each commit to its own "
                "running event. Secrecy is a reachability question: can the attacker know k? Privacy goals "
                "such as unlinkability need another kind of property, observational equivalence of two "
                "systems.",
                "Security also depends on what the attacker may compromise. Forward secrecy requires that "
                "session keys stay secret even if long-term keys leak after the session ends; a model checks "
                "it by letting the attacker reveal long-term keys at a later time point. Key-compromise "
                "impersonation asks whether an attacker who stole A's key can impersonate others to A. Every "
                "model also states which agents are honest: a property that holds only when both parties are "
                "honest says nothing about a session with a compromised peer. The threat model is part of "
                "the claim and must be written next to the result.",
            ],
            "example": "Events in a model of a key exchange between A (initiator) and B (responder)\n"
                       "  running(A, B, k)  A is about to send its final message, session key k\n"
                       "  commit(B, A, k)   B accepts a session with A and key k\n"
                       "Secrecy:          commit(B, A, k), A and B honest ⇒ the attacker never knows k\n"
                       "Agreement:        commit(B, A, k) at time i ⇒ running(A, B, k) at some time j < i\n"
                       "Injective:        … and no second commit is matched to the same running event\n"
                       "Forward secrecy:  secrecy of k still holds if ltk(A) and ltk(B) are revealed\n"
                       "                  after time i",
            "pitfall": "Checking only secrecy. A protocol can keep the key secret yet let B accept a session "
                       "with A that A never started; agreement must be stated and verified separately.",
            "question": _q(FV + "-2-q", FV + "-2",
                           "A protocol satisfies non-injective agreement but not injective agreement. Which "
                           "attack does that allow?",
                           ["The attacker learns the session key",
                            "B accepts a session with an agent that never ran the protocol",
                            "A and B disagree on the nonces",
                            "B accepts twice although A ran the protocol only once, for example through a "
                            "replay"],
                           "d",
                           "Non-injective agreement already guarantees a matching run with the same data; "
                           "injectivity adds a one-to-one match, which is exactly what a replay breaks."),
        },
        {
            "id": FV + "-3",
            "title": "Symbolic verification and the Dolev–Yao attacker",
            "paragraphs": [
                "The Dolev–Yao attacker (1983) is the network. It reads, blocks, reorders and replays every "
                "message, starts sessions with anyone, and may itself be a registered user with its own keys. "
                "It cannot break cryptography: it decrypts only with keys it knows and cannot guess fresh "
                "nonces. Its knowledge grows by deduction rules. Analysis splits pairs and decrypts "
                "ciphertexts whose keys it can derive; synthesis builds pairs and encryptions from known "
                "terms. Deciding whether one term is derivable from a finite set is fast. Deciding whether "
                "any interleaving of sessions leads to an attack is undecidable in general, so tools either "
                "bound the search or use abstractions that may not terminate.",
                "Needham and Schroeder's public-key protocol (1978) is the classic example. A sends "
                "{Na, A}pk(B); B replies {Na, Nb}pk(A); A confirms with {Nb}pk(B). Both nonces should be "
                "known only to A and B. In 1995 Gavin Lowe found an attack with a model checker, seventeen "
                "years after publication. A starts an honest session with a dishonest participant I. I "
                "decrypts A's first message and re-encrypts it for B, posing as A. B answers A; A decrypts "
                "the reply and returns Nb to I, encrypted for I; I re-encrypts it for B. B now believes it "
                "shares Na and Nb with A, while I knows both.",
                "The flaw is that message 2 does not name its sender, so A cannot tell that B's reply "
                "belongs to a different session. Lowe's fix, the Needham–Schroeder–Lowe protocol (NSL), adds "
                "B's identity: {Na, Nb, B}pk(A). In the attack A expects a reply from I, reads B and aborts. "
                "ProVerif and Tamarin prove NSL secure in the symbolic model for unbounded sessions, under "
                "the model's assumptions, such as non-malleable encryption and no confusion between nonces "
                "and names. The lab searches a bounded space instead: finding no attack within depth 8 is "
                "evidence, not a proof.",
            ],
            "example": "Lowe's attack on Needham–Schroeder public key (I is a dishonest participant)\n"
                       "1.   A → I      {Na, A}pk(I)      A starts a session with I\n"
                       "1′.  I(A) → B   {Na, A}pk(B)      I opens it with sk(I), re-encrypts for B\n"
                       "2′.  B → I(A)   {Na, Nb}pk(A)     B answers 'A'\n"
                       "2.   I → A      {Na, Nb}pk(A)     forwarded unchanged\n"
                       "3.   A → I      {Nb}pk(I)         A believes Nb comes from I\n"
                       "3′.  I(A) → B   {Nb}pk(B)         B accepts: commit(B, A, Na, Nb)\n"
                       "Result: no running(A, B, …) exists, and I knows Nb.\n"
                       "NSL message 2 is {Na, Nb, B}pk(A): A expects I, reads B and aborts.",
            "pitfall": "Modelling only outside attackers. Lowe's attack needs a legitimate but dishonest "
                       "participant I with its own key pair; a model without compromised or malicious agents "
                       "misses it.",
            "question": _q(FV + "-3-q", FV + "-3",
                           "Which change turns Needham–Schroeder public key into Needham–Schroeder–Lowe?",
                           ["B's identity is added inside message 2: {Na, Nb, B}pk(A)",
                            "A's identity is removed from message 1",
                            "Message 3 is signed instead of encrypted",
                            "The nonces are replaced by timestamps"],
                           "a",
                           "With B's name inside message 2, A can see that the reply comes from B and not "
                           "from I, its intended peer, so the forwarded message is rejected."),
        },
        {
            "id": FV + "-4",
            "title": "Reading and reproducing research results",
            "paragraphs": [
                "Reading a cryptography or verification paper starts with its claims, not its proofs. Find "
                "the theorems or verified lemmas and restate them in your own words: which protocol or "
                "construction, which security notion, which adversary, which assumptions, which bound. Then "
                "read the model section to see what was abstracted away: are all message fields modelled, "
                "can keys be compromised, is the number of sessions bounded? Check whether the authors "
                "published model files or proof scripts and which tool versions they used, and whether a "
                "later version or an erratum changed the result. Preprints on the IACR ePrint archive are "
                "not refereed, so look for a published version as well.",
                "Reproducing a result means running the authors' artifact and getting the same outcome, then "
                "making small changes to check that the result is not fragile. Record everything another "
                "person needs: the exact model file with its SHA-256 digest, the tool name and version, the "
                "command line with every option, the hardware, the run time and memory, and the raw output. "
                "Symbolic tools have three outcomes, not two: a proof, an attack trace, or no answer because "
                "the tool did not terminate or could not decide. A timeout is not evidence of security, and "
                "a bounded search must be reported as 'no attack up to depth 8', exactly like that.",
                "Then test the model itself. Remove a message field that you believe is essential, such as B "
                "in NSL message 2, and confirm that the tool now finds the attack; a model that still "
                "verifies is probably not checking what you think. Add an executability check showing that "
                "an honest run can complete, because a model in which no run ever finishes satisfies every "
                "security property trivially. Finally write the report so that a reader can rerun it: each "
                "claim with its scope, the evidence for it and its limits. A result that only exists on the "
                "author's computer is an anecdote.",
            ],
            "example": "Reproduction record for this course's Python companion (a trace replay, not a proof)\n"
                       "artifact   crypto-formal-verification.py; record its SHA-256 with the result\n"
                       "command    python3 crypto-formal-verification.py\n"
                       "runtime    Python 3.14.4, standard library only, about 0.02 s\n"
                       "claims     NSPK: every attacker message of Lowe's 6-step trace is derivable,\n"
                       "           B commits to A without a matching run, I learns Nb\n"
                       "           NSL: the attacker cannot build {Na, Nb, I}pk(A); an honest run completes\n"
                       "mutation   NSPK is NSL without B in message 2, and the attack returns\n"
                       "scope      symbolic model, one fixed trace over two sessions; no unbounded proof",
            "pitfall": "Reporting a timeout or a bounded search as a proof. Write the exact outcome: proved, "
                       "attack found, or no result within the stated bound or time limit.",
            "question": _q(FV + "-4-q", FV + "-4",
                           "A protocol model proves every security lemma, but its executability lemma (an "
                           "honest run can complete) fails. What should you conclude?",
                           ["The protocol is secure, because no attack was found",
                            "The tool has a bug, because secure protocols always execute",
                            "The model is probably broken, so the security lemmas may hold only because no "
                            "run ever completes",
                            "The protocol is insecure, because honest runs fail"],
                           "c",
                           "If no honest run can finish, no commit event ever happens and every agreement or "
                           "secrecy property holds vacuously. Fix the model before trusting any result."),
        },
    ],
    "formulas": [
        {
            "title": "Injective agreement",
            "equation": "∀ i: commit(B, A, t)@i ⇒ ∃ j < i: running(A, B, t)@j, and no i′ ≠ i has "
                        "commit(B′, A′, t)@i′ matched to the same j",
            "symbols": "commit, running: protocol events; t: agreed data (nonces, key); i, j: time points in "
                       "the trace",
            "assumptions": "A and B are honest (their long-term keys are not revealed before time i); the "
                           "events are placed as in lesson 2",
            "example": "Lowe's attack: commit(B, A, ⟨Na, Nb⟩) happens at step 3′, but A's only run is "
                       "running(A, I, …), so no j exists and the property is false",
        },
    ],
    "lab": {
        "tool": "protocol-analysis",
        "preset": {"protocol": "nspk", "maxDepth": 8},
        "title": "Bounded Dolev–Yao search: Needham–Schroeder and replay",
        "brief": "Run a bounded Dolev–Yao attacker search over two sessions of Needham–Schroeder, its Lowe fix "
                 "and two challenge-response protocols, read the attack traces, and download Tamarin and "
                 "ProVerif models to run on your own machine for unbounded proofs.",
    },
    "steps": [
        "With **Protocol** nspk and **Search depth** 8, press **Find an attack**. Match each line of the trace "
        "with lesson 3's six messages and mark where I uses its own private key.",
        "Write down which properties fail in the trace: B commits to a session with A that A never ran, and "
        "I learns Nb, which B treats as shared only with A.",
        "Set **Protocol** to nsl and press **Find an attack**. The search ends without an attack within the "
        "bound; note that the tool reports this as 'not a proof' and explain why.",
        "Set **Protocol** to challenge-response and press **Find an attack** to see a replay, then switch to "
        "challenge-response-nonce and run it again. Name the field that stops the replay.",
        "Return to nspk, lower **Search depth** to 4 and press **Find an attack**. Note whether the attack is "
        "still within reach and what this says about choosing a bound.",
        "Download the Tamarin and ProVerif model files the tool offers. VoltQuest does not run them; if you "
        "have the tools installed, run them locally and record versions, commands and outputs.",
    ],
    "expected": "With Protocol nspk and Search depth 8, Find an attack reports Lowe's man-in-the-middle attack "
                "on Needham–Schroeder: A runs a session with the intruder I, I re-encrypts A's first message "
                "for B, B completes a run it believes is with A, and I learns Nb. The result comes from a "
                "bounded symbolic search over two sessions, a model, not a proof.",
    "challenge": {
        "task": "Analyze the badge protocol of the fictional Wrenmoor Access door system. Version 1: the badge B "
                "sends B, {B, open}k_B to the reader R, where k_B is a key shared by B and R. Version 2: R first "
                "sends a fresh nonce N_R, and B answers B, {N_R, R}k_B. Formulate the security properties, "
                "find the attack on version 1 and produce a reproducible verification report for both versions.",
        "acceptance": [
            "A message sequence chart for both versions with the trust assumptions: who shares k_B, which "
            "agents are honest and what the Dolev–Yao attacker controls.",
            "Each goal written with events, at least injective agreement commit(R, B, N_R) ⇒ running(B, R, N_R) "
            "and the secrecy of k_B.",
            "The replay attack on version 1 shown as a trace, and version 2 checked with the bounded lab search "
            "and, where available, a Tamarin or ProVerif run on your own machine.",
            "A mutation test: removing N_R or R from the reply of version 2 makes the analysis find an attack "
            "again, and an executability check shows that an honest run completes.",
            "A reproducible report: model files with SHA-256 digests, tool names and versions, commands, raw "
            "outputs, run times and the exact scope (bounded or unbounded, symbolic model).",
        ],
    },
    "practice": [
        _q(FV + "-p1", FV + "-3",
           "Which action is outside the Dolev–Yao attacker's power?",
           ["Replaying an old message to a new session",
            "Starting a session with an honest agent under its own identity",
            "Decrypting a ciphertext without knowing or deriving its key",
            "Pairing two terms it knows into a new message"],
           "c",
           "The symbolic model treats cryptography as perfect: without the key a ciphertext stays closed. "
           "Everything about delivering, replaying and composing messages is allowed."),
        _q(FV + "-p2", FV + "-1",
           "Which tools prove security in the computational model, with probabilistic polynomial-time "
           "adversaries and game-based arguments?",
           ["CryptoVerif and EasyCrypt",
            "Tamarin and ProVerif",
            "HACL* and F*",
            "A bounded Dolev–Yao search"],
           "a",
           "CryptoVerif and EasyCrypt reason about bit strings and probabilities. Tamarin and ProVerif are "
           "symbolic; HACL* is verified code written in F*."),
        _q(FV + "-p3", FV + "-2",
           "How does a protocol model check forward secrecy?",
           ["It removes all long-term keys from the model",
            "It lets the attacker reveal the long-term keys after the session has ended and checks that the "
            "session key stays secret",
            "It runs the protocol twice with the same key",
            "It checks that both parties agree on the nonces"],
           "b",
           "Forward secrecy is secrecy under later compromise, so the model gives the attacker the long-term "
           "keys at a time point after the session and asks whether the old session key is still secret."),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            _q(FV + "-e1", FV + "-3",
               "At the end of Lowe's attack on Needham–Schroeder, what does B believe?",
               ["That it talked to the intruder I",
                "That the protocol run failed",
                "That A started two sessions",
                "That it shares Na and Nb with A, although A never ran a session with B"],
               "d",
               "B completes the protocol with messages that the intruder re-encrypted, so it commits to A "
               "while A's only session was with I, and I knows Nb."),
            _q(FV + "-e2", FV + "-4",
               "A bounded search finds no attack on a protocol up to depth 8. How should the result be "
               "reported?",
               ["'The protocol is secure.'",
                "'No attack found up to depth 8 in this model; not a proof for unbounded sessions.'",
                "'The protocol is secure against quantum attackers.'",
                "'The tool timed out, so the protocol is secure.'"],
               "b",
               "A bounded search covers only the explored interleavings. The report must state the bound and "
               "the model; an unbounded tool such as ProVerif or Tamarin is needed for a proof."),
            _q(FV + "-e3", FV + "-2",
               "In ProVerif or Tamarin, what kind of property is the secrecy of a session key?",
               ["A reachability property: can the attacker ever know the key?",
                "An observational-equivalence property between two systems",
                "A timing property of the implementation",
                "A correspondence between running and commit events"],
               "a",
               "Secrecy asks whether a state where the attacker knows k is reachable. Correspondence "
               "properties express agreement; equivalence expresses privacy goals such as unlinkability."),
            _q(FV + "-e4", FV + "-1",
               "What does HACL* prove about its verified code?",
               ["That every protocol using it is secure",
                "That the hardware executes it in constant time on every processor",
                "That its algorithms cannot be broken by quantum computers",
                "Memory safety, functional correctness against a specification and secret-independent timing "
                "for the code it covers"],
               "d",
               "HACL* proofs cover the implementation against its specification. Protocol logic, compilers, "
               "hardware and the hardness of the algorithms are outside them."),
            _q(FV + "-e5", FV + "-4",
               "Why remove a field you believe is essential, such as B in NSL message 2, and run the tool "
               "again?",
               ["To make the tool run faster",
                "To publish a second protocol",
                "To test the model: if the attack does not appear, the model probably does not check what you "
                "think",
                "To prove the original protocol for unbounded sessions"],
               "c",
               "Mutation testing checks that the model and the property can detect a known flaw. A model that "
               "verifies the broken variant is not evidence for the real one."),
        ],
    },
    "sources": [
        {"title": "Tamarin Prover", "url": "https://tamarin-prover.com/"},
        {"title": "ProVerif: Cryptographic protocol verifier in the formal model",
         "url": "https://bblanche.gitlabpages.inria.fr/proverif/"},
        {"title": "EasyCrypt", "url": "https://www.easycrypt.info/"},
        {"title": "HACL* and EverCrypt manual", "url": "https://hacl-star.github.io/"},
        {"title": "Lowe: Breaking and fixing the Needham-Schroeder public-key protocol using FDR (TACAS 1996)",
         "url": "https://doi.org/10.1007/3-540-61042-1_43"},
    ],
}


# ---------------------------------------------------------------------------------------------------
# Course 32 — Expert Cryptography Research Capstone
# ---------------------------------------------------------------------------------------------------
CAP = "crypto-expert-capstone"

CAPSTONE = {
    "id": CAP,
    "version": 1,
    "order": 32,
    "level": "expert",
    "category": "research",
    "title": "Expert Cryptography Research Capstone",
    "summary": "Plan, build and report a self-assessed research project: choose one of five projects, justify "
               "the construction and its assumptions, implement and test it reproducibly, measure its cost "
               "and state its limits honestly.",
    "difficulty": "Advanced",
    "minutes": 120,
    "prerequisites": ["crypto-pqc-algorithms", "crypto-multiparty-computation", "crypto-homomorphic",
                      "crypto-advanced-constructions", "crypto-formal-verification"],
    "objectives": [
        "Formulate a research question with a threat model, falsifiable hypotheses and an evaluation plan",
        "Select a construction by requirements, standardization status and implementation maturity",
        "Evaluate the hardness, model and trust assumptions behind a design and quantify its bounds",
        "Produce a reproducible artifact with known-answer tests, pinned versions and stated limitations",
    ],
    "lessons": [
        {
            "id": CAP + "-1",
            "title": "Cryptographic research methodology",
            "paragraphs": [
                "Cryptographic research begins with a precise question, not a technology. 'Use post-quantum "
                "cryptography' is a topic; 'Does a hybrid X25519 + ML-KEM-768 exchange keep a messaging "
                "handshake under 2 ms on a laptop while staying secure if either component is broken?' is a "
                "question with a claim to test. Write the threat model first: the assets, the adversary's "
                "capabilities (network control, stolen keys, a future quantum computer) and what is out of "
                "scope. Then write hypotheses that the work can confirm or refute, and an evaluation plan "
                "that says in advance which measurements or proofs will decide them.",
                "Survey the literature before designing anything. Standards such as NIST FIPS and SP "
                "documents and IETF RFCs say what is already specified and analysed; peer-reviewed papers "
                "and the IACR ePrint archive say what is known and what is open. Preprints on ePrint are not "
                "refereed, so check whether a later version or a published paper changed the result. For "
                "each related work record its claim, model and limitation in one line; that table becomes "
                "the literature review and shows where your project adds something. Reimplementing a known "
                "construction is a valid capstone if you say so; claiming novelty for it is not.",
                "Good methodology also covers failure and ethics. Decide in advance which result would "
                "falsify your hypothesis and report it if it happens: negative results, such as an overhead "
                "too large for the target device, are findings. Compare against a baseline, for example the "
                "classical-only protocol, instead of reporting absolute numbers alone. If the work touches "
                "real systems, test only systems you own or are authorized to test, and follow coordinated "
                "disclosure for any vulnerability you find. The capstone projects use fictional "
                "organizations and local test data only.",
            ],
            "example": "Project A research plan (fictional messaging app Larkspur Chat)\n"
                       "Question   Does hybrid X25519 + ML-KEM-768 key agreement keep the handshake\n"
                       "           under 2 ms per exchange on a laptop?\n"
                       "Threat     network attacker now; recorded traffic + quantum computer later;\n"
                       "           out of scope: endpoint compromise, traffic analysis\n"
                       "H1         the session key stays secret while X25519 or ML-KEM-768 is unbroken\n"
                       "H2         median exchange time below 2 ms over 200 runs (median and IQR)\n"
                       "Baseline   X25519 alone: 32 + 32 = 64 bytes of key shares; hybrid: 1216 + 1120 = 2336\n"
                       "Falsified  if H2 fails on the target device or the combiner is shown unsound\n"
                       "Evidence   standards analysis (RFC 10024, SP 800-227), KATs, measured timings",
            "pitfall": "Starting with a tool and looking for a question. Without a stated threat model and a "
                       "falsifiable hypothesis, measurements cannot support any claim.",
            "question": _q(CAP + "-1-q", CAP + "-1",
                           "Which is a researchable question for the capstone?",
                           ["'Make messaging quantum-safe.'",
                            "'Study homomorphic encryption.'",
                            "'Can an evaluator holding only a Paillier public key compute three clinics' "
                            "average reading within 1 s at a 3072-bit modulus, revealing nothing but the "
                            "average to the key holder?'",
                            "'Use the newest algorithm available.'"],
                           "c",
                           "It names the construction, the adversary's view, a measurable target and a "
                           "condition that can fail. The other options are topics or slogans that no "
                           "experiment can confirm or refute."),
        },
        {
            "id": CAP + "-2",
            "title": "Selecting a cryptographic construction",
            "paragraphs": [
                "Selecting a construction is an engineering decision with a paper trail. Start from the "
                "functional requirement (key agreement, signatures, encrypted sums, proofs of correct "
                "computation), then the security requirement (confidentiality only or also authentication, "
                "classical or post-quantum, one server or several non-colluding servers), then the "
                "constraints (message sizes, latency, device, licensing). Prefer standardized constructions "
                "with public analysis: FIPS 203, 204 and 205 for post-quantum KEMs and signatures, RFCs for "
                "protocols, ISO/IEC 18033-6 for partially homomorphic encryption. Each choice should cite the "
                "document that specifies it and the analysis that supports it.",
                "For the five projects the natural starting points are these. A: hybrid key agreement as in "
                "RFC 10024 (X25519MLKEM768 for TLS 1.3), with ML-DSA or a classical signature for "
                "authentication. B: Paillier or additive secret sharing for encrypted sums, with a decision "
                "about who holds keys and who may collude. C: a Schnorr proof of knowledge, made "
                "non-interactive with the Fiat–Shamir transform, or a SNARK only if succinctness is required. "
                "D: a symbolic model in Tamarin or ProVerif plus the bounded lab search. E: a homomorphic "
                "computation sized to the multiplicative depth of the function, prototyped with Paillier and "
                "moved to an FHE library when products of encrypted values are needed.",
                "Then check implementation maturity, which often decides more than the mathematics. Is there "
                "a maintained, reviewed library with constant-time code for your platform? Does it pass the "
                "standard's known-answer tests? How are keys generated, stored and rotated? A construction "
                "with an excellent proof and no usable implementation is a research result; a deployable "
                "system needs both. Record rejected alternatives with the reason for each, for example "
                "'SLH-DSA-SHA2-128s rejected for handshake signatures: 7856-byte signatures exceed the "
                "packet budget'. That list is part of the evidence.",
            ],
            "example": "Project A: key-share sizes for one handshake (bytes)\n"
                       "ML-KEM-768 encapsulation key 1184    ML-KEM-768 ciphertext 1088\n"
                       "X25519 public key 32                ML-KEM-768 shared secret 32\n"
                       "Client share (RFC 10024 order: ML-KEM key ‖ X25519) = 1184 + 32 = 1216\n"
                       "Server share (ML-KEM ciphertext ‖ X25519)         = 1088 + 32 = 1120\n"
                       "Combined secret (ML-KEM secret ‖ X25519 secret)     = 32 + 32 = 64\n"
                       "X25519 alone: 64 bytes on the wire; hybrid: 2336 bytes\n"
                       "Rejected: SLH-DSA-SHA2-128s for handshake signatures (7856-byte signature)",
            "pitfall": "Choosing a construction because it is new or fashionable. Prefer the standardized "
                       "option with public analysis and a maintained implementation, and record why each "
                       "alternative was rejected.",
            "question": _q(CAP + "-2-q", CAP + "-2",
                           "In RFC 10024's X25519MLKEM768 group, what does the client's 1216-byte key share "
                           "contain, in order?",
                           ["The ML-KEM-768 encapsulation key (1184 bytes), then the X25519 share (32 bytes)",
                            "The X25519 share (32 bytes), then the ML-KEM-768 ciphertext (1184 bytes)",
                            "Two X25519 shares and an ML-DSA signature",
                            "The ML-KEM-768 ciphertext (1088 bytes) and a 128-byte padding block"],
                           "a",
                           "RFC 10024 places the ML-KEM encapsulation key first for historical reasons, "
                           "followed by the 32-byte X25519 share; the server answers with the 1088-byte "
                           "ciphertext and its own X25519 share."),
            "checks": [
                {"fn": "pqc.size", "args": ["ML-KEM-768", "publicKey"], "expect": "1184"},
                {"fn": "pqc.size", "args": ["ML-KEM-768", "ciphertext"], "expect": "1088"},
                {"fn": "pqc.size", "args": ["X25519", "publicKey"], "expect": "32"},
                {"fn": "pqc.size", "args": ["ML-KEM-768", "sharedSecret"], "expect": "32"},
                {"fn": "pqc.size", "args": ["SLH-DSA-SHA2-128s", "signature"], "expect": "7856"},
            ],
        },
        {
            "id": CAP + "-3",
            "title": "Evaluating security assumptions",
            "paragraphs": [
                "Every construction rests on assumptions, and a research report must list them. Hardness "
                "assumptions say that a problem is hard: factoring for RSA and Paillier (and the stronger "
                "decisional composite residuosity for Paillier's semantic security), discrete logarithms and "
                "Diffie–Hellman problems for X25519 and Schnorr, Module-LWE and Module-SIS for ML-KEM and "
                "ML-DSA. Model assumptions idealize parts of the system: the random-oracle model treats a "
                "hash as a random function, the generic group model treats a group as a black box. Trust "
                "assumptions say who behaves honestly: a trusted setup, non-colluding servers, an honest "
                "majority, a key holder who decrypts only aggregates.",
                "Weigh each assumption by its age, the effort spent on breaking it and how it fails. "
                "Factoring and discrete logarithms have decades of classical analysis but fall to Shor's "
                "algorithm on a large quantum computer, which is why NIST IR 8547 deprecates "
                "quantum-vulnerable public-key algorithms after 2030 and disallows them after 2035. Newer "
                "assumptions can fail suddenly: in 2022 the isogeny-based SIKE and the multivariate "
                "signature scheme Rainbow, both advanced candidates in NIST's process, were broken by "
                "classical attacks. Hybrids hedge against such surprises: a sound combiner keeps the key "
                "secret while either component holds, at the cost of size and time.",
                "Turn assumptions into numbers where you can. A security reduction turns an attacker with "
                "advantage ε against the scheme into an algorithm against the assumption; a loose reduction "
                "may require larger parameters. Probabilistic parts need explicit bounds: one-bit challenges "
                "repeated 40 times let a cheater win with probability 2⁻⁴⁰, 2³² random 96-bit nonces under "
                "one key collide with probability about 2⁻³³, and an unsalted commitment to one of four "
                "candidates hides only 2 bits. Write each bound next to the assumption it depends on. The "
                "system is only as strong as the weakest part it relies on; in a hybrid that means the "
                "stronger of the two components.",
            ],
            "example": "Assumptions and bounds for Project C (Schnorr proof, toy group p = 2039, q = 1019, g = 4)\n"
                       "public key  y = g^x mod p, x = 567:  4^567 mod 2039 = 1073\n"
                       "hardness    discrete log in the order-1019 subgroup: about √1019 ≈ 32 steps (toy)\n"
                       "soundness   1-bit challenges, 40 rounds: cheater wins with 2^-40 ≈ 9.1 × 10^-13\n"
                       "model       the Fiat–Shamir version assumes a random oracle\n"
                       "nonces      2^32 random 96-bit nonces: collision ≈ (2^32)² / 2^97 = 2^-33\n"
                       "salting     unsalted vote among 4 candidates: 2.00 bits to guess\n"
                       "            with a 128-bit random salt: 128.00 bits",
            "pitfall": "Listing only hardness assumptions. Trust assumptions (non-colluding servers, a "
                       "trusted setup, an honest key holder) and model assumptions (random oracle) fail just "
                       "as often and must be stated.",
            "question": _q(CAP + "-3-q", CAP + "-3",
                           "A session key comes from X25519 and ML-KEM-768 through a sound combiner. When "
                           "does it stay secret?",
                           ["Only while both components are unbroken",
                            "Only while X25519 is unbroken, because ML-KEM is new",
                            "Never against a quantum computer, because X25519 falls to Shor's algorithm",
                            "While at least one component is unbroken, for example ML-KEM after a quantum "
                            "computer breaks X25519"],
                           "d",
                           "A sound hybrid combiner needs only one secure input. That hedges both against a "
                           "quantum computer (X25519 falls) and against a classical surprise in a newer "
                           "assumption (ML-KEM falls)."),
            "checks": [
                {"fn": "math.modPow", "args": ["4", "567", "2039"], "expect": "1073"},
                {"fn": "entropy.uniform", "args": [4, 1], "expect": "2.00"},
                {"fn": "entropy.uniform", "args": [2, 128], "expect": "128.00"},
            ],
        },
        {
            "id": CAP + "-4",
            "title": "Reproducibility and technical communication",
            "paragraphs": [
                "A result is reproducible when another person can run your artifact and obtain the same "
                "outputs, and replicable when they reach the same conclusion with their own implementation. "
                "Both need a record. Pin every version (language, library, provider such as the OpenSSL "
                "build), record the exact command, the parameters, the hardware and the seed of any "
                "generator that produces test data, and keep the raw measurements, not only averages. Real "
                "keys must still come from the operating system's CSPRNG on every run; a seed only makes the "
                "test inputs repeatable. Publish digests of the artifact files so that readers can confirm "
                "they run the same code.",
                "Before measuring anything, show that the implementation computes the right values. Run the "
                "published known-answer tests for each primitive, such as RFC 7748 for X25519 and RFC 5869 "
                "for HKDF, and negative tests such as a tampered ciphertext. Then measure carefully: warm up, "
                "repeat many times, report the median and the interquartile range instead of a single run or "
                "a mean distorted by outliers, and name the unit. State what each timing includes, for "
                "example key generation or only encapsulation, and measure the baseline under the same "
                "conditions on the same machine.",
                "Technical communication links every claim to its evidence. Structure the report as "
                "question, background, construction and its mathematics, architecture and threat model, "
                "implementation, tests, performance, limitations and future work. Use precise wording: "
                "'proved in the symbolic model for unbounded sessions', 'no attack found up to depth 8', "
                "'measured on one laptop'. Put each limitation next to the result it limits, not only at the "
                "end. In this course the projects are self-assessed against a rubric: be your own strict "
                "reviewer, because nobody else grades the work.",
            ],
            "example": "Run record of this course's companion (crypto-expert-capstone.py)\n"
                       "command     python3 crypto-expert-capstone.py\n"
                       "seed        20261220 (test data only; keys come from the OS CSPRNG)\n"
                       "versions    python 3.14.4, cryptography 50.0.1, OpenSSL 4.0.2\n"
                       "parameters  {\"ecdh\":\"X25519\",\"kdf\":\"HKDF-SHA256\",\"kem\":\"ML-KEM-768\"}\n"
                       "            SHA-256 = aaac242c6ca9d874d6520d8ff3b92f0a43eb8403f3a5948284fc199d18ec7725\n"
                       "KATs        RFC 7748 X25519 and RFC 5869 test case 1 pass before any timing\n"
                       "result      200 exchanges: median 1.210 ms, IQR 1.195–1.250 ms (one arm64 laptop,\n"
                       "            key generation included)\n"
                       "check       reproducibilityReport(record) → []",
            "pitfall": "Publishing a single timing, or a mean without spread, versions and the command. Such "
                       "numbers cannot be checked or compared and are not evidence.",
            "question": _q(CAP + "-4-q", CAP + "-4",
                           "Which practice makes a benchmark of a randomized cryptographic operation "
                           "reproducible without weakening it?",
                           ["Seeding the key generator with a fixed value so that keys repeat",
                            "Seeding only the generator of test data, taking keys from the OS CSPRNG, pinning "
                            "versions and reporting median and IQR",
                            "Reporting the fastest of all runs",
                            "Disabling the randomization of the encryption during the benchmark"],
                           "b",
                           "Fixed keys or disabled randomization measure a different, weaker system. A test "
                           "data seed, pinned versions and robust statistics make the run repeatable while "
                           "keeping real key generation."),
            "checks": [
                {"fn": "hash.sha256", "args": ["{\"ecdh\":\"X25519\",\"kdf\":\"HKDF-SHA256\",\"kem\":\"ML-KEM-768\"}"],
                 "expect": "aaac242c6ca9d874d6520d8ff3b92f0a43eb8403f3a5948284fc199d18ec7725"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Birthday bound for random nonces",
            "equation": "Pr[collision] ≈ q² / 2^(b+1) for q random b-bit values",
            "symbols": "q: number of values drawn; b: bit length of each value",
            "assumptions": "Values are uniform and independent (random nonces from a CSPRNG); the "
                           "approximation holds while q² is much smaller than 2^b",
            "example": "q = 2³², b = 96: 2⁶⁴ / 2⁹⁷ = 2⁻³³ ≈ 1.2 × 10⁻¹⁰",
        },
        {
            "title": "Soundness amplification",
            "equation": "Pr[a cheating prover passes k independent rounds] ≤ εᵏ",
            "symbols": "ε: probability of cheating one round; k: number of rounds",
            "assumptions": "Rounds use fresh, independent verifier challenges",
            "example": "ε = 1/2 (one-bit challenge), k = 40: 2⁻⁴⁰ ≈ 9.1 × 10⁻¹³",
        },
    ],
    "lab": {
        "tool": "research",
        "preset": {"project": "A"},
        "title": "Research capstone planner",
        "brief": "Choose one of five capstone projects, read its deliverables and self-assessment rubric, follow "
                 "the links to the studio tools it uses, track your evidence with checkboxes and notes, and "
                 "export the plan to your own machine.",
    },
    "steps": [
        "With **Project** A (Post-Quantum Secure Communication) selected, read the eight deliverables and the "
        "rubric, and write your research question and threat model into **Notes**.",
        "Follow the links to the studio tools project A uses and record the values you will cite, such as "
        "key-share sizes, with the tool and settings that produced them.",
        "Tick a deliverable checkbox only when its evidence exists, and write where the evidence lives (file, "
        "commit, run record) in **Notes**.",
        "Switch **Project** to B, C, D and E in turn and compare the tools and deliverables; choose the "
        "project that best fits your question.",
        "Press **Export plan** to save the plan and notes as a file on your machine. Nothing is uploaded or "
        "graded: the checkboxes record your own assessment.",
    ],
    "expected": "With Project A selected the planner shows Post-Quantum Secure Communication with the eight "
                "required deliverables as checkboxes (research proposal, literature review, mathematical "
                "explanation, architecture and threat model, reproducible implementation, test results, "
                "performance analysis, limitations and future research), the self-assessment rubric and links "
                "to the studio tools the project uses.",
    "challenge": {
        "task": "Complete one capstone project for a fictional organization: A Post-Quantum Secure "
                "Communication (hybrid architecture), B Privacy-Preserving Analytics, C Zero-Knowledge "
                "Verification, D Cryptographic Protocol Analysis or E Homomorphic Computation. Deliver all "
                "eight required deliverables. The project is self-assessed against the planner's rubric: no "
                "one grades it, and it is evidence of practice, not a credential.",
        "acceptance": [
            "A research proposal with a falsifiable question, threat model and evaluation plan, and a "
            "literature review citing the governing standards (for example FIPS 203, RFC 10024 or ISO/IEC "
            "18033-6) and at least three related works with their limitations.",
            "A mathematical explanation of the construction with its hardness, model and trust assumptions "
            "and the concrete bounds that follow from them.",
            "An architecture and threat model that shows keys, trust boundaries, the attacker's capabilities "
            "and what is out of scope.",
            "A reproducible implementation on maintained libraries with known-answer tests, negative tests and "
            "a run record that passes the reproducibility check of the exercise.",
            "A performance analysis with medians and interquartile ranges against a baseline, stating "
            "hardware, versions and what each timing includes.",
            "Limitations and future research written next to the results they limit, and a self-assessment "
            "against every rubric line.",
        ],
    },
    "practice": [
        _q(CAP + "-p1", CAP + "-4",
           "Why run known-answer tests before measuring performance?",
           ["Known-answer tests make the code faster",
            "A fast implementation that computes wrong values measures nothing useful; the tests show the "
            "outputs match the standard first",
            "They replace the need for negative tests",
            "They prove the implementation is constant-time"],
           "b",
           "Timing an incorrect implementation gives meaningless numbers. Published vectors such as RFC 7748 "
           "and RFC 5869 confirm correctness; side-channel behaviour needs separate testing."),
        _q(CAP + "-p2", CAP + "-3",
           "What does the 2022 break of SIKE and Rainbow teach about assumptions?",
           ["That lattice assumptions are broken too",
            "That standards bodies never select broken schemes",
            "That classical attacks on factoring improved",
            "That young assumptions can fail suddenly, which is why hybrids and conservative choices hedge "
            "the risk"],
           "d",
           "Both were advanced candidates whose assumptions fell to classical attacks. A hybrid with a "
           "well-studied component keeps security if the newer one fails."),
        _q(CAP + "-p3", CAP + "-1",
           "Why compare a hybrid protocol's timings with a classical-only baseline?",
           ["Because absolute numbers on one machine say little; the difference under the same conditions "
            "is the cost of the change",
            "Because the baseline is always faster",
            "Because reviewers require exactly two measurements",
            "Because the baseline proves the hybrid is secure"],
           "a",
           "A baseline measured on the same hardware, versions and method isolates the overhead of the new "
           "design; absolute numbers depend on the machine."),
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            _q(CAP + "-e1", CAP + "-2",
               "Project B needs the total of readings from several clinics and nothing else. Which "
               "construction is the natural first choice?",
               ["Fully homomorphic encryption with bootstrapping",
                "A SNARK over the whole database",
                "Paillier encryption or additive secret sharing, which support sums directly",
                "ML-DSA signatures on each reading"],
               "c",
               "Sums need only an additive homomorphism. FHE costs far more and is needed only for products "
               "or non-linear functions; signatures give integrity, not confidentiality."),
            _q(CAP + "-e2", CAP + "-3",
               "About how likely is a collision among 2³² random 96-bit nonces?",
               ["2⁻⁹⁶",
                "About 2⁻³³, from the birthday bound q² / 2^(b+1)",
                "About 1/2, because 2³² is half of 2⁶⁴",
                "2⁻³²"],
               "b",
               "q² / 2^(b+1) = 2⁶⁴ / 2⁹⁷ = 2⁻³³. This is why AES-GCM limits the number of messages encrypted "
               "under one key with random nonces."),
            _q(CAP + "-e3", CAP + "-4",
               "What distinguishes a replicable result from a reproducible one?",
               ["A replicable result reaches the same conclusion with an independent implementation; a "
                "reproducible one gives the same outputs from the original artifact",
                "They mean the same thing",
                "A replicable result was peer reviewed",
                "A reproducible result needs no record of versions"],
               "a",
               "Reproduction reruns the authors' artifact; replication rebuilds the experiment independently. "
               "Both depend on a complete record of the original."),
            _q(CAP + "-e4", CAP + "-1",
               "A key result for your literature review exists only as an IACR ePrint preprint. What should "
               "you do?",
               ["Treat it as peer reviewed",
                "Ignore it, because preprints are never correct",
                "Cite only its abstract",
                "Cite it as a preprint, check for a later or published version and note that it is not "
                "refereed"],
               "d",
               "ePrint is not refereed; versions change. Cite accurately and look for the published paper or "
               "errata before building on the claim."),
            _q(CAP + "-e5", CAP + "-2",
               "Why record rejected alternatives in the design document?",
               ["To make the document longer",
                "Because standards require at least three alternatives",
                "Because the reasons, such as signature size or missing implementations, are evidence that "
                "the choice was justified",
                "To show the alternatives are insecure"],
               "c",
               "A selection is defensible when the requirements and the reasons for each rejection are "
               "written down; reviewers can then check them."),
        ],
    },
    "sources": [
        {"title": "NIST IR 8547: Transition to Post-Quantum Cryptography Standards",
         "url": "https://csrc.nist.gov/pubs/ir/8547/final"},
        {"title": "RFC 10024: Post-Quantum Traditional (PQ/T) Hybrid Key Agreement Mechanisms for TLS 1.3",
         "url": "https://www.rfc-editor.org/rfc/rfc10024"},
        {"title": "NIST FIPS 203: Module-Lattice-Based Key-Encapsulation Mechanism Standard",
         "url": "https://csrc.nist.gov/pubs/fips/203/final"},
        {"title": "NIST SP 800-227: Recommendations for Key-Encapsulation Mechanisms",
         "url": "https://csrc.nist.gov/pubs/sp/800/227/final"},
        {"title": "IACR Cryptology ePrint Archive", "url": "https://eprint.iacr.org/"},
    ],
}


COURSES = [HOMOMORPHIC, CONSTRUCTIONS, FORMAL, CAPSTONE]
