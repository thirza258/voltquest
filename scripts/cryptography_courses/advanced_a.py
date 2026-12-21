"""Cryptography Engineering Academy, advanced level, part A (courses 17-20).

Elliptic curves, formal security models, zero-knowledge proofs and secret sharing
(docs/CRYPTOGRAPHY.md section 5). Every number in an example was computed with Python or Node, and
each value derived with a section 7.2 function has a lesson check.
"""

# ----------------------------------------------------------------------------------------------
# Course 17: Elliptic Curve Cryptography
# ----------------------------------------------------------------------------------------------
ELLIPTIC_CURVES = {
    "id": "crypto-elliptic-curves",
    "version": 1,
    "order": 17,
    "level": "advanced",
    "category": "public-key",
    "title": "Elliptic Curve Cryptography",
    "summary": (
        "Elliptic curves from the Weierstrass equation to X25519 and Ed25519: the group law, arithmetic "
        "over prime fields, double-and-add, point orders and the Hasse bound, and how ECDH and modern "
        "signatures use them safely."
    ),
    "difficulty": "Advanced",
    "minutes": 110,
    "prerequisites": ["crypto-public-key"],
    "objectives": [
        "Explain the Weierstrass form, the discriminant condition and the chord-and-tangent group law",
        "Compute point addition, doubling and scalar multiplication on a toy curve over a prime field",
        "Determine point orders and group sizes and relate them to Lagrange's theorem, cofactors and the Hasse bound",
        "Describe how ECDH, ECDSA, X25519 and Ed25519 use curve groups and which standards define them",
        "Recognize common ECC failures: invalid points, small subgroups, leaky scalar multiplication and nonce reuse",
    ],
    "lessons": [
        {
            "id": "crypto-elliptic-curves-1",
            "title": "Curves, the discriminant and the group law",
            "paragraphs": [
                "An elliptic curve in short Weierstrass form is the set of points (x, y) that satisfy "
                "y² = x³ + ax + b, together with one extra point O, the point at infinity. The coefficients a "
                "and b come from a field in which 2 and 3 can be inverted; binary fields use a longer general "
                "equation. The curve must be non-singular: its discriminant Δ = −16(4a³ + 27b²) must not be "
                "zero. A singular cubic has a cusp or a node, a point where the tangent is not unique. Its "
                "smooth points still form a group, but that group is isomorphic to the additive group or to a "
                "multiplicative group of the field, where discrete logarithms are far easier than on a real "
                "elliptic curve. Standard curves are published with this condition already checked.",

                "Points are added with the chord-and-tangent rule. To add P and Q, draw the line through them. "
                "It meets the curve in exactly one more point R, counting tangency twice, and P + Q is the "
                "reflection of R in the x-axis. To double P, use the tangent line at P. A vertical line meets "
                "the curve in only two affine points, so P + (−P) = O, where −P = (x, −y) is the mirror image of "
                "P = (x, y). With O as the identity, the operation is closed, has inverses, is commutative and "
                "is associative, so the points form an abelian group. Associativity is the hard part of the "
                "proof. For cryptography it means that adding P to itself k times gives the same point however "
                "the additions are grouped.",

                "Cryptography uses this group because one direction is easy and the other appears hard. Given "
                "a point P and an integer k, computing Q = kP takes a few hundred group operations even for "
                "256-bit numbers. Given P and Q, finding k is the elliptic curve discrete logarithm problem "
                "(ECDLP). On a well-chosen curve whose base point has a large prime order n, the best known "
                "classical attack is Pollard's rho, which needs about √n group operations. A 256-bit curve "
                "therefore gives about 128-bit security, a level that needs a 3072-bit modulus for RSA or "
                "finite-field Diffie–Hellman (SP 800-57 Part 1). Keys and signatures are short and fast. Shor's "
                "algorithm on a large quantum computer would solve the ECDLP, which is why elliptic curves are "
                "part of the post-quantum transition.",
            ],
            "example": (
                "Real curve y² = x³ − 7x + 10:  4a³ + 27b² = 4·(−343) + 2700 = 1328 ≠ 0, so it is non-singular\n"
                "P = (1, 2), Q = (3, 4):  λ = (4 − 2)/(3 − 1) = 1\n"
                "x₃ = 1² − 1 − 3 = −3,  y₃ = 1·(1 − (−3)) − 2 = 2,  so P + Q = (−3, 2)\n"
                "check: (−3)³ − 7·(−3) + 10 = 4 = 2²\n"
                "Singular: y² = x³ − 3x + 2 gives 4·(−27) + 27·4 = 0 (a node at (1, 0)), not an elliptic curve\n"
                "Toy curve y² = x³ + 2x + 3 over F₉₇:  4·2³ + 27·3² = 275, and 275 mod 97 = 81 ≠ 0"
            ),
            "pitfall": (
                "Assuming any cubic will do. If 4a³ + 27b² ≡ 0 (mod p) the curve is singular, its points map "
                "into the additive or multiplicative group of the field, and discrete logarithms become easy."
            ),
            "question": {
                "id": "crypto-elliptic-curves-1-q",
                "prompt": "Why must the coefficients of y² = x³ + ax + b satisfy 4a³ + 27b² ≠ 0?",
                "options": [
                    {"id": "a", "text": "So that the curve has an odd number of points"},
                    {"id": "b", "text": "So that the curve is non-singular and the chord-and-tangent rule gives a group with a hard discrete logarithm"},
                    {"id": "c", "text": "So that every x-coordinate has exactly one matching y-coordinate"},
                    {"id": "d", "text": "So that the point at infinity satisfies the equation"},
                ],
                "answerId": "b",
                "explanation": (
                    "A zero discriminant means a cusp or a node. The smooth points of such a curve form a group "
                    "isomorphic to an additive or multiplicative group of the field, where discrete logarithms "
                    "are easy or much easier, so the curve is useless for ECC."
                ),
                "lessonId": "crypto-elliptic-curves-1",
            },
            "checks": [
                {"fn": "math.mod", "args": ["275", "97"], "expect": "81"},
            ],
        },
        {
            "id": "crypto-elliptic-curves-2",
            "title": "Finite fields and curve arithmetic",
            "paragraphs": [
                "Cryptographic curves live over a finite field F_p: the integers 0 … p − 1 with addition and "
                "multiplication modulo a prime p. Every non-zero element has a multiplicative inverse, so "
                "division works: a/b means a·b⁻¹ mod p, found with the extended Euclidean algorithm or with "
                "Fermat's little theorem, b⁻¹ = b^(p−2) mod p. The curve becomes a finite set: all pairs (x, y) "
                "in F_p × F_p with y² ≡ x³ + ax + b (mod p), plus O. Plotted, the points look scattered rather "
                "than smooth, but they are symmetric about the line y = p/2, because the negative of (x, y) is "
                "(x, p − y). The chord-and-tangent formulas carry over unchanged; only the arithmetic becomes "
                "modular.",

                "Three operations come before any addition. The membership test substitutes x and y and "
                "compares both sides modulo p. Negation maps (x, y) to (x, p − y). Counting points runs over "
                "every x: if x³ + ax + b is a non-zero square there are two points, if it is zero there is one "
                "point with y = 0, and if it is a non-square there is none. For y² = x³ + 2x + 3 over F₉₇ this "
                "gives 99 affine points plus O, so the group has 100 elements. Curves for real use have about "
                "2²⁵⁶ points and are counted with the Schoof–Elkies–Atkin algorithm. Engineers do not count or "
                "generate curves themselves: they use published parameters such as those of SP 800-186 and "
                "RFC 7748.",

                "By Lagrange's theorem the order of every point divides the group order. Here 100 = 2² × 5², "
                "and the group is not cyclic: three points have order 2 (those with y = 0, at x = 30, 68 and "
                "96), and no point has order 100. The group is isomorphic to Z/2 × Z/50. Protocols work in a "
                "subgroup of large prime order n generated by a base point G; the cofactor is h = #E/n. P-256 "
                "has h = 1. Curve25519 has h = 8, so X25519 clears the three lowest bits of every secret "
                "scalar. The scalar becomes a multiple of 8, which removes any small-order component of an "
                "input point. On this toy curve the largest prime-order subgroup has only 5 elements.",
            ],
            "example": (
                "y² = x³ + 2x + 3 over F₉₇,  Q = (80, 10)\n"
                "right side: 80³ + 2·80 + 3 = 512163, and 512163 mod 97 = 3\n"
                "left side:  10² = 100, and 100 mod 97 = 3   → Q is on the curve\n"
                "negation:   −(3, 6) = (3, 97 − 6) = (3, 91)\n"
                "inverse:    77⁻¹ mod 97 = 63  (Fermat: 77^95 mod 97 = 63;  77 · 63 = 4851 = 50 · 97 + 1)\n"
                "y = 0 at x = 30, 68 and 96 → three points of order 2\n"
                "group order: 99 affine points + O = 100 = 2^2 × 5^2, structure Z/2 × Z/50"
            ),
            "pitfall": (
                "Skipping the membership test for received points. The addition formulas never use b, so code "
                "without the check will compute with a point from another curve that has small subgroups; this "
                "invalid-curve attack has recovered real ECDH private keys."
            ),
            "question": {
                "id": "crypto-elliptic-curves-2-q",
                "prompt": "A server receives a point (x, y) from a client. Why must it check y² ≡ x³ + ax + b (mod p) before using its secret scalar on it?",
                "options": [
                    {"id": "a", "text": "Because a point that is not on the curve always causes a division by zero"},
                    {"id": "b", "text": "Because points off the curve are automatically the point at infinity"},
                    {"id": "c", "text": "Because the check makes scalar multiplication run in constant time"},
                    {"id": "d", "text": "Because the formulas never use b, so a point from a weaker curve would be processed and its small order could leak the secret scalar"},
                ],
                "answerId": "d",
                "explanation": (
                    "Addition and doubling depend only on a and the coordinates. A point of small order on a "
                    "different curve y² = x³ + ax + b′ passes through the same formulas, and the results reveal "
                    "the secret scalar modulo that small order; repeating with several such points recovers it."
                ),
                "lessonId": "crypto-elliptic-curves-2",
            },
            "checks": [
                {"fn": "math.mod", "args": ["512163", "97"], "expect": "3"},
                {"fn": "math.mod", "args": ["100", "97"], "expect": "3"},
                {"fn": "math.modInverse", "args": ["77", "97"], "expect": "63"},
                {"fn": "math.modPow", "args": ["77", "95", "97"], "expect": "63"},
                {"fn": "math.factorize", "args": ["100"], "expect": "2^2 × 5^2"},
            ],
        },
        {
            "id": "crypto-elliptic-curves-3",
            "title": "Point addition, scalar multiplication and the Hasse bound",
            "paragraphs": [
                "The formulas follow from the chord-and-tangent picture. For P = (x₁, y₁) and Q = (x₂, y₂) with "
                "x₁ ≠ x₂, the slope is λ = (y₂ − y₁)/(x₂ − x₁). For doubling, P = Q, the tangent slope is "
                "λ = (3x₁² + a)/(2y₁). In both cases x₃ = λ² − x₁ − x₂ and y₃ = λ(x₁ − x₃) − y₁. Three special "
                "cases come first: if one input is O the result is the other input, Q = −P gives O, and doubling "
                "a point with y = 0 gives O because its tangent is vertical. Over F₉₇, P = (3, 6) plus "
                "Q = (80, 10) has λ = 58 and the sum (80, 87); doubling P has λ = 59 and gives (80, 10). Every "
                "division is a multiplication by a modular inverse.",

                "Scalar multiplication kP means adding P to itself k times. Double-and-add needs only about "
                "log₂ k doublings: read the bits of k from the most significant, double the running result at "
                "every bit and add P when the bit is 1. A 256-bit scalar takes about 256 doublings and on "
                "average 128 additions, instead of 2²⁵⁶ additions. The basic algorithm leaks: the extra "
                "addition happens only for 1 bits, so timing, power or cache measurements can reveal k. "
                "Production code uses constant-time methods such as the Montgomery ladder, which RFC 7748 "
                "specifies for X25519, or fixed windows with constant-time table lookups. Going back from kP to "
                "k is the ECDLP, and no shortcut like double-and-add is known for it.",

                "The order of a point P is the smallest n > 0 with nP = O. On the toy curve, P = (3, 6) has "
                "order 5: P, 2P = (80, 10), 3P = (80, 87), 4P = (3, 91), 5P = O. So Q is 2P, P + Q = 3P is −Q, "
                "and 7P = 2P because only k mod 5 matters. A secret scalar used with this P has five possible "
                "effects and falls to exhaustive search at once. Hasse's theorem bounds the group order: "
                "|#E(F_p) − (p + 1)| ≤ 2√p. For p = 97 the count lies between 79 and 117, and it is 100. For a "
                "256-bit prime the count is also close to 2²⁵⁶, and standard curves are chosen so that it is a "
                "large prime, or a large prime times a small cofactor.",
            ],
            "example": (
                "P = (3, 6), Q = (80, 10) on y² = x³ + 2x + 3 over F₉₇\n"
                "P + Q: λ = (10 − 6)·(80 − 3)⁻¹ = 4 · 63 = 252 ≡ 58  (252 mod 97 = 58)\n"
                "       x₃ = 58² − 3 − 80 = 3281 ≡ 80,  y₃ = 58·(3 − 80) − 6 = −4472 ≡ 87  → (80, 87)\n"
                "2P:    λ = (3·3² + 2)·(2·6)⁻¹ = 29 · 89 = 2581 ≡ 59  (12⁻¹ mod 97 = 89)\n"
                "       x₃ = 59² − 6 = 3475 ≡ 80,  y₃ = 59·(3 − 80) − 6 = −4549 ≡ 10  → (80, 10) = Q\n"
                "7P, 7 = 111₂:  bit 1 → P;  bit 1 → 2P + P = (80, 87);  bit 1 → 6P + P = (80, 10)\n"
                "multiples of P: (3, 6), (80, 10), (80, 87), (3, 91), O  → order 5, so 7P = 2P\n"
                "Hasse: 98 − 2√97 ≈ 78.3 ≤ #E ≤ 98 + 2√97 ≈ 117.7;  #E = 100"
            ),
            "pitfall": (
                "Treating a scalar as stronger than its base point allows. kP depends only on k mod ord(P), so "
                "a base point of small order leaves only a few possible keys however long k is; use the "
                "prime-order base point of a standard curve."
            ),
            "question": {
                "id": "crypto-elliptic-curves-3-q",
                "prompt": "Why do production libraries avoid textbook double-and-add when the scalar is secret?",
                "options": [
                    {"id": "a", "text": "It performs an extra addition only for 1 bits, so timing or power traces can reveal the scalar"},
                    {"id": "b", "text": "It gives wrong results for even scalars"},
                    {"id": "c", "text": "It needs k group operations, which is too slow for 256-bit scalars"},
                    {"id": "d", "text": "It works only on curves whose cofactor is 1"},
                ],
                "answerId": "a",
                "explanation": (
                    "Double-and-add is correct and fast, but its sequence of operations depends on the bits of "
                    "k. Constant-time methods such as the Montgomery ladder do the same work for every bit, so "
                    "the scalar does not show up in timing or power traces."
                ),
                "lessonId": "crypto-elliptic-curves-3",
            },
            "checks": [
                {"fn": "math.modInverse", "args": ["77", "97"], "expect": "63"},
                {"fn": "math.mod", "args": ["252", "97"], "expect": "58"},
                {"fn": "math.mod", "args": ["3281", "97"], "expect": "80"},
                {"fn": "math.modInverse", "args": ["12", "97"], "expect": "89"},
                {"fn": "math.mod", "args": ["2581", "97"], "expect": "59"},
                {"fn": "math.mod", "args": ["3475", "97"], "expect": "80"},
            ],
        },
        {
            "id": "crypto-elliptic-curves-4",
            "title": "ECDH and modern signature schemes",
            "paragraphs": [
                "Elliptic-curve Diffie–Hellman (ECDH) fixes public domain parameters: a curve, a base point G "
                "of prime order n and the cofactor h. Alice picks a secret a in [1, n − 1] and sends A = aG; Bob "
                "picks b and sends B = bG. Alice computes aB, Bob computes bA, and both get abG. An eavesdropper "
                "sees G, A and B and would have to solve the Diffie–Hellman problem on the curve. The shared "
                "point is not a key: protocols feed its encoding, with the transcript, into a key derivation "
                "function such as HKDF. ECDH alone authenticates nobody, so an active attacker can sit in the "
                "middle; TLS 1.3 (RFC 9846) signs the handshake to stop this. SP 800-56A Rev. 3 also requires "
                "validating the peer's public key before use.",

                "SP 800-186 (February 2023) lists the curves NIST recommends: the Weierstrass curves P-256, P-384 "
                "and P-521, and the curves of RFC 7748 in Montgomery form (Curve25519, Curve448) and twisted "
                "Edwards form (Edwards25519, Edwards448). P-256 has a = −3 and a prime group order, so its "
                "cofactor is 1; a public key is 65 bytes uncompressed (0x04 ‖ x ‖ y) or 33 bytes compressed. "
                "X25519 works over p = 2²⁵⁵ − 19 with cofactor 8 and uses only x-coordinates. Its Montgomery "
                "ladder runs in constant time, and every 32-byte string is a valid public key, which removes "
                "whole classes of mistakes. RFC 7748 lets implementations reject an all-zero shared secret, "
                "which small-order inputs produce.",

                "Signatures use the same groups. ECDSA (FIPS 186-5) needs a fresh, secret and uniformly random "
                "nonce k for every signature. Two signatures with the same k reveal k and then the private key, "
                "and a few biased nonce bits per signature can leak the key through lattice attacks; RFC 6979 "
                "derives k deterministically to avoid both. EdDSA (RFC 8032, also in FIPS 186-5) builds this in: "
                "Ed25519 hashes a secret half of the expanded key with the message to get its nonce, has "
                "32-byte public keys and 64-byte signatures, and verifies a Schnorr-style equation. RFC 9380 "
                "(hashing to elliptic curves) maps byte strings to points whose discrete logarithm nobody "
                "knows, which password-authenticated key exchange and oblivious PRFs require.",

                "Every scheme in this course falls to Shor's algorithm on a large enough quantum computer. "
                "NIST IR 8547 (final, October 2026) deprecates quantum-vulnerable public-key algorithms, ECDH, "
                "ECDSA and EdDSA included, after 2030 and disallows them after 2035. Until then, many "
                "deployments combine X25519 with ML-KEM-768 in a hybrid key exchange, which stays secure as "
                "long as either component holds. Elliptic curves remain the fastest classical option and a "
                "building block of the threshold and zero-knowledge protocols later in this level.",
            ],
            "example": (
                "Toy ECDH with base point P = (3, 6) of order 5, secrets a = 13 and b = 29\n"
                "A = 13P = 3P = (80, 87),  B = 29P = 4P = (3, 91)\n"
                "shared: 13·B = 29·A = 377P, and 377 mod 5 = 2, so the shared point is 2P = (80, 10)\n"
                "only five shared points are possible: an attacker simply tries them all\n"
                "X25519, RFC 7748 §6.1 test vector (reproduced in the Python companion):\n"
                "a              = 77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a\n"
                "X25519(a, 9)   = 8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a\n"
                "shared secret  = 4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"
            ),
            "pitfall": (
                "Reusing or biasing an ECDSA nonce. Two signatures with the same k give k = (h₁ − h₂)/(s₁ − s₂) "
                "mod n and then the private key; use RFC 6979 or hedged nonces, or EdDSA, and never write your "
                "own nonce generation."
            ),
            "question": {
                "id": "crypto-elliptic-curves-4-q",
                "prompt": "How does Ed25519 avoid the nonce failures that have broken ECDSA deployments?",
                "options": [
                    {"id": "a", "text": "It draws 512 random bits for every nonce"},
                    {"id": "b", "text": "It signs without any per-signature secret value"},
                    {"id": "c", "text": "It derives the nonce by hashing a secret part of the key together with the message, so signing needs no random number generator"},
                    {"id": "d", "text": "It reuses the public key as the nonce, which is safe because the key is already public"},
                ],
                "answerId": "c",
                "explanation": (
                    "RFC 8032 computes the nonce as a hash of a secret prefix of the expanded key and the "
                    "message. The same message always gets the same nonce, different messages get unrelated "
                    "nonces, and a weak random number generator at signing time cannot leak the key."
                ),
                "lessonId": "crypto-elliptic-curves-4",
            },
            "checks": [
                {"fn": "math.mod", "args": ["377", "5"], "expect": "2"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Point addition (chord)",
            "equation": "λ = (y₂ − y₁)·(x₂ − x₁)⁻¹,  x₃ = λ² − x₁ − x₂,  y₃ = λ(x₁ − x₃) − y₁  (mod p)",
            "symbols": "P = (x₁, y₁), Q = (x₂, y₂): points with x₁ ≠ x₂; λ: slope of the line through them; (x₃, y₃) = P + Q",
            "assumptions": "Short Weierstrass curve y² = x³ + ax + b over F_p with p > 3 and 4a³ + 27b² ≢ 0; both points already validated",
            "example": "P = (3, 6), Q = (80, 10) over F₉₇: λ = 4·77⁻¹ = 4·63 = 252 ≡ 58; x₃ = 3364 − 83 = 3281 ≡ 80; y₃ = 58·(−77) − 6 ≡ 87; P + Q = (80, 87)",
        },
        {
            "title": "Point doubling (tangent)",
            "equation": "λ = (3x₁² + a)·(2y₁)⁻¹,  x₃ = λ² − 2x₁,  y₃ = λ(x₁ − x₃) − y₁  (mod p)",
            "symbols": "P = (x₁, y₁) with y₁ ≠ 0; a: curve coefficient; (x₃, y₃) = 2P",
            "assumptions": "If y₁ = 0 the tangent is vertical and 2P = O; the formula uses a but not b",
            "example": "P = (3, 6) on y² = x³ + 2x + 3 over F₉₇: λ = 29·12⁻¹ = 29·89 = 2581 ≡ 59; x₃ = 3481 − 6 = 3475 ≡ 80; y₃ = 59·(−77) − 6 ≡ 10; 2P = (80, 10)",
        },
        {
            "title": "Hasse bound",
            "equation": "|#E(F_p) − (p + 1)| ≤ 2√p",
            "symbols": "#E(F_p): number of points including O; p + 1 − #E(F_p) = t, the trace of Frobenius",
            "assumptions": "E is an elliptic curve (non-singular) over the prime field F_p",
            "example": "p = 97: 2√97 ≈ 19.7, so 79 ≤ #E ≤ 117; y² = x³ + 2x + 3 has #E = 100 and t = 98 − 100 = −2",
        },
    ],
    "lab": {
        "tool": "elliptic-curves",
        "preset": {"p": 97, "a": 2, "b": 3, "px": 3, "py": 6, "qx": 80, "qy": 10, "k": 7,
                   "aliceSecret": 13, "bobSecret": 29, "view": "field"},
        "title": "Points, slopes and scalar multiples on a toy curve",
        "brief": (
            "Add, double and multiply points on y² = x³ + 2x + 3 over F₉₇, find the order of P and the size "
            "of the group, compare the finite-field and real-number pictures, then run a real X25519 and "
            "P-256 key agreement in the browser."
        ),
    },
    "steps": [
        "Open the lab with the preset: **Field prime p** 97, **a** 2, **b** 3, **P** (3, 6) and **Q** (80, 10). Press **Run** and read the point count: 100 points, the point at infinity included.",
        "Read P + Q and 2P with their slopes λ (58 and 59). Notice that 2P is Q itself, so P + Q = 3P = (80, 87) is the negative of Q.",
        "Keep **Scalar k** at 7 and press **Step** until the trace passes the point count, P + Q and 2P and reaches double-and-add, then follow it over the bits 111. Compare 7P with 2P and read the order of P that the tool reports.",
        "With **Alice's secret** 13 and **Bob's secret** 29, run the toy ECDH. Both sides reach the same point; count how many different shared points a base point of order 5 allows.",
        "Switch **View** to real to see the chord-and-tangent construction on the real-number curve, then switch back to field and note how the same rule produces scattered points.",
        "Press **Run real ECDH**. X25519 and P-256 run in Web Crypto with fresh keys: each pair of shared secrets matches, and the values change on every run.",
    ],
    "expected": (
        "With the preset the tool lists 100 points (99 affine points plus the point at infinity). It shows "
        "P + Q = (80, 87) with λ = 58, 2P = (80, 10) with λ = 59, and 7P = (80, 10) by double-and-add, because "
        "P has order 5 and 7 ≡ 2 (mod 5). The real ECDH run shows matching X25519 and P-256 shared secrets "
        "that differ on every run."
    ),
    "challenge": {
        "task": (
            "Northwind Training Labs, a fictional company, wants a teaching module that shows how "
            "elliptic-curve arithmetic works and why toy curves are never secure. Implement a toy curve "
            "library over a prime field (point validation, negation, addition, doubling, double-and-add, "
            "point counting and point order) and run it on y² = x³ + 2x + 2 over F₁₇ with G = (5, 1). Then "
            "perform the same protocol steps with a standard library (for example pyca/cryptography or Web "
            "Crypto) and write a short comparison of the two."
        ),
        "acceptance": [
            "The toy code reproduces the lab values on y² = x³ + 2x + 3 over F₉₇: P + Q = (80, 87), 2P = (80, 10), 7P = (80, 10) and an order of 5 for P",
            "Point counting on y² = x³ + 2x + 2 over F₁₇ is checked against the Hasse bound, and the group order shows whether G = (5, 1) generates every point",
            "Received points are validated, and a point of another curve is rejected before any arithmetic",
            "A toy ECDH between two parties agrees, and a brute-force search recovers a toy secret scalar in well under a second",
            "The standard-library run reproduces the RFC 7748 X25519 test vector and a P-256 key agreement in which both parties derive the same secret",
            "A comparison table covers field size, group order and cofactor, constant-time behaviour, point validation and key sizes, and states that the toy is never secure",
        ],
        "check": {"type": "number", "answer": "19", "normalize": "trim",
                  "hint": "Enter the number of points on y² = x³ + 2x + 2 over F₁₇, the point at infinity included."},
    },
    "practice": [
        {
            "id": "crypto-elliptic-curves-p1",
            "prompt": "Point P has order 5 on a curve. Which statement about the multiples of P is correct?",
            "options": [
                {"id": "a", "text": "kP depends only on k mod 5, so 7P = 2P and a secret scalar has at most five different effects"},
                {"id": "b", "text": "kP is different for every positive k, because double-and-add never repeats a point"},
                {"id": "c", "text": "7P is the point at infinity, because 7 is prime"},
                {"id": "d", "text": "kP depends only on k mod p, where p is the field prime"},
            ],
            "answerId": "a",
            "explanation": (
                "5P = O, so every block of five additions returns to the identity and kP = (k mod 5)P. That is "
                "why 7P equals 2P, and why a base point of small order makes any scalar easy to recover."
            ),
            "lessonId": "crypto-elliptic-curves-3",
        },
        {
            "id": "crypto-elliptic-curves-p2",
            "prompt": "A curve over F_p has exactly 100 points. Which orders can its points have?",
            "options": [
                {"id": "a", "text": "Any number between 79 and 117"},
                {"id": "b", "text": "Only divisors of 100, such as 1, 2, 5, 10, 25 and 50"},
                {"id": "c", "text": "Only prime numbers smaller than 100"},
                {"id": "d", "text": "Only 100, because every point generates the whole group"},
            ],
            "answerId": "b",
            "explanation": (
                "Lagrange's theorem says the order of every element divides the group order. On y² = x³ + 2x + 3 "
                "over F₉₇ the group is Z/2 × Z/50, so orders 1, 2, 5, 10, 25 and 50 occur but no point has "
                "order 100; the Hasse range 79–117 limits the group size, not point orders."
            ),
            "lessonId": "crypto-elliptic-curves-2",
        },
        {
            "id": "crypto-elliptic-curves-p3",
            "prompt": "Alice and Bob run X25519 over a network without authenticating their public keys. What can an active attacker do?",
            "options": [
                {"id": "a", "text": "Nothing, because the ECDLP protects the exchange"},
                {"id": "b", "text": "Recover both secret scalars from the public keys"},
                {"id": "c", "text": "Run a separate key exchange with each party and relay the traffic, reading all of it"},
                {"id": "d", "text": "Change the curve that both parties use"},
            ],
            "answerId": "c",
            "explanation": (
                "Unauthenticated Diffie–Hellman resists eavesdroppers, not active attackers. The attacker "
                "replaces each public key with its own and shares one key with Alice and another with Bob. "
                "Signing the handshake, as TLS 1.3 does, detects the substitution."
            ),
            "lessonId": "crypto-elliptic-curves-4",
        },
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            {
                "id": "crypto-elliptic-curves-e1",
                "prompt": "On an elliptic curve, what is P + (−P), where −P is the reflection of P = (x, y) in the x-axis?",
                "options": [
                    {"id": "a", "text": "2P"},
                    {"id": "b", "text": "The point (x, 0)"},
                    {"id": "c", "text": "The point at infinity O, the identity of the group"},
                    {"id": "d", "text": "The point (−x, −y)"},
                ],
                "answerId": "c",
                "explanation": (
                    "The line through P and −P is vertical and meets the curve in no third affine point. By "
                    "definition the sum is the point at infinity, which acts as the identity: P + O = P for "
                    "every P."
                ),
                "lessonId": "crypto-elliptic-curves-1",
            },
            {
                "id": "crypto-elliptic-curves-e2",
                "prompt": "Over F_p with p = 10007, which of these cannot be the number of points of an elliptic curve?",
                "options": [
                    {"id": "a", "text": "9900"},
                    {"id": "b", "text": "10008"},
                    {"id": "c", "text": "10200"},
                    {"id": "d", "text": "10250"},
                ],
                "answerId": "d",
                "explanation": (
                    "Hasse's theorem gives |#E − (p + 1)| ≤ 2√p. Here p + 1 = 10008 and 2√10007 ≈ 200.07, so "
                    "#E lies between 9808 and 10208. 10250 is outside that range; the other three are inside."
                ),
                "lessonId": "crypto-elliptic-curves-3",
            },
            {
                "id": "crypto-elliptic-curves-e3",
                "prompt": "An ECDSA signer used the same nonce k for two different messages. What follows?",
                "options": [
                    {"id": "a", "text": "Nothing, as long as the two messages differ"},
                    {"id": "b", "text": "Anyone holding both signatures can solve for k and then for the private key"},
                    {"id": "c", "text": "Only the two affected signatures become invalid"},
                    {"id": "d", "text": "The signer's public key changes and must be republished"},
                ],
                "answerId": "b",
                "explanation": (
                    "Both signatures share r, and s₁ − s₂ = k⁻¹(h₁ − h₂) mod n gives k. With k known, one "
                    "signature equation yields the private key d = (s·k − h)·r⁻¹ mod n. A repeated nonce is a "
                    "full key compromise."
                ),
                "lessonId": "crypto-elliptic-curves-4",
            },
            {
                "id": "crypto-elliptic-curves-e4",
                "prompt": "Why does X25519 clear the three lowest bits of every secret scalar?",
                "options": [
                    {"id": "a", "text": "To make the scalar a multiple of the cofactor 8, so a small-order component of an input point contributes nothing"},
                    {"id": "b", "text": "To make the scalar shorter so the ladder runs faster"},
                    {"id": "c", "text": "To make sure the scalar is odd"},
                    {"id": "d", "text": "To store the sign of the y-coordinate in the key"},
                ],
                "answerId": "a",
                "explanation": (
                    "Curve25519 has cofactor 8. For any point T of order dividing 8, kT = O when k is a multiple "
                    "of 8, so an attacker who mixes small-order points into the input learns nothing about the "
                    "low bits of k."
                ),
                "lessonId": "crypto-elliptic-curves-2",
            },
            {
                "id": "crypto-elliptic-curves-e5",
                "prompt": "Why does RFC 9380 map inputs directly to curve points instead of computing H(input)·G?",
                "options": [
                    {"id": "a", "text": "Because H(input)·G is slower than computing a square root"},
                    {"id": "b", "text": "Because hash outputs are too short to be used as scalars"},
                    {"id": "c", "text": "Because G does not have prime order on the standard curves"},
                    {"id": "d", "text": "Because with H(input)·G everyone knows the discrete logarithm of the point, which breaks protocols that need it to be unknown"},
                ],
                "answerId": "d",
                "explanation": (
                    "If a point is H(input)·G, its discrete logarithm H(input) is public. Protocols such as "
                    "password-authenticated key exchange and oblivious PRFs rely on points with unknown "
                    "logarithms, which RFC 9380's encodings provide."
                ),
                "lessonId": "crypto-elliptic-curves-4",
            },
        ],
    },
    "sources": [
        {"title": "NIST SP 800-186: Recommendations for Discrete Logarithm-based Cryptography: Elliptic Curve Domain Parameters",
         "url": "https://csrc.nist.gov/pubs/sp/800/186/final"},
        {"title": "NIST FIPS 186-5: Digital Signature Standard (DSS)", "url": "https://csrc.nist.gov/pubs/fips/186-5/final"},
        {"title": "RFC 7748: Elliptic Curves for Security", "url": "https://www.rfc-editor.org/rfc/rfc7748"},
        {"title": "RFC 8032: Edwards-Curve Digital Signature Algorithm (EdDSA)", "url": "https://www.rfc-editor.org/rfc/rfc8032"},
        {"title": "RFC 9380: Hashing to Elliptic Curves", "url": "https://www.rfc-editor.org/rfc/rfc9380"},
    ],
}

# ----------------------------------------------------------------------------------------------
# Course 18: Formal Cryptographic Security
# ----------------------------------------------------------------------------------------------
SECURITY_MODELS = {
    "id": "crypto-security-models",
    "version": 1,
    "order": 18,
    "level": "advanced",
    "category": "provable-security",
    "title": "Formal Cryptographic Security",
    "summary": (
        "Security as a game: challengers, adversaries and advantage, IND-CPA and why deterministic "
        "encryption fails it, IND-CCA with malleability and encrypt-then-MAC, and what a reduction proof "
        "does and does not promise."
    ),
    "difficulty": "Advanced",
    "minutes": 100,
    "prerequisites": ["crypto-encryption-modes"],
    "objectives": [
        "Define a security game with its challenger, adversary, oracles, winning condition and advantage",
        "Show why deterministic encryption cannot be IND-CPA secure and what randomized or nonce-based encryption changes",
        "Explain the IND-CCA decryption oracle, break a malleable scheme with it and repair it with encrypt-then-MAC",
        "Follow a game-hopping reduction to a concrete bound and judge its tightness and its limits",
        "Estimate an adversary's advantage from experiments with a confidence interval",
    ],
    "lessons": [
        {
            "id": "crypto-security-models-1",
            "title": "Security games and adversarial models",
            "paragraphs": [
                "Modern cryptography states security as a game between a challenger and an adversary. The "
                "challenger runs the scheme with secret randomness, such as a key and a hidden bit b. The "
                "adversary is any algorithm within stated resources: a running time t, a number q of oracle "
                "queries or, in the asymptotic view, probabilistic polynomial time in a security parameter λ. "
                "It wins if it outputs b′ = b. A scheme is secure when no such adversary wins noticeably more "
                "often than by guessing. The definition fixes three things: what the adversary may see and ask "
                "(its oracles), what counts as a win, and which resources it has. A vague claim such as 'the "
                "ciphertext looks random' becomes a statement that can be proved or refuted.",

                "Success is measured as advantage. This course uses Adv(A) = 2·|Pr[b′ = b] − ½|, which equals "
                "|Pr[b′ = 1 | b = 1] − Pr[b′ = 1 | b = 0]|, the difference between the adversary's behaviour in "
                "the two worlds. Guessing gives 0 and a perfect distinguisher gives 1. Some books drop the "
                "factor 2, so always state the convention. Asymptotic security asks for an advantage that is "
                "negligible in λ, smaller than any inverse polynomial. Concrete security gives numbers, for "
                "example Adv ≤ t/2¹²⁸ for an attacker that runs t operations. Engineers need the concrete form "
                "when they choose key sizes and limits on how much data one key may protect.",

                "The adversarial model says which powers the attacker has. A ciphertext-only attacker sees "
                "traffic. A known-plaintext attacker also knows some message–ciphertext pairs. A "
                "chosen-plaintext attacker can have messages of its choice encrypted, which is realistic: "
                "public-key encryption gives this power to everyone, and web pages mix attacker-supplied "
                "content into encrypted traffic. A chosen-ciphertext attacker can also have ciphertexts of its "
                "choice decrypted, which models error messages, padding oracles and timing differences. "
                "Stronger models give stronger guarantees. A game covers only what it models: side channels, "
                "many users and key leakage need their own definitions. When advantage is measured by "
                "experiment, as in this course's lab, the estimate needs a confidence interval.",
            ],
            "example": (
                "Two ways to write the same advantage:\n"
                "Pr[b′ = 1 | b = 1] = 0.9,  Pr[b′ = 1 | b = 0] = 0.3\n"
                "Pr[b′ = b] = ½·0.9 + ½·(1 − 0.3) = 0.8\n"
                "Adv = 2·|0.8 − 0.5| = 0.6 = |0.9 − 0.3|\n"
                "Estimating from trials: 112 wins in 200 → p̂ = 0.56, Adv ≈ 2·0.06 = 0.12\n"
                "standard error √(0.56·0.44/200) ≈ 0.035 → Pr[win] in [0.49, 0.63] at 95%\n"
                "the interval contains 0.5, so these 200 trials show no real advantage"
            ),
            "pitfall": (
                "Reading a win rate as an advantage, or a short experiment as proof. A 56% win rate over 200 "
                "trials is consistent with pure guessing; report the advantage with its confidence interval and "
                "remember that a game covers only the attacks it models."
            ),
            "question": {
                "id": "crypto-security-models-1-q",
                "prompt": "An adversary outputs b′ = 1 with probability 0.7 when b = 1 and with probability 0.4 when b = 0. What is its advantage, using Adv = 2·|Pr[b′ = b] − ½|?",
                "options": [
                    {"id": "a", "text": "0.15"},
                    {"id": "b", "text": "0.3"},
                    {"id": "c", "text": "0.65"},
                    {"id": "d", "text": "0.7"},
                ],
                "answerId": "b",
                "explanation": (
                    "Pr[b′ = b] = ½·0.7 + ½·(1 − 0.4) = 0.65, so Adv = 2·|0.65 − 0.5| = 0.3. This equals "
                    "|0.7 − 0.4|, the gap between the adversary's behaviour in the two worlds; 0.15 is the value "
                    "without the factor 2."
                ),
                "lessonId": "crypto-security-models-1",
            },
        },
        {
            "id": "crypto-security-models-2",
            "title": "IND-CPA security and deterministic encryption",
            "paragraphs": [
                "In the IND-CPA game (indistinguishability under chosen-plaintext attack) the challenger "
                "generates a key k and a secret bit b. The adversary may ask an encryption oracle for Enc(k, m) "
                "on any messages it likes. At some point it submits two messages m₀ and m₁ of equal length and "
                "receives the challenge c* = Enc(k, m_b). It may keep querying the oracle and finally outputs a "
                "guess b′. The scheme is IND-CPA secure if every efficient adversary has negligible advantage. "
                "The equal-length rule exists because encryption may reveal length. Hiding length is a separate "
                "requirement, and compressing secrets before encryption breaks it, as the CRIME and BREACH "
                "attacks on compressed web traffic showed.",

                "No deterministic scheme can be IND-CPA secure. If encrypting the same message under the same "
                "key always gives the same ciphertext, the adversary asks the oracle for Enc(k, m₀) and compares "
                "it with c*. Equal means b = 0 and different means b = 1, so the adversary wins every game and "
                "its advantage is 1. This is not a technicality. It is the ECB penguin, and it is what lets an "
                "observer see that two encrypted database fields, votes or commands are equal. IND-CPA security "
                "therefore requires randomized or stateful encryption: a fresh random IV for CBC, or a unique "
                "nonce for CTR and GCM, so that encrypting one message twice gives two unrelated ciphertexts.",

                "IND-CPA security implies semantic security (Goldwasser and Micali, 1984): an efficient "
                "adversary learns no function of the plaintext beyond its length. The guarantee lasts only while "
                "its conditions hold. GCM with a repeated nonce under one key leaks the XOR of the two "
                "plaintexts and lets an attacker recover the authentication subkey and forge tags. Random 96-bit "
                "nonces are limited to 2³² encryptions per key (SP 800-38D) to keep the chance of a repeat "
                "negligible. IND-CPA also says nothing about tampering: an attacker who cannot read a ciphertext "
                "may still change it. Deterministic encryption is acceptable only for a weaker, explicitly stated "
                "goal, such as deterministic authenticated encryption for wrapping unique keys.",
            ],
            "example": (
                "Deterministic scheme: one AES-128 block per message (ECB), k = 2b7e151628aed2a6abf7158809cf4f3c\n"
                "m₀ = 3243f6a8885a308d313198a2e0370734,  m₁ = 00112233445566778899aabbccddeeff\n"
                "oracle query Enc(k, m₀) = 3925841d02dc09fbdc118597196a0b32\n"
                "challenge with b = 0:  c* = 3925841d02dc09fbdc118597196a0b32 → equal, guess b′ = 0\n"
                "challenge with b = 1:  c* = 8df4e9aac5c7573a27d8d055d6e4d64b → different, guess b′ = 1\n"
                "the comparison is right in every game: Pr[b′ = b] = 1, Adv = 1"
            ),
            "pitfall": (
                "Using a fixed IV or a nonce counter that restarts. AES-CBC with a constant IV, or CTR and GCM "
                "with a repeated nonce, encrypts equal messages to equal ciphertexts, and the query-and-compare "
                "adversary wins."
            ),
            "question": {
                "id": "crypto-security-models-2-q",
                "prompt": "Why can no deterministic encryption scheme be IND-CPA secure?",
                "options": [
                    {"id": "a", "text": "Deterministic schemes always use keys that are too short"},
                    {"id": "b", "text": "The IND-CPA game forbids encryption queries on the challenge messages"},
                    {"id": "c", "text": "The adversary can ask the encryption oracle for Enc(k, m₀) and compare it with the challenge ciphertext"},
                    {"id": "d", "text": "Deterministic ciphertexts cannot be decrypted correctly"},
                ],
                "answerId": "c",
                "explanation": (
                    "The encryption oracle may be queried on m₀ itself. With a deterministic scheme, the answer "
                    "equals c* exactly when b = 0, so the adversary always wins. Only randomized or nonce-based "
                    "encryption defeats this comparison."
                ),
                "lessonId": "crypto-security-models-2",
            },
            "checks": [
                {"fn": "aes.encryptBlock", "args": ["2b7e151628aed2a6abf7158809cf4f3c", "3243f6a8885a308d313198a2e0370734"],
                 "expect": "3925841d02dc09fbdc118597196a0b32"},
                {"fn": "aes.encryptBlock", "args": ["2b7e151628aed2a6abf7158809cf4f3c", "00112233445566778899aabbccddeeff"],
                 "expect": "8df4e9aac5c7573a27d8d055d6e4d64b"},
            ],
        },
        {
            "id": "crypto-security-models-3",
            "title": "IND-CCA security, malleability and encrypt-then-MAC",
            "paragraphs": [
                "IND-CCA (indistinguishability under chosen-ciphertext attack) gives the adversary a decryption "
                "oracle as well. It may ask for the decryption of any ciphertext except the challenge c* itself; "
                "without that one restriction every scheme would lose, because decrypting c* reveals m_b. "
                "IND-CCA1 allows decryption queries only before the challenge; IND-CCA2, the usual meaning, also "
                "allows them afterwards. A decryption oracle is not an exotic power. A server that answers 'bad "
                "padding' differently from 'bad data' is one, as Vaudenay's 2002 padding-oracle attack on CBC "
                "showed. So is a protocol whose timing depends on the plaintext, or a client that reacts visibly "
                "to decrypted content.",

                "Malleable schemes fail this game even when they are IND-CPA secure. CTR mode computes "
                "c = m ⊕ keystream, so flipping bit i of the ciphertext flips bit i of the plaintext. The "
                "adversary takes c*, flips one bit and asks the decryption oracle for the result. The modified "
                "ciphertext differs from c*, so the query is allowed. The answer is m_b with one bit flipped; "
                "flipping it back shows which message was encrypted, and the advantage is 1. CBC is malleable "
                "through its IV and previous blocks, and any unauthenticated mode can be changed in transit. In "
                "practice the same property lets an attacker turn a known 'amount=100' into 'amount=900' "
                "without the key.",

                "The fix is authenticated encryption. In encrypt-then-MAC the sender computes c = Enc(k₁, m) and "
                "t = MAC(k₂, c) with independent keys, and the receiver verifies t in constant time before "
                "decrypting anything. Bellare and Namprempre (2000) proved that an IND-CPA secure scheme combined "
                "this way with a strongly unforgeable MAC is IND-CCA secure and also protects ciphertext "
                "integrity; MAC-then-encrypt and encrypt-and-MAC are not secure for every choice of components. "
                "Every modified ciphertext is now rejected, so the decryption oracle only ever answers ⊥ and "
                "becomes useless. AEAD modes such as AES-GCM (SP 800-38D) and ChaCha20-Poly1305 (RFC 8439) give "
                "this in one primitive, provided no plaintext is released before verification.",
            ],
            "example": (
                "AES-CTR without a MAC; keystream block from RFC 3686 test vector 1:\n"
                "AES(ae6852f8121067cc4bf7a5765577f39e, 00000030000000000000000000000001) = b7603328dbc2931b410e16c8067e62df\n"
                "m₀ = \"ATTACK AT DAWN!!\" = 41545441434b204154204441574e2121\n"
                "m₁ = \"RETREAT AT DUSK!\" = 52455452454154204154204455534b21\n"
                "b = 0:  c* = m₀ ⊕ keystream = f63467699889b35a152e5289513043fe\n"
                "query:  c′ = f63467699889b35a152e5289513043ff  (last bit flipped, c′ ≠ c*, allowed)\n"
                "oracle: 41545441434b204154204441574e2120 = \"ATTACK AT DAWN! \"\n"
                "flip the bit back → m₀, so b′ = 0 in every game: Adv = 1\n"
                "encrypt-then-MAC: the tag of c′ does not verify, the oracle answers ⊥ and the attack fails"
            ),
            "pitfall": (
                "Decrypting before verifying, or returning different errors for bad padding and bad tags. Any "
                "observable difference turns the receiver into a decryption oracle, which is exactly the power "
                "IND-CCA has to survive."
            ),
            "question": {
                "id": "crypto-security-models-3-q",
                "prompt": "In the IND-CCA game, why may the adversary not ask the decryption oracle to decrypt the challenge c* itself?",
                "options": [
                    {"id": "a", "text": "Because decrypting c* would reveal m_b and every scheme would lose; the restriction keeps the game meaningful"},
                    {"id": "b", "text": "Because c* is not a valid ciphertext"},
                    {"id": "c", "text": "Because the decryption oracle stops answering once the challenge is issued"},
                    {"id": "d", "text": "Because real attackers never see ciphertexts"},
                ],
                "answerId": "a",
                "explanation": (
                    "Decrypting the challenge returns m_b directly, so allowing it would make the game "
                    "impossible to win for any scheme. Every other ciphertext, including one that differs from c* "
                    "in a single bit, may be submitted."
                ),
                "lessonId": "crypto-security-models-3",
            },
            "checks": [
                {"fn": "aes.encryptBlock", "args": ["ae6852f8121067cc4bf7a5765577f39e", "00000030000000000000000000000001"],
                 "expect": "b7603328dbc2931b410e16c8067e62df"},
                {"fn": "encode.hex", "args": ["ATTACK AT DAWN!!"], "expect": "41545441434b204154204441574e2121"},
                {"fn": "encode.hex", "args": ["RETREAT AT DUSK!"], "expect": "52455452454154204154204455534b21"},
                {"fn": "encode.hex", "args": ["ATTACK AT DAWN! "], "expect": "41545441434b204154204441574e2120"},
            ],
        },
        {
            "id": "crypto-security-models-4",
            "title": "Reduction-based security proofs",
            "paragraphs": [
                "A security proof is usually a reduction. It assumes an adversary A that wins the scheme's game "
                "with advantage ε in time t, and builds an algorithm B that uses A as a subroutine to break an "
                "assumption, for example that AES behaves as a pseudorandom permutation or that the decisional "
                "Diffie–Hellman problem is hard. B plays the challenger for A and hides its own challenge inside "
                "A's view. If B reaches advantage at least ε/L in time close to t, the contrapositive reads: if "
                "the assumption holds, no efficient A exists. Shoup's sequences of games organize such proofs as "
                "small hops, each of which changes the adversary's winning probability by a bounded amount.",

                "Consider Enc(k, m) = (r, F_k(r) ⊕ m), where F is a pseudorandom function on n-bit inputs and r "
                "is a fresh random n-bit value. Hop 1 replaces F_k with a truly random function; any change in "
                "A's winning probability gives a PRF distinguisher B with that advantage. Hop 2 notes that if "
                "all q values of r differ, every pad is fresh and uniform, so the ciphertexts are independent of "
                "b and A wins with probability exactly ½. The values collide with probability at most q²/2ⁿ⁺¹. "
                "Together: Adv_CPA(A) ≤ 2·Adv_PRF(B) + q²/2ⁿ⁺¹. With n = 128 and q = 2³² the collision term is "
                "2⁻⁶⁵; with n = 64 it is ½, the same birthday effect that stops 64-bit block ciphers such as "
                "3DES from encrypting large volumes under one key.",

                "Read the result carefully. Tightness matters: a reduction that loses a factor L, such as the "
                "number of users or queries, means the scheme may be about log₂ L bits weaker than the "
                "assumption, and parameters must allow for it. A proof is relative to its model, so nonce reuse, "
                "side channels, key reuse across protocols and implementation bugs sit outside most games. It is "
                "relative to its assumptions, some of which are idealized, such as the random-oracle model. And "
                "proofs can contain mistakes, which is why machine-checked proofs, covered at the expert level, "
                "are gaining ground. A proof says that the scheme cannot be broken within the model unless the "
                "assumption fails, and nothing more.",
            ],
            "example": (
                "Construction: Enc(k, m) = (r, F_k(r) ⊕ m), r a fresh random n-bit value, F a PRF\n"
                "Hop 0 → 1: F_k replaced by a random function      cost: Adv_PRF(B) in Pr[win]\n"
                "Hop 1 → 2: no repeated r, so every pad is fresh    cost: Pr[repeat] ≤ q²/2ⁿ⁺¹\n"
                "Bound: Adv_CPA(A) ≤ 2·Adv_PRF(B) + q²/2ⁿ⁺¹\n"
                "n = 128, q = 2³²: q²/2¹²⁹ = 2⁶⁴/2¹²⁹ = 2⁻⁶⁵   (negligible)\n"
                "n = 64,  q = 2³²: q²/2⁶⁵  = 2⁶⁴/2⁶⁵  = ½      (no guarantee left)\n"
                "B's cost: A's running time plus q queries to its own PRF oracle (a tight reduction)"
            ),
            "pitfall": (
                "Reading 'provably secure' as 'secure in practice'. A proof covers only its game, its "
                "assumptions and its bound; nonce reuse, side channels, multi-user losses and implementation bugs "
                "lie outside most proofs."
            ),
            "question": {
                "id": "crypto-security-models-4-q",
                "prompt": "A reduction proves Adv_S ≤ q·Adv_P for adversaries that make q queries. What does the factor q mean in practice?",
                "options": [
                    {"id": "a", "text": "The scheme becomes more secure as the adversary makes more queries"},
                    {"id": "b", "text": "The bound holds only for adversaries that make a single query"},
                    {"id": "c", "text": "Nothing, because constant factors never matter in cryptography"},
                    {"id": "d", "text": "The scheme may be up to q times weaker than the assumption, so parameters must allow about log₂ q extra bits"},
                ],
                "answerId": "d",
                "explanation": (
                    "A loose reduction transfers the assumption's strength with a loss. With q = 2³⁰ queries and "
                    "Adv_P ≤ 2⁻¹⁰⁰, the scheme is only guaranteed Adv_S ≤ 2⁻⁷⁰, so key sizes and usage limits must "
                    "be chosen with the loss in mind."
                ),
                "lessonId": "crypto-security-models-4",
            },
        },
    ],
    "formulas": [
        {
            "title": "Distinguishing advantage",
            "equation": "Adv(A) = 2·|Pr[b′ = b] − ½| = |Pr[b′ = 1 | b = 1] − Pr[b′ = 1 | b = 0]|",
            "symbols": "b: the challenger's uniformly random bit; b′: the adversary's guess; Adv: 0 for guessing, 1 for a perfect distinguisher",
            "assumptions": "b is uniform; some books define the advantage without the factor 2, so state the convention",
            "example": "150 wins in 200 trials: Pr[b′ = b] ≈ 0.75, so Adv ≈ 2·|0.75 − 0.5| = 0.5",
        },
        {
            "title": "Advantage estimate with a 95% interval",
            "equation": "p̂ = wins/trials,  SE = √(p̂(1 − p̂)/trials),  Pr[win] ∈ p̂ ± 1.96·SE,  Adv ≈ 2·|p̂ − ½|",
            "symbols": "p̂: observed win rate; SE: standard error; 1.96: the 95% normal quantile",
            "assumptions": "Independent trials and a normal approximation, which needs trials·p̂ and trials·(1 − p̂) of at least about 10",
            "example": "150 of 200: SE = √(0.75·0.25/200) ≈ 0.0306, Pr[win] in [0.69, 0.81], so Adv lies between 0.38 and 0.62",
        },
        {
            "title": "Randomized PRF encryption bound",
            "equation": "Adv_CPA(A) ≤ 2·Adv_PRF(B) + q²/2ⁿ⁺¹",
            "symbols": "q: number of encryptions; n: bit length of the random value r; B: the PRF distinguisher built from A",
            "assumptions": "Enc(k, m) = (r, F_k(r) ⊕ m) with a fresh uniform r per message; advantage convention 2·|Pr[win] − ½|",
            "example": "n = 128, q = 2³²: q²/2¹²⁹ = 2⁻⁶⁵; with n = 64 the same q gives 2⁶⁴/2⁶⁵ = ½",
        },
    ],
    "lab": {
        "tool": "security-games",
        "preset": {"game": "ind-cpa", "scheme": "deterministic", "adversary": "query-compare", "trials": 200, "seed": 7},
        "title": "Challengers, oracles and measured advantage",
        "brief": (
            "Play the IND-CPA and IND-CCA games many times against four schemes and three adversaries, read "
            "the transcripts, and watch the estimated advantage and its 95% interval separate broken schemes "
            "from secure ones."
        ),
    },
    "steps": [
        "Open the lab with the preset: **Game** ind-cpa, **Scheme** deterministic, **Adversary** query-compare, **Trials** 200 and **Seed** 7. Press **Run** and read the wins and the advantage estimate.",
        "Read the first transcripts: the adversary's oracle query on m₀ returns exactly the challenge ciphertext whenever b = 0.",
        "Change **Scheme** to randomized and press **Run**. The comparison no longer matches, the win rate falls to about one half and the 95% interval of the advantage estimate includes 0. Repeat with **Adversary** guess.",
        "Raise **Trials** to 2000, change **Seed** and press **Run** again: the 95% interval narrows and still includes 0.",
        "Switch **Game** to ind-cca, **Scheme** to ctr-no-mac and **Adversary** to bit-flip, then press **Run**: the adversary flips one ciphertext bit, asks the decryption oracle and wins every trial.",
        "Change **Scheme** to encrypt-then-mac and press **Run**: the decryption oracle rejects every modified ciphertext and the interval of the advantage estimate includes 0 again. Compare the transcripts and press **Explain**.",
    ],
    "expected": (
        "With the preset the query-compare adversary wins all 200 trials against the deterministic scheme, so "
        "the advantage estimate is 1. In the IND-CCA game the bit-flip adversary also wins every trial against "
        "ctr-no-mac. Against the randomized scheme, and against encrypt-then-mac in the IND-CCA game, the "
        "95% interval of the advantage estimate includes 0: no advantage is detected, which estimates but does "
        "not prove security."
    ),
    "challenge": {
        "task": (
            "Riverside Payroll Cooperative, a fictional organization, plans to encrypt fixed-size 16-byte "
            "salary records as Enc(k, m) = (r, AES-128_k(r) ⊕ m), with a fresh random 128-bit r for each record. "
            "Write a structured security argument for this construction: state the game, the assumption, the "
            "reduction and the concrete bound, then list what the argument does not cover and what the "
            "cooperative must add before deployment."
        ),
        "acceptance": [
            "The IND-CPA game is stated precisely: challenger, key, bit b, encryption oracle, equal-length challenge messages, winning condition and the advantage convention",
            "The assumption is explicit (AES-128 as a pseudorandom permutation, with the PRP/PRF switching term q²/2¹²⁹ added), and the reduction explains how B uses its own oracle to simulate the game for A",
            "The bound Adv_CPA ≤ 2·Adv_PRF + q²/2ⁿ⁺¹ is derived with game hops and evaluated for n = 128 and the cooperative's expected number of records",
            "A counterexample shows the construction is not IND-CCA secure: flipping a ciphertext bit flips the same bit of the decrypted record",
            "The limitations cover integrity (encrypt-then-MAC or AES-GCM), the randomness source for r, record length, key rotation, many users and side channels",
        ],
    },
    "practice": [
        {
            "id": "crypto-security-models-p1",
            "prompt": "A database encrypts each customer's country with AES in a deterministic mode under one key. What does an observer of the encrypted column learn?",
            "options": [
                {"id": "a", "text": "Nothing, because AES is a secure block cipher"},
                {"id": "b", "text": "Only the number of rows in the table"},
                {"id": "c", "text": "The AES key, after enough rows are collected"},
                {"id": "d", "text": "Which rows share a country, and from frequency counts probably which country is which"},
            ],
            "answerId": "d",
            "explanation": (
                "Deterministic encryption maps equal plaintexts to equal ciphertexts. Grouping rows by "
                "ciphertext and comparing group sizes with known population figures often reveals the values "
                "themselves; the key stays safe, but confidentiality is lost."
            ),
            "lessonId": "crypto-security-models-2",
        },
        {
            "id": "crypto-security-models-p2",
            "prompt": "From an IND-CPA secure cipher and a strongly unforgeable MAC with independent keys, which composition is IND-CCA secure for every such pair?",
            "options": [
                {"id": "a", "text": "Encrypt-then-MAC: MAC the ciphertext and verify the tag before decrypting"},
                {"id": "b", "text": "MAC-then-encrypt: MAC the plaintext, then encrypt the message together with the tag"},
                {"id": "c", "text": "Encrypt-and-MAC: encrypt the plaintext and send a MAC of the plaintext alongside"},
                {"id": "d", "text": "Encrypting the message twice with two different keys"},
            ],
            "answerId": "a",
            "explanation": (
                "Bellare and Namprempre showed that encrypt-then-MAC is generically IND-CCA secure: any change to "
                "the ciphertext fails verification before decryption. The other compositions can be secure for "
                "specific components but fail for some; encrypt-and-MAC even leaks equal plaintexts."
            ),
            "lessonId": "crypto-security-models-3",
        },
        {
            "id": "crypto-security-models-p3",
            "prompt": "After 2,000 trials an adversary has won 1,010 games. What is the best conclusion?",
            "options": [
                {"id": "a", "text": "It has a real advantage of 0.505"},
                {"id": "b", "text": "It has a proven advantage of 0.01"},
                {"id": "c", "text": "Its estimated advantage of 0.01 is within the noise: the 95% interval for Pr[win], about 0.483 to 0.527, contains ½"},
                {"id": "d", "text": "The scheme is broken, because the adversary won more than half of the games"},
            ],
            "answerId": "c",
            "explanation": (
                "p̂ = 0.505 and SE = √(0.505·0.495/2000) ≈ 0.011, so the interval 0.505 ± 0.022 includes ½. The "
                "data are consistent with guessing; a real advantage of 0.01 would need far more trials to "
                "detect."
            ),
            "lessonId": "crypto-security-models-1",
        },
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            {
                "id": "crypto-security-models-e1",
                "prompt": "In the IND-CPA game, why must the two challenge messages m₀ and m₁ have the same length?",
                "options": [
                    {"id": "a", "text": "Because AES can only encrypt 16-byte blocks"},
                    {"id": "b", "text": "Because encryption may reveal length, so different lengths would let any adversary win; hiding length is a separate goal"},
                    {"id": "c", "text": "Because equal lengths make the two ciphertexts identical"},
                    {"id": "d", "text": "Because the oracle refuses messages longer than the key"},
                ],
                "answerId": "b",
                "explanation": (
                    "Practical schemes produce ciphertexts whose length follows the plaintext's. The definition "
                    "excludes this unavoidable leak by requiring |m₀| = |m₁|; systems that must hide length pad "
                    "messages, and compression before encryption can break that."
                ),
                "lessonId": "crypto-security-models-2",
            },
            {
                "id": "crypto-security-models-e2",
                "prompt": "A server decrypts AES-CBC data and replies 'padding error' or 'MAC error' depending on which check fails. Which attack model does an attacker exploit?",
                "options": [
                    {"id": "a", "text": "A ciphertext-only attack"},
                    {"id": "b", "text": "A known-plaintext attack"},
                    {"id": "c", "text": "A related-key attack"},
                    {"id": "d", "text": "A chosen-ciphertext attack: the different replies make the server a padding oracle, a partial decryption oracle"},
                ],
                "answerId": "d",
                "explanation": (
                    "The attacker submits modified ciphertexts and learns from each reply whether the padding was "
                    "valid. Vaudenay's attack turns that one bit per query into the full plaintext, which is why "
                    "IND-CCA security and uniform errors matter."
                ),
                "lessonId": "crypto-security-models-3",
            },
            {
                "id": "crypto-security-models-e3",
                "prompt": "A proof shows that any adversary against scheme S yields an algorithm against AES as a PRP with half the advantage and almost the same running time. What does this justify?",
                "options": [
                    {"id": "a", "text": "If AES is a secure PRP, S is secure in the modeled game; attacks outside the model, such as side channels or nonce reuse, are not covered"},
                    {"id": "b", "text": "S is secure in every deployment"},
                    {"id": "c", "text": "S is twice as strong as AES"},
                    {"id": "d", "text": "AES is secure because S is secure"},
                ],
                "answerId": "a",
                "explanation": (
                    "A reduction transfers security from the assumption to the scheme within one model. It cannot "
                    "show that AES is secure, and it says nothing about behaviour the game does not model, such as "
                    "timing leaks or misuse."
                ),
                "lessonId": "crypto-security-models-4",
            },
            {
                "id": "crypto-security-models-e4",
                "prompt": "For Enc(k, m) = (r, F_k(r) ⊕ m) with q = 2³² encryptions under one key, why are 64-bit random values r unsuitable?",
                "options": [
                    {"id": "a", "text": "64-bit values cannot be stored next to the ciphertext"},
                    {"id": "b", "text": "The collision term q²/2ⁿ⁺¹ becomes 2⁶⁴/2⁶⁵ = ½, so the bound guarantees nothing"},
                    {"id": "c", "text": "The PRF advantage grows with the length of r"},
                    {"id": "d", "text": "64-bit values make decryption ambiguous"},
                ],
                "answerId": "b",
                "explanation": (
                    "By the birthday bound, 2³² random 64-bit values contain a repeat with probability of about "
                    "39%, and a repeated r reuses a pad: the XOR of the two ciphertexts equals the XOR of the "
                    "plaintexts. With 128-bit values the term is 2⁻⁶⁵."
                ),
                "lessonId": "crypto-security-models-4",
            },
            {
                "id": "crypto-security-models-e5",
                "prompt": "What happens when AES-GCM encrypts two different messages under the same key and the same nonce?",
                "options": [
                    {"id": "a", "text": "Nothing, because GCM authenticates every message"},
                    {"id": "b", "text": "The second encryption fails with an error"},
                    {"id": "c", "text": "The XOR of the two plaintexts leaks, and the attacker can recover the authentication subkey and forge tags"},
                    {"id": "d", "text": "Only the two tags become equal"},
                ],
                "answerId": "c",
                "explanation": (
                    "GCM encrypts with CTR mode, so a repeated nonce repeats the keystream. The two tags then give "
                    "equations in the GHASH subkey H that the attacker can solve, after which it can forge valid "
                    "tags; nonce uniqueness is a hard requirement."
                ),
                "lessonId": "crypto-security-models-2",
            },
        ],
    },
    "sources": [
        {"title": "Boneh and Shoup: A Graduate Course in Applied Cryptography", "url": "https://toc.cryptobook.us/"},
        {"title": "Katz and Lindell: Introduction to Modern Cryptography (book site)", "url": "https://www.cs.umd.edu/~jkatz/imc.html"},
        {"title": "Shoup: Sequences of Games, a Tool for Taming Complexity in Security Proofs (IACR ePrint 2004/332)",
         "url": "https://eprint.iacr.org/2004/332"},
        {"title": "Bellare and Namprempre: Authenticated Encryption, Relations among Notions and Analysis of the Generic Composition Paradigm (IACR ePrint 2000/025)",
         "url": "https://eprint.iacr.org/2000/025"},
        {"title": "NIST SP 800-38D: Galois/Counter Mode (GCM) and GMAC", "url": "https://csrc.nist.gov/pubs/sp/800/38/d/final"},
    ],
}

