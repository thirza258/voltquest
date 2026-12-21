"""Merkle trees, commitments and Freivalds' check (VoltQuest course crypto-advanced-constructions).

Production-oriented building blocks on the standard library (hashlib, hmac, secrets):
  1. the RFC 9162 Merkle Tree Hash with inclusion proofs (Sections 2.1.1, 2.1.3.1 and 2.1.3.2),
     checked against the RFC 6962 reference roots published with the transparency-dev/merkle
     test data;
  2. a demonstration of why leaves and nodes need different prefixes (second preimage without them);
  3. salted hash commitments with a 256-bit random value and constant-time opening;
  4. Freivalds' probabilistic check of a claimed matrix product.
The toy Pedersen group of lesson 2 (p = 2039) appears only to show the trapdoor; it is a teaching
value, never a real parameter.

Run: python3 crypto-advanced-constructions.py   (no network, writes no files)
"""
import hashlib
import hmac
import secrets

# RFC 6962 reference leaves and roots for tree sizes 0..8 (transparency-dev/merkle, testonly/constants.go).
REFERENCE_LEAVES = [bytes.fromhex(h) for h in (
    "", "00", "10", "2021", "3031", "40414243", "5051525354555657", "606162636465666768696a6b6c6d6e6f")]
REFERENCE_ROOTS = [
    "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    "6e340b9cffb37a989ca544e6bb780a2c78901d3fb33738768511a30617afa01d",
    "fac54203e7cc696cf0dfcb42c92a1d9dbaf70ad9e621f4bd8d98662f00e3c125",
    "aeb6bcfe274b70a14fb067a5e5578264db0fa9b51af5e0ba159158f329e06e77",
    "d37ee418976dd95753c1c73862b9398fa2a2cf9b4ff0fdfe8b30cd95209614b7",
    "4e3bbb1f7b478dcfe71fb631631519a3bca12c9aefca1612bfce4c13a86264d4",
    "76e67dadbcdf1e10e1b74ddc608abd2f98dfb16fbce75277b5232a127f2087ef",
    "ddb89be403809e325750d3d263cd78929c2942b7942a34b77e122c9594a74c8c",
    "5dc9da79a70659a9ad559cb701ded9a2ab9d823aad2f4960cfe370eff4604328",
]


# ----- RFC 9162 Merkle Tree Hash ---------------------------------------------------------------------
def leaf_hash(data: bytes) -> bytes:
    return hashlib.sha256(b"\x00" + data).digest()


def node_hash(left: bytes, right: bytes) -> bytes:
    return hashlib.sha256(b"\x01" + left + right).digest()


def split_point(n: int) -> int:
    """The largest power of two smaller than n (n > 1)."""
    return 1 << ((n - 1).bit_length() - 1)


def mth(entries: list[bytes]) -> bytes:
    if not entries:
        return hashlib.sha256(b"").digest()
    if len(entries) == 1:
        return leaf_hash(entries[0])
    k = split_point(len(entries))
    return node_hash(mth(entries[:k]), mth(entries[k:]))


def inclusion_path(index: int, entries: list[bytes]) -> list[bytes]:
    """PATH(m, D[n]) of RFC 9162 Section 2.1.3.1: sibling hashes from the leaf upward."""
    if len(entries) <= 1:
        return []
    k = split_point(len(entries))
    if index < k:
        return inclusion_path(index, entries[:k]) + [mth(entries[k:])]
    return inclusion_path(index - k, entries[k:]) + [mth(entries[:k])]


def verify_inclusion(index: int, size: int, leaf: bytes, path: list[bytes], root: bytes) -> bool:
    """The verification algorithm of RFC 9162 Section 2.1.3.2."""
    if index >= size:
        return False
    fn, sn, r = index, size - 1, leaf_hash(leaf)
    for p in path:
        if sn == 0:
            return False
        if fn & 1 or fn == sn:
            r = node_hash(p, r)
            while not fn & 1 and fn != 0:
                fn, sn = fn >> 1, sn >> 1
        else:
            r = node_hash(r, p)
        fn, sn = fn >> 1, sn >> 1
    return sn == 0 and hmac.compare_digest(r, root)


def merkle_checks():
    for size, expected in enumerate(REFERENCE_ROOTS):
        assert mth(REFERENCE_LEAVES[:size]).hex() == expected, size
    for size in range(1, 9):
        entries = REFERENCE_LEAVES[:size]
        root = mth(entries)
        for index in range(size):
            path = inclusion_path(index, entries)
            assert verify_inclusion(index, size, entries[index], path, root)
            assert not verify_inclusion(index, size, entries[index] + b"x", path, root)
            if path:
                forged = [bytes([path[0][0] ^ 1]) + path[0][1:]] + path[1:]
                assert not verify_inclusion(index, size, entries[index], forged, root)
            if size > 1:
                assert not verify_inclusion((index + 1) % size, size, entries[index], path, root)
    print("RFC 9162: roots match the RFC 6962 reference values for 0-8 leaves; all inclusion proofs check.")

    docs = [b"doc-001", b"doc-002", b"doc-003", b"doc-004"]
    root = mth(docs)
    assert root.hex() == "8204b931b5006799a62d03bbccfdbd9c7052b955337535c39857ebef601ae9e0"
    path = inclusion_path(2, docs)
    assert path == [leaf_hash(b"doc-004"), node_hash(leaf_hash(b"doc-001"), leaf_hash(b"doc-002"))]
    assert verify_inclusion(2, 4, b"doc-003", path, root)
    print(f"Lesson tree doc-001..doc-004: root {root.hex()[:16]}..., proof for leaf 2 has {len(path)} hashes.")


def second_preimage_demo():
    """Without prefixes, two 64-byte 'documents' reproduce the root of four real ones."""
    plain = lambda data: hashlib.sha256(data).digest()
    docs = [b"doc-001", b"doc-002", b"doc-003", b"doc-004"]
    h = [plain(d) for d in docs]
    naive_root = plain(plain(h[0] + h[1]) + plain(h[2] + h[3]))
    forged = [h[0] + h[1], h[2] + h[3]]                  # interior-node inputs posing as leaves
    assert plain(plain(forged[0]) + plain(forged[1])) == naive_root
    assert mth(forged) != mth(docs)                       # the 0x00 / 0x01 prefixes stop it
    print("Without domain separation two forged 64-byte leaves give the same root; with RFC 9162 prefixes not.")


# ----- commitments ------------------------------------------------------------------------------------
def commit(value: bytes) -> tuple[bytes, bytes]:
    """Return (commitment, opening). The 32-byte random r makes the encoding unambiguous."""
    r = secrets.token_bytes(32)
    return hashlib.sha256(b"commit-v1" + r + value).digest(), r


def verify_opening(commitment: bytes, r: bytes, value: bytes) -> bool:
    if len(r) != 32:
        return False
    return hmac.compare_digest(commitment, hashlib.sha256(b"commit-v1" + r + value).digest())


def commitment_checks():
    unsalted = hashlib.sha256(b"heads").hexdigest()
    assert unsalted == "5c0bc2423c1af18cd0172a4d1f84c01af25a3ee3c5ccd217e8e8a48924fe414e"
    guessed = next(v for v in (b"heads", b"tails") if hashlib.sha256(v).hexdigest() == unsalted)
    assert guessed == b"heads"                            # unsalted: opened by guessing
    c, r = commit(b"heads")
    assert verify_opening(c, r, b"heads") and not verify_opening(c, r, b"tails")
    assert commit(b"heads")[0] != c                       # a fresh r each time: equal values look different
    # Pedersen in the toy group p = 2039, q = 1019, g = 4, h = 9 (teaching values).
    p, q, g, h = 2039, 1019, 4, 9
    C = pow(g, 7, p) * pow(h, 345, p) % p
    assert C == 83
    x = 515                                               # log_4 9, easy to find in a toy group
    assert pow(g, x, p) == h
    r2 = (345 + (7 - 100) * pow(x, -1, q)) % q            # whoever knows x opens C to m = 100
    assert pow(g, 100, p) * pow(h, r2, p) % p == C
    print("Commitments: unsalted 'heads' is guessed, salted ones open only to their value; "
          "a known log_g h breaks Pedersen binding.")


# ----- Freivalds' check -------------------------------------------------------------------------------
def mat_vec(m, v):
    return [sum(a * b for a, b in zip(row, v)) for row in m]


def freivalds(a, b, c, rounds):
    """True when all rounds accept. A wrong c survives one round with probability at most 1/2."""
    n = len(a)
    for _ in range(rounds):
        r = [secrets.randbelow(2) for _ in range(n)]
        if mat_vec(a, mat_vec(b, r)) != mat_vec(c, r):
            return False
    return True


def freivalds_checks():
    n = 40
    a = [[secrets.randbelow(1000) for _ in range(n)] for _ in range(n)]
    b = [[secrets.randbelow(1000) for _ in range(n)] for _ in range(n)]
    c = [[sum(a[i][t] * b[t][j] for t in range(n)) for j in range(n)] for i in range(n)]
    assert freivalds(a, b, c, rounds=20)                  # a correct product always passes
    wrong = [row[:] for row in c]
    wrong[secrets.randbelow(n)][secrets.randbelow(n)] += 1
    assert not freivalds(a, b, wrong, rounds=64)          # misses with probability at most 2^-64
    assert freivalds([[2, 3], [1, 4]], [[5, 0], [1, 2]], [[13, 6], [9, 8]], rounds=10)
    print(f"Freivalds: a correct {n}x{n} product passes; one wrong entry is caught (miss chance <= 2^-64).")


if __name__ == "__main__":
    merkle_checks()
    second_preimage_demo()
    commitment_checks()
    freivalds_checks()
    print("PASS crypto-advanced-constructions")