# ----------------------------------------------------------------------------------------------
# Course 19: Zero-Knowledge Proofs
# ----------------------------------------------------------------------------------------------
ZERO_KNOWLEDGE = {
    "id": "crypto-zero-knowledge",
    "version": 1,
    "order": 19,
    "level": "advanced",
    "category": "zero-knowledge",
    "title": "Zero-Knowledge Proofs",
    "summary": (
        "Prove knowledge of a secret without revealing it: interactive proofs, completeness, soundness "
        "and simulators, Schnorr's Sigma protocol with special soundness and the nonce-reuse attack, and "
        "non-interactive proofs via Fiat–Shamir."
    ),
    "difficulty": "Advanced",
    "minutes": 100,
    "prerequisites": ["crypto-protocols"],
    "objectives": [
        "Describe an interactive proof system and its completeness and soundness properties",
        "Explain zero knowledge through simulators and distinguish honest-verifier from full zero knowledge",
        "Run, verify and simulate Schnorr identification transcripts and extract the secret from a reused nonce",
        "Build a non-interactive proof with the Fiat–Shamir transform and bind it to its statement and context",
        "Compare SNARKs and STARKs by proof size, setup assumptions and quantum resistance without overstating them",
    ],
    "lessons": [
        {
            "id": "crypto-zero-knowledge-1",
            "title": "Interactive proof systems",
            "paragraphs": [
                "An interactive proof is a conversation between a prover and a verifier about a statement, such "
                "as 'I know x with y = gˣ mod p' or 'this graph has a 3-colouring'. The verifier is efficient "
                "and uses random coins; the prover holds a witness, the secret that makes the statement true. At "
                "the end the verifier accepts or rejects. Goldwasser, Micali and Rackoff introduced the model in "
                "1985 and asked a new question: how much does the verifier learn beyond the fact that the "
                "statement is true? In a zero-knowledge proof the answer is nothing. Interaction and randomness "
                "give power that a static proof lacks: unpredictable challenges force a cheating prover to "
                "commit before it knows what it will be asked.",

                "Two properties come first. Completeness: an honest prover with a valid witness convinces an "
                "honest verifier, for Schnorr's protocol with probability 1. Soundness: a prover without a "
                "witness, or with a false statement, convinces the verifier only with small probability, the "
                "soundness error. For a proof of knowledge, soundness is stated through an extractor: any prover "
                "that convinces the verifier often enough can be turned into an algorithm that outputs the "
                "witness. When soundness holds only against computationally bounded provers, the system is "
                "called an argument rather than a proof. Most practical succinct systems are arguments.",

                "Repetition shrinks the soundness error. In the one-bit version of Schnorr's protocol the prover "
                "sends t = gʳ, the verifier asks for either r (c = 0) or r + x (c = 1), and a cheater can prepare "
                "an answer for one challenge but not for both. It survives a round with probability ½ and k "
                "sequential rounds with probability 2⁻ᵏ: 20 rounds give about one in a million, 40 rounds about "
                "one in a trillion. A larger challenge space reaches the same error in fewer rounds, provided "
                "every challenge is smaller than the group order q. The example uses the teaching group p = 2039, "
                "q = 1019, g = 4, in which g generates the subgroup of prime order q.",
            ],
            "example": (
                "Teaching group: isPrime(2039) = true, isPrime(1019) = true, and 2039 = 2·1019 + 1\n"
                "g = 4 = 2²:  4^1019 mod 2039 = 1, so g has order q = 1019\n"
                "secret x = 567, public key y = 4^567 mod 2039 = 1073\n"
                "one-bit round, nonce r = 123:  commitment t = 4^123 mod 2039 = 572\n"
                "c = 0 → s = r = 123:       check 4^123 mod 2039 = 572 = t\n"
                "c = 1 → s = r + x = 690:   check 4^690 mod 2039 = 17 and t·y = 572 · 1073 = 613756 ≡ 17\n"
                "a cheater survives 20 one-bit rounds with probability 2⁻²⁰ = 1/1048576"
            ),
            "pitfall": (
                "Running too few rounds, or allowing challenges as large as q or larger. One one-bit round lets "
                "a cheater pass half the time, and two different challenges that are equal mod q break the "
                "soundness argument."
            ),
            "question": {
                "id": "crypto-zero-knowledge-1-q",
                "prompt": "In an interactive proof of knowledge, what does soundness guarantee?",
                "options": [
                    {"id": "a", "text": "A prover without the witness convinces the verifier only with small probability, and a prover that succeeds often enough can be turned into one that outputs the witness"},
                    {"id": "b", "text": "The verifier learns nothing except that the statement is true"},
                    {"id": "c", "text": "An honest prover always convinces an honest verifier"},
                    {"id": "d", "text": "The proof is short and quick to verify"},
                ],
                "answerId": "a",
                "explanation": (
                    "Soundness protects the verifier against cheating provers; for proofs of knowledge it is "
                    "phrased with an extractor. Completeness protects honest provers, and zero knowledge protects "
                    "the prover's secret from the verifier."
                ),
                "lessonId": "crypto-zero-knowledge-1",
            },
            "checks": [
                {"fn": "math.isPrime", "args": ["2039"], "expect": "true"},
                {"fn": "math.isPrime", "args": ["1019"], "expect": "true"},
                {"fn": "math.modPow", "args": ["4", "1019", "2039"], "expect": "1"},
                {"fn": "math.modPow", "args": ["4", "567", "2039"], "expect": "1073"},
                {"fn": "math.modPow", "args": ["4", "123", "2039"], "expect": "572"},
                {"fn": "math.modPow", "args": ["4", "690", "2039"], "expect": "17"},
                {"fn": "math.mod", "args": ["613756", "2039"], "expect": "17"},
            ],
        },
        {
            "id": "crypto-zero-knowledge-2",
            "title": "Completeness, soundness and zero knowledge",
            "paragraphs": [
                "Zero knowledge is defined with a simulator. A proof is zero knowledge if for every verifier "
                "there is an efficient algorithm, the simulator, that produces transcripts with the same "
                "distribution as real conversations using only the statement, without the witness. If the "
                "verifier could have produced its view alone, the conversation taught it nothing beyond the "
                "truth of the statement. Perfect zero knowledge asks for identical distributions, statistical "
                "zero knowledge for distributions that differ negligibly, and computational zero knowledge for "
                "distributions that no efficient algorithm can tell apart.",

                "For Schnorr's protocol the simulator runs backwards. It picks the challenge c and the response "
                "s first, uniformly from 0 … q − 1, and then sets t = gˢ·y⁻ᶜ mod p. The triple (t, c, s) "
                "satisfies gˢ = t·yᶜ by construction, and its distribution equals that of honest transcripts: in "
                "both, c and s are uniform and t is determined by them. The simulator never touches x. The same "
                "construction shows why a recorded transcript convinces no third party: anyone could have made "
                "it, so it proves nothing to someone who did not choose the challenge.",

                "Schnorr's protocol with large challenges is honest-verifier zero knowledge (HVZK): the "
                "simulation works when the verifier picks c at random, independently of t. A malicious verifier "
                "that computes c from t defeats this simple simulator, and no efficient simulator is known for "
                "large challenge spaces. With one-bit challenges a rewinding simulator works against any "
                "verifier: it guesses the challenge, prepares t for that guess, and restarts when the verifier "
                "asks the other one, which costs two attempts per round on average. Practical systems usually "
                "make the protocol non-interactive with Fiat–Shamir, where a hash computes the challenge and the "
                "HVZK property is what matters.",
            ],
            "example": (
                "Simulator for y = 1073 without x: choose c = 5 and s = 100 first\n"
                "4^100 mod 2039 = 1153,  1073^5 mod 2039 = 284,  284⁻¹ mod 2039 = 1759\n"
                "t = 1153 · 1759 = 2028127 ≡ 1361 (mod 2039)\n"
                "verify: g^s = 1153 and t·y^c = 1361 · 284 = 386524 ≡ 1153 (mod 2039)   → accepted\n"
                "(t, c, s) = (1361, 5, 100) looks exactly like an honest transcript, yet nobody used x"
            ),
            "pitfall": (
                "Treating honest-verifier zero knowledge as full zero knowledge. HVZK says nothing about a "
                "verifier that chooses its challenge after seeing t; protocols that need more must commit to "
                "the challenge or use many one-bit rounds."
            ),
            "question": {
                "id": "crypto-zero-knowledge-2-q",
                "prompt": "What does the existence of a simulator show in a zero-knowledge proof?",
                "options": [
                    {"id": "a", "text": "That a cheating prover can be turned into one that outputs the witness"},
                    {"id": "b", "text": "That the verifier can compute the witness after enough rounds"},
                    {"id": "c", "text": "That transcripts with the same distribution can be made without the witness, so the verifier's view teaches it nothing it could not compute alone"},
                    {"id": "d", "text": "That the protocol stays secure against quantum computers"},
                ],
                "answerId": "c",
                "explanation": (
                    "If an efficient algorithm without the secret can reproduce everything the verifier sees, "
                    "the verifier gains no knowledge from the interaction. Turning a prover into a witness "
                    "producer is the extractor, which belongs to soundness."
                ),
                "lessonId": "crypto-zero-knowledge-2",
            },
            "checks": [
                {"fn": "math.modPow", "args": ["4", "100", "2039"], "expect": "1153"},
                {"fn": "math.modPow", "args": ["1073", "5", "2039"], "expect": "284"},
                {"fn": "math.modInverse", "args": ["284", "2039"], "expect": "1759"},
                {"fn": "math.mod", "args": ["2028127", "2039"], "expect": "1361"},
                {"fn": "math.mod", "args": ["386524", "2039"], "expect": "1153"},
            ],
        },
        {
            "id": "crypto-zero-knowledge-3",
            "title": "Sigma protocols and Schnorr identification",
            "paragraphs": [
                "A Sigma protocol has three moves: commitment, challenge, response. In Schnorr identification "
                "the prover, holding x with y = gˣ mod p, picks a fresh random nonce r in 1 … q − 1 and sends "
                "t = gʳ mod p. The verifier replies with a random challenge c in 0 … q − 1 or a smaller range. "
                "The prover returns s = r + c·x mod q, and the verifier accepts if gˢ ≡ t·yᶜ (mod p). "
                "Completeness is algebra: gʳ⁺ᶜˣ = gʳ·(gˣ)ᶜ. The verifier must also check that y and t lie in the "
                "subgroup of order q and that s is in 0 … q − 1. Otherwise a prover can pass with a 'public key' "
                "that has no discrete logarithm to base g, such as p − y whenever c is even.",

                "Special soundness makes the protocol a proof of knowledge. Two accepting transcripts with the "
                "same commitment and different challenges, (t, c₁, s₁) and (t, c₂, s₂), give gˢ¹⁻ˢ² = yᶜ¹⁻ᶜ², so "
                "x = (s₁ − s₂)·(c₁ − c₂)⁻¹ mod q. The extractor in the soundness proof obtains such a pair by "
                "rewinding a successful prover to just after its commitment and asking a second challenge. "
                "Special soundness and honest-verifier zero knowledge together define a Sigma protocol, the "
                "building block of many larger proofs, including OR-proofs that show knowledge of one of "
                "several secrets without revealing which one.",

                "The extractor is also an attack. A prover that reuses its nonce r for two different challenges "
                "hands the verifier both transcripts, and the verifier computes x. A predictable or biased nonce "
                "is nearly as bad: lattice techniques recover keys from a few known nonce bits across many "
                "signatures. The nonce must be fresh, secret and uniform, or derived deterministically from the "
                "secret and the message, as EdDSA does. Toy sizes add another weakness: with q = 1019 an attacker "
                "simply tries all 1019 secrets. Real deployments use groups with a prime order of about 256 "
                "bits, usually elliptic curves such as the one behind Ed25519.",
            ],
            "example": (
                "y = 1073, nonce r = 345:  t = 4^345 mod 2039 = 921\n"
                "challenge c₁ = 17:  s₁ = 345 + 17·567 = 9984 ≡ 813 (mod 1019)\n"
                "verify: 4^813 mod 2039 = 1568;  1073^17 mod 2039 = 750;  921 · 750 = 690750 ≡ 1568   → accepted\n"
                "nonce reused with c₂ = 300:  s₂ = 345 + 300·567 = 170445 ≡ 272 (mod 1019)\n"
                "extract: s₁ − s₂ = 541,  c₁ − c₂ = −283 ≡ 736,  736⁻¹ mod 1019 = 18\n"
                "x = 541 · 18 = 9738 ≡ 567 (mod 1019), the prover's secret"
            ),
            "pitfall": (
                "Reusing or biasing the commitment nonce. Two responses to one commitment reveal x through the "
                "extractor formula; draw r from a CSPRNG for every run, or derive it deterministically from the "
                "secret and the message."
            ),
            "question": {
                "id": "crypto-zero-knowledge-3-q",
                "prompt": "A prover reuses the same commitment t, and so the same nonce r, for two different challenges. What can the verifier compute?",
                "options": [
                    {"id": "a", "text": "Nothing, because each response is masked by r"},
                    {"id": "b", "text": "The secret x = (s₁ − s₂)·(c₁ − c₂)⁻¹ mod q"},
                    {"id": "c", "text": "Only the nonce r, which is harmless after the session"},
                    {"id": "d", "text": "A new public key for the prover"},
                ],
                "answerId": "b",
                "explanation": (
                    "s₁ − s₂ = (c₁ − c₂)·x mod q because the r terms cancel. Dividing by c₁ − c₂, which is "
                    "invertible when the challenges differ mod q, gives x. This is the special-soundness "
                    "extractor used as an attack."
                ),
                "lessonId": "crypto-zero-knowledge-3",
            },
            "checks": [
                {"fn": "math.modPow", "args": ["4", "345", "2039"], "expect": "921"},
                {"fn": "math.mod", "args": ["9984", "1019"], "expect": "813"},
                {"fn": "math.modPow", "args": ["4", "813", "2039"], "expect": "1568"},
                {"fn": "math.modPow", "args": ["1073", "17", "2039"], "expect": "750"},
                {"fn": "math.mod", "args": ["690750", "2039"], "expect": "1568"},
                {"fn": "math.mod", "args": ["170445", "1019"], "expect": "272"},
                {"fn": "math.modInverse", "args": ["736", "1019"], "expect": "18"},
                {"fn": "math.mod", "args": ["9738", "1019"], "expect": "567"},
            ],
        },
        {
            "id": "crypto-zero-knowledge-4",
            "title": "Non-interactive proofs: Fiat–Shamir, SNARKs and STARKs",
            "paragraphs": [
                "Interaction is inconvenient: an interactive proof cannot be stored, forwarded or checked by "
                "many verifiers. The Fiat–Shamir transform (1986) removes it by replacing the verifier's random "
                "challenge with a hash of everything the verifier would have seen: c = H(statement ‖ commitment "
                "‖ context) mod q. RFC 8235 specifies the result for Schnorr: the proof is (t, s), and anyone can "
                "recompute c and check gˢ = t·yᶜ. Security is argued in the random-oracle model, which treats H "
                "as a truly random function. Schnorr signatures, and EdDSA after them, are this construction with "
                "the message placed inside the hash.",

                "What goes into the hash matters. The weak form hashes only the commitment t. The proof is then "
                "not bound to the statement or the session, can be replayed elsewhere and, if the statement is "
                "chosen after the commitment, can be produced without the witness the protocol intends. "
                "Bernhard, Pereira and Warinschi (2012) showed how this broke the verifiability of a deployed "
                "voting system, and similar flaws were found in several open-source proof libraries in 2022. The "
                "strong form hashes the group description, the generator, the public key, the commitment and a "
                "context such as a user or session identifier; RFC 8235 includes the prover's identity for this "
                "reason.",

                "General-purpose systems prove statements about arbitrary computations, written as arithmetic "
                "circuits or execution traces. A SNARK (succinct non-interactive argument of knowledge) has short "
                "proofs and fast verification; many pairing-based SNARKs need a trusted setup whose secret "
                "randomness must be destroyed, and they are not post-quantum. STARKs use only hash functions, "
                "need no trusted setup and are believed to resist quantum attacks, but their proofs are much "
                "larger. Both are arguments, sound only against bounded provers, and both are complex: real "
                "failures mostly come from bugs in circuits and transcripts, not from the mathematics. The "
                "ZKProof community publishes a reference document, and NIST's threshold call (IR 8214C) includes "
                "zero-knowledge proofs in its scope.",
            ],
            "example": (
                "Fiat–Shamir proof for y = 1073 with nonce r = 777:  t = 4^777 mod 2039 = 1590\n"
                "hashed text: schnorr-nizk|p=2039|q=1019|g=4|y=1073|t=1590|id=alice\n"
                "SHA-256 = 508cec75fa58a5f92def1716c9ae4c6463226bfebb6ce4e1dc1a264945b5eea1\n"
                "as an integer: 36434018468546428231988580176020328165226817822999745776742085505569961406113\n"
                "c = that integer mod 1019 = 839\n"
                "s = 777 + 839·567 = 476490 ≡ 617 (mod 1019);  proof (t, s) = (1590, 617)\n"
                "verify: 4^617 mod 2039 = 873;  1073^839 mod 2039 = 543;  1590 · 543 = 863370 ≡ 873   → accepted\n"
                "with id=bob the hash gives c = 968, so the same proof is rejected"
            ),
            "pitfall": (
                "Hashing only the commitment (weak Fiat–Shamir). Bind the challenge to the full statement and a "
                "context, or a proof can be replayed in another session or forged for a statement chosen after "
                "the commitment."
            ),
            "question": {
                "id": "crypto-zero-knowledge-4-q",
                "prompt": "In the Fiat–Shamir transform of Schnorr's protocol, what should the challenge hash include?",
                "options": [
                    {"id": "a", "text": "Only the commitment t, because it already depends on the secret"},
                    {"id": "b", "text": "Only the response s"},
                    {"id": "c", "text": "The secret x, so that the challenge cannot be predicted"},
                    {"id": "d", "text": "The group, the generator, the public key, the commitment and a context such as a user or session identifier"},
                ],
                "answerId": "d",
                "explanation": (
                    "Hashing the whole statement and the context binds the proof to what it claims and where it "
                    "is used. Hashing only t allows replay and, in some protocols, forgery; s cannot be hashed "
                    "because it depends on c, and x must never be part of a public computation."
                ),
                "lessonId": "crypto-zero-knowledge-4",
            },
            "checks": [
                {"fn": "math.modPow", "args": ["4", "777", "2039"], "expect": "1590"},
                {"fn": "hash.sha256", "args": ["schnorr-nizk|p=2039|q=1019|g=4|y=1073|t=1590|id=alice"],
                 "expect": "508cec75fa58a5f92def1716c9ae4c6463226bfebb6ce4e1dc1a264945b5eea1"},
                {"fn": "math.mod", "args": ["36434018468546428231988580176020328165226817822999745776742085505569961406113", "1019"],
                 "expect": "839"},
                {"fn": "math.mod", "args": ["476490", "1019"], "expect": "617"},
                {"fn": "math.modPow", "args": ["4", "617", "2039"], "expect": "873"},
                {"fn": "math.modPow", "args": ["1073", "839", "2039"], "expect": "543"},
                {"fn": "math.mod", "args": ["863370", "2039"], "expect": "873"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Schnorr verification",
            "equation": "t = gʳ mod p,  s = r + c·x mod q,  accept if gˢ ≡ t·yᶜ (mod p)",
            "symbols": "x: secret; y = gˣ: public key; r: fresh nonce; t: commitment; c: challenge; s: response",
            "assumptions": "g has prime order q in Z_p*; y and t are checked to lie in that subgroup; 0 ≤ c, s < q",
            "example": "x = 567, r = 345, c = 17: t = 921, s = 813; 4^813 ≡ 1568 and 921·1073^17 ≡ 921·750 ≡ 1568 (mod 2039)",
        },
        {
            "title": "Special-soundness extractor",
            "equation": "x = (s₁ − s₂)·(c₁ − c₂)⁻¹ mod q",
            "symbols": "(t, c₁, s₁), (t, c₂, s₂): two accepting transcripts with the same commitment t",
            "assumptions": "c₁ ≢ c₂ (mod q), so c₁ − c₂ is invertible modulo the prime q",
            "example": "(921, 17, 813) and (921, 300, 272): 541·736⁻¹ = 541·18 = 9738 ≡ 567 (mod 1019)",
        },
        {
            "title": "Soundness error of repeated rounds",
            "equation": "Pr[cheater accepted] ≤ 2^(−bits·rounds)",
            "symbols": "bits: challenge length per round; rounds: number of sequential rounds",
            "assumptions": "Challenges uniform in 0 … 2^bits − 1 with 2^bits ≤ q; the cheater has no witness",
            "example": "1-bit challenges, 10 rounds: 2⁻¹⁰ = 1/1024 ≈ 0.00098; 8-bit challenges, 10 rounds: 2⁻⁸⁰",
        },
    ],
    "lab": {
        "tool": "zero-knowledge",
        "preset": {"p": "2039", "q": "1019", "g": "4", "x": "567", "rounds": 10, "challengeBits": 1,
                   "prover": "honest", "reuseNonce": False, "seed": 3},
        "title": "Schnorr identification: prove, cheat, simulate and extract",
        "brief": (
            "Run Schnorr's identification protocol in the teaching group p = 2039, q = 1019, g = 4: verify "
            "honest rounds, measure how often a cheating prover survives, compare simulated transcripts with "
            "real ones and extract the secret from a reused nonce."
        ),
    },
    "steps": [
        "Open the lab with the preset: **Prime p** 2039, **Subgroup order q** 1019, **Generator g** 4, **Secret x** 567, **Rounds** 10, **Challenge bits** 1 and **Prover** honest. Press **Run**: the public key is y = 1073 and every round verifies.",
        "Press **Step** to follow one round: the prover commits to t = gʳ, the verifier sends c, the prover answers s = r + c·x mod q, and the verifier checks gˢ = t·yᶜ.",
        "Set **Prover** to cheating and press **Run**. The cheater survives a round only when it guessed the challenge in advance; read its success probability for all 10 rounds, 2⁻¹⁰.",
        "Raise **Challenge bits** to 8 and press **Run** again: each round now gives a cheater a 1/256 chance, so 10 rounds give 2⁻⁸⁰.",
        "Compare the simulated transcripts, which the tool makes without x, with the honest ones: both verify, and nothing distinguishes them.",
        "Set **Prover** back to honest, keep **Challenge bits** at 8 and turn on **Reuse the commitment nonce**. When two rounds share t but their challenges differ, the tool extracts x = 567 from the two responses.",
    ],
    "expected": (
        "With the preset the public key is y = 4^567 mod 2039 = 1073 and all 10 honest rounds verify. A "
        "cheating prover passes all 10 one-bit rounds with probability 2⁻¹⁰ ≈ 0.00098, simulated transcripts "
        "verify without the secret, and with a reused nonce and two different challenges the tool recovers "
        "x = 567."
    ),
    "challenge": {
        "task": (
            "The Lumen Science Museum, a fictional organization, wants an exhibit that shows visitors how a "
            "badge can prove it knows a secret key without revealing it. Build an educational "
            "proof-of-knowledge demonstration with Schnorr's protocol in the teaching group p = 2039, q = 1019, "
            "g = 4, with an interactive mode and a Fiat–Shamir mode, and explain why this toy group gives no "
            "real security."
        ),
        "acceptance": [
            "Honest runs always verify, and a cheating prover's measured success rate over many runs matches 2^(−bits·rounds)",
            "A simulator produces transcripts without the secret that pass verification, and the exhibit explains why this means the verifier learns nothing",
            "The verifier checks that y and t lie in the subgroup of order q and that s is in 0 … q − 1, and it rejects p − y as a public key",
            "The Fiat–Shamir mode hashes the group, g, y, t and a context string with SHA-256, and a proof replayed under another context is rejected",
            "A nonce-reuse self-test recovers the secret behind y′ = 98 from the transcripts (t, c, s) = (1062, 3, 645) and (1062, 10, 208)",
            "The write-up states that real deployments need a group of about 256-bit prime order, such as an elliptic curve, and fresh or deterministic nonces",
        ],
        "check": {"type": "number", "answer": "811", "normalize": "trim",
                  "hint": "Enter the secret x′ that the two transcripts for y′ = 98 reveal."},
    },
    "practice": [
        {
            "id": "crypto-zero-knowledge-p1",
            "prompt": "A cheating prover in the one-bit Schnorr protocol guesses every challenge in advance. What is its chance of passing 20 rounds?",
            "options": [
                {"id": "a", "text": "1/20"},
                {"id": "b", "text": "1/40"},
                {"id": "c", "text": "2⁻²⁰, about one in a million"},
                {"id": "d", "text": "Zero, because it does not know x"},
            ],
            "answerId": "c",
            "explanation": (
                "Each round it can prepare for only one of the two challenges, so it survives with probability "
                "½ per round. Independent rounds multiply: (½)²⁰ = 1/1048576. The probability is small but not "
                "zero, which is why the number of rounds sets the soundness error."
            ),
            "lessonId": "crypto-zero-knowledge-1",
        },
        {
            "id": "crypto-zero-knowledge-p2",
            "prompt": "Schnorr identification with 256-bit challenges is called honest-verifier zero knowledge. Why only honest-verifier?",
            "options": [
                {"id": "a", "text": "The simple simulator works only when c is random and independent of t; for a verifier that computes c from t, no efficient simulator is known"},
                {"id": "b", "text": "An honest verifier never learns the public key"},
                {"id": "c", "text": "A dishonest verifier can always compute x from one transcript"},
                {"id": "d", "text": "Large challenges make the protocol unsound"},
            ],
            "answerId": "a",
            "explanation": (
                "The backwards simulator picks c before t, which matches an honest verifier. A malicious "
                "verifier choosing c = H(t), for instance, cannot be simulated this way. This does not leak x, "
                "but the full zero-knowledge guarantee is not proven."
            ),
            "lessonId": "crypto-zero-knowledge-2",
        },
        {
            "id": "crypto-zero-knowledge-p3",
            "prompt": "Which statement about SNARKs and STARKs is accurate?",
            "options": [
                {"id": "a", "text": "Both are perfectly sound against provers with unlimited computing power"},
                {"id": "b", "text": "SNARKs never need any setup and are post-quantum"},
                {"id": "c", "text": "STARKs have the smallest proofs of all practical systems"},
                {"id": "d", "text": "STARKs rely on hash functions and need no trusted setup but have larger proofs; many pairing-based SNARKs have very short proofs but need a trusted setup"},
            ],
            "answerId": "d",
            "explanation": (
                "The two families trade proof size against setup and assumptions. Both are arguments, sound "
                "only against bounded provers. Pairing-based SNARKs are not post-quantum, while hash-based "
                "STARKs are believed to resist quantum attacks."
            ),
            "lessonId": "crypto-zero-knowledge-4",
        },
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            {
                "id": "crypto-zero-knowledge-e1",
                "prompt": "What is special soundness in a Sigma protocol?",
                "options": [
                    {"id": "a", "text": "The verifier always accepts an honest prover"},
                    {"id": "b", "text": "From two accepting transcripts with the same commitment and different challenges, an efficient extractor computes the witness"},
                    {"id": "c", "text": "The protocol has exactly three messages"},
                    {"id": "d", "text": "The challenge is chosen by a hash function"},
                ],
                "answerId": "b",
                "explanation": (
                    "Special soundness is the algebraic core of the knowledge proof: a prover able to answer two "
                    "challenges for one commitment must know x, because x follows from the two answers. The "
                    "rewinding extractor turns this into the soundness guarantee."
                ),
                "lessonId": "crypto-zero-knowledge-3",
            },
            {
                "id": "crypto-zero-knowledge-e2",
                "prompt": "Why must a Schnorr verifier check that y and t lie in the subgroup of order q?",
                "options": [
                    {"id": "a", "text": "Otherwise a prover can pass rounds for a 'public key' that has no discrete logarithm to base g, such as p − y, whenever the challenge is even"},
                    {"id": "b", "text": "Because values outside the subgroup cannot be sent over a network"},
                    {"id": "c", "text": "To make verification faster"},
                    {"id": "d", "text": "Because the simulator needs it to produce transcripts"},
                ],
                "answerId": "a",
                "explanation": (
                    "p − y = −y has order 2q. For even c, (−y)ᶜ = yᶜ, so a transcript for y also verifies for −y, "
                    "although no x satisfies gˣ = −y. The membership check restores soundness for the claimed "
                    "statement."
                ),
                "lessonId": "crypto-zero-knowledge-3",
            },
            {
                "id": "crypto-zero-knowledge-e3",
                "prompt": "A developer computes the Fiat–Shamir challenge as c = H(t), hashing only the commitment. What is the risk?",
                "options": [
                    {"id": "a", "text": "None, because t already depends on the secret nonce"},
                    {"id": "b", "text": "The proof becomes larger"},
                    {"id": "c", "text": "The proof is not bound to its statement or context, so it can be replayed elsewhere and, if the statement is chosen after t, produced without the intended witness"},
                    {"id": "d", "text": "The verifier learns x"},
                ],
                "answerId": "c",
                "explanation": (
                    "Weak Fiat–Shamir leaves the statement and context out of the hash. Attacks on deployed "
                    "voting and proof systems used exactly this gap; the fix is to hash the full statement, the "
                    "commitment and a context string."
                ),
                "lessonId": "crypto-zero-knowledge-4",
            },
            {
                "id": "crypto-zero-knowledge-e4",
                "prompt": "What does completeness require of a proof system?",
                "options": [
                    {"id": "a", "text": "That every cheating prover is caught"},
                    {"id": "b", "text": "That the verifier learns nothing about the witness"},
                    {"id": "c", "text": "That the proof is non-interactive"},
                    {"id": "d", "text": "That an honest prover with a valid witness convinces an honest verifier"},
                ],
                "answerId": "d",
                "explanation": (
                    "Completeness protects the honest prover: following the protocol with a correct witness "
                    "leads to acceptance, with probability 1 in Schnorr's protocol. Catching cheaters is "
                    "soundness, and hiding the witness is zero knowledge."
                ),
                "lessonId": "crypto-zero-knowledge-1",
            },
            {
                "id": "crypto-zero-knowledge-e5",
                "prompt": "Why does the teaching group p = 2039, q = 1019 give no real security?",
                "options": [
                    {"id": "a", "text": "Because 2039 is not prime"},
                    {"id": "b", "text": "Because there are only 1019 possible secrets, so y = gˣ is inverted by trying them all; real systems use groups of about 256-bit prime order"},
                    {"id": "c", "text": "Because g = 4 is even"},
                    {"id": "d", "text": "Because Schnorr's protocol is insecure in every group"},
                ],
                "answerId": "b",
                "explanation": (
                    "The protocol is sound and zero knowledge in any group, but secrecy of x rests on the "
                    "discrete logarithm problem. With q = 1019 a loop over all exponents finds x instantly; "
                    "groups of about 2²⁵⁶ elements make that infeasible."
                ),
                "lessonId": "crypto-zero-knowledge-3",
            },
        ],
    },
    "sources": [
        {"title": "RFC 8235: Schnorr Non-interactive Zero-Knowledge Proof", "url": "https://www.rfc-editor.org/rfc/rfc8235"},
        {"title": "Boneh and Shoup: A Graduate Course in Applied Cryptography (Sigma protocols)", "url": "https://toc.cryptobook.us/"},
        {"title": "ZKProof Community Reference", "url": "https://docs.zkproof.org/reference"},
        {"title": "Bernhard, Pereira and Warinschi: How not to Prove Yourself, Pitfalls of the Fiat-Shamir Heuristic (IACR ePrint 2016/771)",
         "url": "https://eprint.iacr.org/2016/771"},
        {"title": "RFC 8032: Edwards-Curve Digital Signature Algorithm (EdDSA)", "url": "https://www.rfc-editor.org/rfc/rfc8032"},
    ],
}

# ----------------------------------------------------------------------------------------------
# Course 20: Secret Sharing and Threshold Cryptography
# ----------------------------------------------------------------------------------------------
SECRET_SHARING = {
    "id": "crypto-secret-sharing",
    "version": 1,
    "order": 20,
    "level": "advanced",
    "category": "threshold",
    "title": "Secret Sharing and Threshold Cryptography",
    "summary": (
        "Split a secret so that any k of n custodians can rebuild it and fewer learn nothing: Shamir's "
        "scheme, Lagrange interpolation over a prime field, information-theoretic security, verifiable "
        "sharing and threshold signatures."
    ),
    "difficulty": "Advanced",
    "minutes": 95,
    "prerequisites": ["crypto-number-theory"],
    "objectives": [
        "Split a secret with Shamir's scheme over a prime field and choose a threshold k and share count n",
        "Reconstruct a secret by Lagrange interpolation with modular inverses",
        "Explain why k − 1 shares reveal nothing and what information-theoretic security does not cover",
        "Verify shares with Feldman commitments and describe threshold signatures, distributed key generation and NIST's threshold call",
    ],
    "lessons": [
        {
            "id": "crypto-secret-sharing-1",
            "title": "Shamir's secret sharing",
            "paragraphs": [
                "Secret sharing splits a secret s into n shares so that any k of them recover s and any k − 1 "
                "reveal nothing about it. Shamir's 1979 scheme does this with polynomials over a prime field "
                "F_p, where p is larger than both the secret and n. The dealer picks random coefficients a₁ … "
                "a_{k−1} in F_p and forms f(x) = s + a₁x + … + a_{k−1}x^{k−1} mod p, so that f(0) = s. Share i "
                "is the point (i, f(i)) for i = 1 … n. A polynomial of degree k − 1 is fixed by k points, which "
                "is why k shares are enough.",

                "The coefficients carry the security. They must be uniformly random field elements from a "
                "cryptographically secure generator and must never be reused for another secret. A share at "
                "x = 0 would be the secret itself, so indices start at 1, and they must all differ. Each share "
                "is as large as the secret, so splitting a 256-bit key needs a prime above 2²⁵⁶; some libraries "
                "instead share every byte separately over the field GF(2⁸). Shares should record their index "
                "and the threshold, and should reach custodians over separate, authenticated channels.",

                "Shamir's scheme is used wherever no single person or machine should hold a key alone: "
                "unsealing a key store at start-up, recovering backup keys, or splitting the root key of a "
                "certificate authority between several officers. It protects the key at rest, not in use: "
                "whoever combines the shares sees the secret. That limitation motivates verifiable sharing and "
                "threshold cryptography in lesson 4. The arithmetic is simple, but production systems should "
                "use a reviewed library, because mistakes in randomness, indices or field arithmetic break the "
                "scheme without any visible error.",
            ],
            "example": (
                "prime p = 7919 (isPrime → true), secret s = 1234, threshold k = 3, n = 5 shares\n"
                "coefficients (random in practice, fixed here): a₁ = 166, a₂ = 94\n"
                "f(x) = 1234 + 166x + 94x² mod 7919\n"
                "f(1) = 1234 + 166 + 94   = 1494\n"
                "f(2) = 1234 + 332 + 376  = 1942\n"
                "f(3) = 1234 + 498 + 846  = 2578\n"
                "f(4) = 1234 + 664 + 1504 = 3402\n"
                "f(5) = 1234 + 830 + 2350 = 4414\n"
                "shares: (1, 1494), (2, 1942), (3, 2578), (4, 3402), (5, 4414); f(0) = 1234 is never handed out"
            ),
            "pitfall": (
                "Drawing coefficients from a weak random generator or reusing them. Predictable coefficients let "
                "an attacker with fewer than k shares reconstruct the polynomial, and with it the secret."
            ),
            "question": {
                "id": "crypto-secret-sharing-1-q",
                "prompt": "In Shamir's scheme with threshold k, why does the dealer use a polynomial of degree k − 1?",
                "options": [
                    {"id": "a", "text": "Because higher-degree polynomials cannot be evaluated modulo a prime"},
                    {"id": "b", "text": "Because k points determine a polynomial of degree k − 1 uniquely, while k − 1 points leave every constant term possible"},
                    {"id": "c", "text": "Because the degree must equal the number of shares n"},
                    {"id": "d", "text": "Because a polynomial of degree k − 1 makes the shares shorter than the secret"},
                ],
                "answerId": "b",
                "explanation": (
                    "Interpolation needs exactly k points for degree k − 1, which gives the recovery property. "
                    "With one point fewer, every value of f(0) is consistent with the shares, which gives the "
                    "secrecy property; shares are as long as the secret, not shorter."
                ),
                "lessonId": "crypto-secret-sharing-1",
            },
            "checks": [
                {"fn": "math.isPrime", "args": ["7919"], "expect": "true"},
            ],
        },
        {
            "id": "crypto-secret-sharing-2",
            "title": "Polynomial interpolation over a prime field",
            "paragraphs": [
                "Reconstruction finds f(0) from k points by Lagrange interpolation. For shares (x₁, y₁) … "
                "(x_k, y_k) the secret is s = Σ y_j·ℓ_j(0) mod p, with weights ℓ_j(0) = Π_{m≠j} "
                "x_m·(x_m − x_j)⁻¹ mod p. Each weight depends only on the x-coordinates of the shares in use, so "
                "it can be computed before any y-value is known. Every division is a multiplication by a modular "
                "inverse, which exists because p is prime and the x-values are distinct and non-zero.",

                "With shares 1, 3 and 5 the weights are the fractions 15/8, −5/4 and 3/8. Over F₇₉₁₉ they become "
                "15·8⁻¹ = 6931, −5·4⁻¹ = 5938 and 3·8⁻¹ = 2970. Multiplying each y-value by its weight and adding "
                "gives 1234. Any three shares give the same result, and with all five the extra points lie on the "
                "same parabola. Interpolating over the integers or the rationals instead of F_p is a known "
                "mistake: without the modulus, shares leak information about the size and divisibility of the "
                "secret.",

                "Interpolation detects nothing by itself. Any k shares fit some polynomial of degree k − 1, so a "
                "single wrong share silently produces a wrong secret. With more than k shares the combiner can "
                "check that all of them lie on one polynomial, and Reed–Solomon decoding can even correct up to "
                "⌊(n − k)/2⌋ bad shares out of n. Practical systems prefer to catch bad shares before "
                "combining, with commitments (lesson 4) or with an authenticated hash of the secret.",
            ],
            "example": (
                "shares (1, 1494), (3, 2578), (5, 4414) over F₇₉₁₉\n"
                "weights as fractions: ℓ₁ = 3·5/((3−1)(5−1)) = 15/8,  ℓ₃ = 1·5/((1−3)(5−3)) = −5/4,  ℓ₅ = 1·3/((1−5)(3−5)) = 3/8\n"
                "8⁻¹ mod 7919 = 990:  ℓ₁ = 15 · 990 = 14850 ≡ 6931;  ℓ₅ = 3 · 990 = 2970\n"
                "4⁻¹ mod 7919 = 1980:  5 · 1980 = 9900 ≡ 1981, so ℓ₃ = −1981 ≡ 5938\n"
                "1494 · 6931 = 10354914 ≡ 4781;  2578 · 5938 = 15308164 ≡ 737;  4414 · 2970 = 13109580 ≡ 3635\n"
                "4781 + 737 + 3635 = 9153 ≡ 1234 (mod 7919), the secret"
            ),
            "pitfall": (
                "Trusting an interpolated value without checking it. Any k shares fit some polynomial, so one "
                "corrupted share yields a wrong secret with no error; verify the result against a commitment or an "
                "authenticated hash."
            ),
            "question": {
                "id": "crypto-secret-sharing-2-q",
                "prompt": "Why is Lagrange interpolation for Shamir's scheme done modulo the prime p and not with ordinary fractions?",
                "options": [
                    {"id": "a", "text": "Because ordinary fractions are slower but give the same security"},
                    {"id": "b", "text": "Because the weights are always integers, so no division is needed"},
                    {"id": "c", "text": "Because interpolation over the integers needs more shares"},
                    {"id": "d", "text": "Because shares and coefficients are field elements: weights such as 15/8 become 15·8⁻¹ mod p, and dropping the modulus leaks information about the secret"},
                ],
                "answerId": "d",
                "explanation": (
                    "The secrecy argument holds only in a finite field, where every candidate secret is equally "
                    "likely. Integer shares reveal size and divisibility information, and the weights 15/8, −5/4 "
                    "and 3/8 must be turned into field elements with modular inverses."
                ),
                "lessonId": "crypto-secret-sharing-2",
            },
            "checks": [
                {"fn": "math.modInverse", "args": ["8", "7919"], "expect": "990"},
                {"fn": "math.mod", "args": ["14850", "7919"], "expect": "6931"},
                {"fn": "math.modInverse", "args": ["4", "7919"], "expect": "1980"},
                {"fn": "math.mod", "args": ["9900", "7919"], "expect": "1981"},
                {"fn": "math.mod", "args": ["10354914", "7919"], "expect": "4781"},
                {"fn": "math.mod", "args": ["15308164", "7919"], "expect": "737"},
                {"fn": "math.mod", "args": ["13109580", "7919"], "expect": "3635"},
                {"fn": "math.mod", "args": ["9153", "7919"], "expect": "1234"},
            ],
        },
        {
            "id": "crypto-secret-sharing-3",
            "title": "Threshold schemes and information-theoretic security",
            "paragraphs": [
                "A (k, n) threshold scheme tolerates two kinds of failure. Up to n − k shares may be lost or "
                "destroyed and the secret can still be recovered; up to k − 1 shares may fall into the wrong "
                "hands and the secret stays hidden. Choosing k and n is a policy decision. A 3-of-5 sharing "
                "survives two missing custodians and two colluding ones, while 2-of-3 is common for personal "
                "backups. A larger k gives more protection against collusion but less against loss.",

                "With k − 1 shares every candidate secret is equally consistent. Given (1, 1494) and (3, 2578), "
                "each candidate s′ in F₇₉₁₉ defines exactly one parabola through (0, s′) and the two shares, so "
                "the shares rule nothing out. The secrecy is information-theoretic, often called perfect secrecy: "
                "it holds against an attacker with unlimited computing power, unlike encryption, which relies "
                "on hard problems. Quantum computers therefore do not threaten it. The argument needs uniformly "
                "random coefficients, and any bias weakens it.",

                "The guarantee has limits. Shamir's scheme protects only the stored shares: the dealer knows the "
                "secret, and so does whoever reassembles it. Nothing stops a dishonest dealer from handing out "
                "inconsistent shares, or a custodian from submitting a wrong one. Shares that leak slowly, one "
                "custodian at a time over years, may eventually reach k. Proactive secret sharing defends "
                "against this by refreshing all shares periodically with a random polynomial whose constant term "
                "is 0, so old and new shares no longer combine.",
            ],
            "example": (
                "an attacker holds (1, 1494) and (3, 2578) of a 3-of-5 sharing over F₇₉₁₉\n"
                "candidate 1234:  f(x) = 1234 + 166x + 94x²     f(1) = 1494,  f(3) = 2578\n"
                "candidate 952:   f(x) = 952 + 542x              f(1) = 1494,  f(3) = 952 + 1626 = 2578\n"
                "candidate 7000:  f(x) = 7000 + 397x + 2016x²    f(1) = 9413 ≡ 1494,  f(3) = 26335 ≡ 2578\n"
                "every candidate 0 … 7918 fits exactly one polynomial of degree ≤ 2: the two shares reveal nothing"
            ),
            "pitfall": (
                "Choosing k with only one failure mode in mind. k = n makes the secret unrecoverable after one "
                "lost share, and k = 1 gives every custodian the whole secret; plan for both loss and collusion."
            ),
            "question": {
                "id": "crypto-secret-sharing-3-q",
                "prompt": "An attacker steals two shares of a 3-of-5 Shamir sharing over F₇₉₁₉. What does it learn about the secret?",
                "options": [
                    {"id": "a", "text": "Nothing: for every possible secret there is exactly one polynomial of degree at most 2 through the two shares"},
                    {"id": "b", "text": "The secret modulo 2"},
                    {"id": "c", "text": "The secret, because the straight line through the shares meets the y-axis at it"},
                    {"id": "d", "text": "Half of the secret's bits"},
                ],
                "answerId": "a",
                "explanation": (
                    "Two points and any chosen value at x = 0 determine one parabola, so all 7919 candidates "
                    "remain equally likely. The line through the two shares meets the y-axis at 952, which is "
                    "just one candidate among them."
                ),
                "lessonId": "crypto-secret-sharing-3",
            },
            "checks": [
                {"fn": "math.mod", "args": ["9413", "7919"], "expect": "1494"},
                {"fn": "math.mod", "args": ["26335", "7919"], "expect": "2578"},
            ],
        },
        {
            "id": "crypto-secret-sharing-4",
            "title": "Verifiable sharing and threshold cryptography",
            "paragraphs": [
                "Verifiable secret sharing (VSS) lets custodians check their shares. In Feldman's scheme the "
                "dealer works in a group of prime order q with generator g and publishes a commitment "
                "C_j = g^{a_j} to every coefficient, with a₀ = s. Custodian i checks g^{f(i)} ≡ C₀·C₁^i·C₂^{i²}··· "
                "(mod p), and a share that fails is reported long before it is needed. Feldman's commitments "
                "reveal g^s, so the secret is hidden only computationally; Pedersen's variant hides it "
                "information-theoretically with a second generator.",

                "Threshold cryptography goes further: the parties use the shared key without ever reassembling "
                "it. In a threshold signature, at least k parties each contribute a partial signature computed "
                "from their share, and a combiner assembles an ordinary signature. FROST (RFC 9591, 2024) does "
                "this in two rounds for Schnorr signatures; its Ed25519 ciphersuite produces signatures that any "
                "RFC 8032 verifier accepts. Threshold ECDSA and RSA exist but need heavier machinery. A "
                "distributed key generation (DKG) protocol lets the parties create the shared key with no "
                "dealer at all, so the full key never exists in one place.",

                "NIST's Multi-Party Threshold Cryptography project studies how such schemes could be "
                "standardized. NIST IR 8214C, the First Call for Multi-Party Threshold Schemes (final, January "
                "2026), invites submissions in two classes: Class N for selected NIST-specified primitives, and "
                "Class S for special primitives that NIST does not specify, a class whose scope includes fully "
                "homomorphic encryption and zero-knowledge proofs. Submissions go through public analysis; the "
                "call itself is not a standard. Until standards exist, use reviewed implementations and treat "
                "share storage, communication between parties and the protocol's abort behaviour as part of the "
                "security design.",
            ],
            "example": (
                "Feldman VSS in the teaching group p = 2039, q = 1019, g = 4\n"
                "f(x) = 123 + 45x + 67x² mod 1019 → shares (1, 235), (2, 481), (3, 861), (4, 356), (5, 1004)\n"
                "commitments: C₀ = 4^123 mod 2039 = 572,  C₁ = 4^45 mod 2039 = 1490,  C₂ = 4^67 mod 2039 = 924\n"
                "custodian 2 checks:  4^481 mod 2039 = 1436\n"
                "C₀ · C₁² · C₂⁴:  1490² mod 2039 = 1668,  924⁴ mod 2039 = 1141,  572 · 1668 · 1141 = 1088623536 ≡ 1436  → accepted\n"
                "a forged share (2, 482) gives 4^482 mod 2039 = 1666 ≠ 1436                                          → rejected"
            ),
            "pitfall": (
                "Reassembling the full key on one machine for every use. While the key sits in that machine's "
                "memory the sharing protects nothing; use threshold signing or decryption where the key must stay "
                "split, and destroy any rebuilt copy."
            ),
            "question": {
                "id": "crypto-secret-sharing-4-q",
                "prompt": "What does Feldman's verifiable secret sharing add to Shamir's scheme?",
                "options": [
                    {"id": "a", "text": "Shares that are shorter than the secret"},
                    {"id": "b", "text": "Information-theoretic hiding of the secret against any attacker"},
                    {"id": "c", "text": "Public commitments g^{a_j} to the coefficients, so each custodian can check its share and a cheating dealer is detected"},
                    {"id": "d", "text": "The ability to sign without ever reconstructing the key"},
                ],
                "answerId": "c",
                "explanation": (
                    "The commitments let anyone check g^{f(i)} against them without learning f. They reveal g^s, "
                    "so hiding becomes computational; Pedersen VSS restores information-theoretic hiding, and "
                    "signing without reconstruction is threshold signatures."
                ),
                "lessonId": "crypto-secret-sharing-4",
            },
            "checks": [
                {"fn": "math.modPow", "args": ["4", "123", "2039"], "expect": "572"},
                {"fn": "math.modPow", "args": ["4", "45", "2039"], "expect": "1490"},
                {"fn": "math.modPow", "args": ["4", "67", "2039"], "expect": "924"},
                {"fn": "math.modPow", "args": ["4", "481", "2039"], "expect": "1436"},
                {"fn": "math.modPow", "args": ["1490", "2", "2039"], "expect": "1668"},
                {"fn": "math.modPow", "args": ["924", "4", "2039"], "expect": "1141"},
                {"fn": "math.mod", "args": ["1088623536", "2039"], "expect": "1436"},
                {"fn": "math.modPow", "args": ["4", "482", "2039"], "expect": "1666"},
            ],
        },
    ],
    "formulas": [
        {
            "title": "Shamir share generation",
            "equation": "f(x) = s + a₁x + … + a_{k−1}x^{k−1} mod p,  share i = (i, f(i)) for i = 1 … n",
            "symbols": "s: secret; a₁ … a_{k−1}: uniformly random coefficients; p: prime larger than s and n; k: threshold",
            "assumptions": "Coefficients come from a CSPRNG and are used for one secret only; indices are distinct and never 0",
            "example": "f(x) = 1234 + 166x + 94x² mod 7919: f(3) = 1234 + 498 + 846 = 2578, so share 3 is (3, 2578)",
        },
        {
            "title": "Lagrange interpolation at 0",
            "equation": "s = Σ_j y_j·ℓ_j(0) mod p,  ℓ_j(0) = Π_{m≠j} x_m·(x_m − x_j)⁻¹ mod p",
            "symbols": "(x_j, y_j): the k shares used; ℓ_j(0): the weight of share j",
            "assumptions": "At least k shares with distinct non-zero x-values; all arithmetic in F_p",
            "example": "Shares 1, 3, 5 over F₇₉₁₉: weights 6931, 5938, 2970; 1494·6931 + 2578·5938 + 4414·2970 ≡ 4781 + 737 + 3635 = 9153 ≡ 1234",
        },
        {
            "title": "Feldman share check",
            "equation": "g^{f(i)} ≡ Π_j C_j^{(i^j)} (mod p),  with C_j = g^{a_j} and a₀ = s",
            "symbols": "g: generator of a subgroup of prime order q; C_j: published commitments; f(i): custodian i's share",
            "assumptions": "Shares are computed modulo q; the discrete logarithm problem is hard in the group (a toy group here)",
            "example": "p = 2039, q = 1019, g = 4: share (2, 481) gives 4^481 ≡ 1436 and 572·1490²·924⁴ ≡ 1436 (mod 2039)",
        },
    ],
    "lab": {
        "tool": "secret-sharing",
        "preset": {"secret": "1234", "prime": "7919", "threshold": 3, "shares": 5, "coefficients": "166,94",
                   "seed": 9, "selected": "1,3,5"},
        "title": "Split, distribute and rebuild a secret",
        "brief": (
            "Split the secret 1234 into five shares over F₇₉₁₉ with a 3-of-5 threshold, rebuild it from "
            "different share sets by Lagrange interpolation, and see that two shares are consistent with every "
            "possible secret."
        ),
    },
    "steps": [
        "Open the lab with the preset: **Secret** 1234, **Prime field** 7919, **Threshold k** 3, **Shares n** 5 and **Coefficients** 166,94. Press **Run** and read the polynomial f(x) = 1234 + 166x + 94x² and the five shares.",
        "Keep **Shares used** at 1,3,5 and read the interpolation: the Lagrange weights 6931, 5938 and 2970 and the rebuilt secret 1234.",
        "Set **Shares used** to 2,4,5 and press **Run**: the weights change, the secret does not.",
        "Set **Shares used** to 1,3, which is only k − 1 shares, and press **Run**: the tool shows a consistent polynomial for every candidate secret, so the two shares reveal nothing.",
        "Clear **Coefficients** so that **Seed** chooses random coefficients, then change **Seed** and press **Run**: all shares change, but any three still rebuild 1234.",
        "With **Coefficients** still empty, change **Threshold k** to 4 and **Shares n** to 7, press **Run**, and confirm that three shares are no longer enough to rebuild the secret.",
    ],
    "expected": (
        "With the preset the tool shows f(x) = 1234 + 166x + 94x² mod 7919 and the shares (1, 1494), "
        "(2, 1942), (3, 2578), (4, 3402) and (5, 4414). Shares 1, 3 and 5 rebuild 1234, and with only two "
        "shares every candidate secret remains possible."
    ),
    "challenge": {
        "task": (
            "Harbor Light Archive, a fictional organization, must be able to recover the master key of its "
            "encrypted backups when its administrator is unavailable, without any single custodian being able "
            "to do so alone. Design and build a 3-of-5 threshold recovery system: split a 256-bit AES key with "
            "Shamir's scheme, distribute and verify the shares, rebuild the key from any three, and document the "
            "operating procedure."
        ),
        "acceptance": [
            "Splitting uses a prime larger than 2²⁵⁶ (for example 2⁵²¹ − 1), uniformly random coefficients from a CSPRNG and share indices 1 … 5, never 0",
            "Every three-share subset rebuilds the key, and the rebuilt key decrypts a test ciphertext made with AES-256-GCM",
            "Two shares fail to recover the key, and the write-up explains why k − 1 shares carry no information about it",
            "Shares are verifiable, with Feldman-style commitments or an authenticated hash of the key, so a corrupted share is detected before the key is used",
            "The procedure covers custodian identity checks, separate storage, share refresh when a custodian leaves, destroying the rebuilt key after use, and an audit log",
            "As a dry run, the secret behind the teaching shares (2, 6367), (4, 1478) and (5, 3362) over F₇₉₁₉ is recovered",
        ],
        "check": {"type": "number", "answer": "4321", "normalize": "trim",
                  "hint": "Enter the secret rebuilt from the shares (2, 6367), (4, 1478) and (5, 3362) over F₇₉₁₉."},
    },
    "practice": [
        {
            "id": "crypto-secret-sharing-p1",
            "prompt": "Why must Shamir share indices never include x = 0?",
            "options": [
                {"id": "a", "text": "Because the polynomial cannot be evaluated at 0"},
                {"id": "b", "text": "Because 0 has no inverse, so interpolation would be slower"},
                {"id": "c", "text": "Because indices must be prime numbers"},
                {"id": "d", "text": "Because f(0) is the secret itself, so a share at 0 would hand the secret to one custodian"},
            ],
            "answerId": "d",
            "explanation": (
                "The constant term of f is the secret and f(0) equals it. A 'share' at x = 0 is therefore the "
                "secret in plain form; implementations must reject it both when splitting and when combining."
            ),
            "lessonId": "crypto-secret-sharing-1",
        },
        {
            "id": "crypto-secret-sharing-p2",
            "prompt": "The shares (1, 1494), (3, 2578) and (5, 4414) of a degree-2 polynomial over F₇₉₁₉ are combined. What is the secret?",
            "options": [
                {"id": "a", "text": "952"},
                {"id": "b", "text": "1234"},
                {"id": "c", "text": "1494"},
                {"id": "d", "text": "4781"},
            ],
            "answerId": "b",
            "explanation": (
                "The weights are 6931, 5938 and 2970, and 1494·6931 + 2578·5938 + 4414·2970 ≡ 4781 + 737 + 3635 = "
                "9153 ≡ 1234 (mod 7919). 952 is what two shares alone give, and 4781 is only the first term."
            ),
            "lessonId": "crypto-secret-sharing-2",
        },
        {
            "id": "crypto-secret-sharing-p3",
            "prompt": "How does a threshold signature scheme such as FROST (RFC 9591) differ from rebuilding a Shamir-shared signing key?",
            "options": [
                {"id": "a", "text": "The parties produce a signature together without the private key ever being reassembled in one place"},
                {"id": "b", "text": "Each party signs with a different private key, and verifiers check k signatures"},
                {"id": "c", "text": "The private key is rebuilt, used once and destroyed"},
                {"id": "d", "text": "It needs no shares, because the key is public"},
            ],
            "answerId": "a",
            "explanation": (
                "Each signer computes a partial signature from its share, and the combination is an ordinary "
                "Schnorr signature under one group public key; for the Ed25519 ciphersuite any RFC 8032 verifier "
                "accepts it. No machine ever holds the whole key."
            ),
            "lessonId": "crypto-secret-sharing-4",
        },
    ],
    "exam": {
        "passPercent": 80,
        "questions": [
            {
                "id": "crypto-secret-sharing-e1",
                "prompt": "Why is Shamir's secret sharing called information-theoretically secure?",
                "options": [
                    {"id": "a", "text": "Because it uses a hash function that is believed to be one-way"},
                    {"id": "b", "text": "Because nobody has broken it yet"},
                    {"id": "c", "text": "Because its secrecy with fewer than k shares holds even against attackers with unlimited computing power"},
                    {"id": "d", "text": "Because the shares are encrypted with AES"},
                ],
                "answerId": "c",
                "explanation": (
                    "With k − 1 shares every candidate secret fits exactly one polynomial, so no amount of "
                    "computation narrows the candidates. Encryption, by contrast, is only as strong as the hard "
                    "problem behind it."
                ),
                "lessonId": "crypto-secret-sharing-3",
            },
            {
                "id": "crypto-secret-sharing-e2",
                "prompt": "For shares at x = 1, 3 and 5, what is the Lagrange weight ℓ₁(0) of the share at x = 1, as a fraction?",
                "options": [
                    {"id": "a", "text": "15/8"},
                    {"id": "b", "text": "3/8"},
                    {"id": "c", "text": "−5/4"},
                    {"id": "d", "text": "1/8"},
                ],
                "answerId": "a",
                "explanation": (
                    "ℓ₁(0) = (3/(3 − 1))·(5/(5 − 1)) = (3/2)·(5/4) = 15/8. Over F₇₉₁₉ this is 15·8⁻¹ = 6931. The "
                    "fractions −5/4 and 3/8 are the weights of the shares at x = 3 and x = 5."
                ),
                "lessonId": "crypto-secret-sharing-2",
            },
            {
                "id": "crypto-secret-sharing-e3",
                "prompt": "A 3-of-5 sharing protects a recovery key. Which statement about loss and collusion is correct?",
                "options": [
                    {"id": "a", "text": "Any loss of a share makes the key unrecoverable"},
                    {"id": "b", "text": "Two colluding custodians can rebuild the key"},
                    {"id": "c", "text": "Up to four shares may be lost before recovery fails"},
                    {"id": "d", "text": "Up to n − k = 2 shares may be lost and up to k − 1 = 2 custodians may collude without exposing the key"},
                ],
                "answerId": "d",
                "explanation": (
                    "Recovery needs any 3 of the 5 shares, so two may be lost. Secrecy holds against any 2 shares, "
                    "so two custodians who pool their shares learn nothing; three can rebuild the key, which is the "
                    "intended policy."
                ),
                "lessonId": "crypto-secret-sharing-3",
            },
            {
                "id": "crypto-secret-sharing-e4",
                "prompt": "What is NIST IR 8214C, published in final form in January 2026?",
                "options": [
                    {"id": "a", "text": "A standard that specifies one threshold signature algorithm for federal use"},
                    {"id": "b", "text": "NIST's first call for multi-party threshold schemes, with Class N for selected NIST-specified primitives and Class S for special primitives; submissions undergo public analysis, and the call is not itself a standard"},
                    {"id": "c", "text": "A withdrawal of support for secret sharing"},
                    {"id": "d", "text": "A test-vector file for Shamir's scheme"},
                ],
                "answerId": "b",
                "explanation": (
                    "IR 8214C collects and characterizes threshold schemes as a step towards possible future "
                    "standards. Class S also covers primitives such as fully homomorphic encryption and "
                    "zero-knowledge proofs; no threshold standard results from the call by itself."
                ),
                "lessonId": "crypto-secret-sharing-4",
            },
            {
                "id": "crypto-secret-sharing-e5",
                "prompt": "Plain Shamir sharing does not protect against which problem?",
                "options": [
                    {"id": "a", "text": "An attacker who steals fewer than k shares"},
                    {"id": "b", "text": "The loss of up to n − k shares"},
                    {"id": "c", "text": "A dealer or custodian that hands out or submits a wrong share, which silently corrupts the rebuilt secret"},
                    {"id": "d", "text": "An attacker with a quantum computer and k − 1 shares"},
                ],
                "answerId": "c",
                "explanation": (
                    "Interpolation accepts any k points, so a wrong share yields a wrong secret without an error. "
                    "Verifiable secret sharing, such as Feldman's commitments, lets custodians and combiners "
                    "detect bad shares; the other three cases are covered by the threshold property."
                ),
                "lessonId": "crypto-secret-sharing-4",
            },
        ],
    },
    "sources": [
        {"title": "Shamir: How to Share a Secret (Communications of the ACM, 1979)", "url": "https://doi.org/10.1145/359168.359176"},
        {"title": "NIST Multi-Party Threshold Cryptography project", "url": "https://csrc.nist.gov/projects/threshold-cryptography"},
        {"title": "NIST IR 8214C: First Call for Multi-Party Threshold Schemes", "url": "https://csrc.nist.gov/pubs/ir/8214/c/final"},
        {"title": "RFC 9591: The Flexible Round-Optimized Schnorr Threshold (FROST) Protocol for Two-Round Schnorr Signatures",
         "url": "https://www.rfc-editor.org/rfc/rfc9591"},
        {"title": "Boneh and Shoup: A Graduate Course in Applied Cryptography", "url": "https://toc.cryptobook.us/"},
    ],
}

COURSES = [ELLIPTIC_CURVES, SECURITY_MODELS, ZERO_KNOWLEDGE, SECRET_SHARING]
