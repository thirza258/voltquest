"""Toy secure multi-party computation (VoltQuest course crypto-multiparty-computation).

TOY CODE FOR LEARNING: additive and Shamir secret sharing, a Beaver-triple multiplication and one garbled
AND gate with point-and-permute and free-XOR, all in one process. The protocols are about what each party
sees; here every "party" is a list in memory and every message is a function argument. There are no
networks, no authenticated channels, no oblivious transfer and no protection against malicious parties,
so nothing below is secure as written. Real deployments use reviewed frameworks (for example MP-SPDZ,
EMP-toolkit or a vendor's audited product) and a written threat model.

Randomness comes from the standard library's `secrets` module; SHA-256 (hashlib) is checked against the
FIPS 180-4 "abc" example before it is used as the garbling hash.

Run: python3 crypto-multiparty-computation.py   (no network, writes no files)
"""
import hashlib
import secrets
from fractions import Fraction

NAMES = ("Alder", "Birch", "Cedar")                 # fictional clinics from the lesson
SALARIES = (82000, 95000, 72000)


def share_additive(value, parties, modulus):
    """n - 1 uniform shares and one share that makes the sum equal value mod modulus."""
    shares = [secrets.randbelow(modulus) for _ in range(parties - 1)]
    shares.append((value - sum(shares)) % modulus)
    return shares


def private_average(shares_by_input, modulus):
    """shares_by_input[j][i] = share of input j sent to party i. Returns local sums, total, average."""
    parties = len(shares_by_input[0])
    held = [[row[i] for row in shares_by_input] for i in range(parties)]      # what party i receives
    local_sums = [sum(column) % modulus for column in held]                   # computed locally
    total = sum(local_sums) % modulus                                         # after publishing local sums
    return local_sums, total, Fraction(total, len(shares_by_input))


def lesson_shares():
    # The explicit shares of lesson 2 (modulus 1 000 000); row = clinic, column = receiving party.
    modulus = 1_000_000
    shares = [(178378, 613207, 290415), (404551, 912637, 777812), (905120, 66044, 100836)]
    for name, salary, row in zip(NAMES, SALARIES, shares):
        assert sum(row) % modulus == salary, name
    local_sums, total, average = private_average(shares, modulus)
    assert local_sums == [488049, 591888, 169063] and total == 249000 and average == 83000
    print("Lesson shares: local sums %s, total %d, average %s" % (local_sums, total, average))


def fresh_run():
    modulus = 2 ** 32
    shares = [share_additive(salary, 3, modulus) for salary in SALARIES]
    local_sums, total, average = private_average(shares, modulus)
    assert total == sum(SALARIES) and average == 83000
    print("Fresh shares mod 2^32: total %d, average %s; each single share is a uniform 32-bit value" % (total, average))
    # Output leakage: the exact average lets two colluders compute the third input, whatever protocol ran.
    learned = 3 * average - SALARIES[0] - SALARIES[1]
    assert learned == 72000
    print("Alder and Birch collude: 3 x 83000 - 82000 - 95000 = %d (Cedar's salary)" % learned)


def lagrange_at_zero(points, p):
    total = 0
    for i, (xi, yi) in enumerate(points):
        num, den = 1, 1
        for j, (xj, _) in enumerate(points):
            if i != j:
                num = num * (-xj) % p
                den = den * (xi - xj) % p
        total = (total + yi * num * pow(den, -1, p)) % p
    return total


def shamir_linear_and_product():
    p = 97
    f = lambda x: (20 + 7 * x) % p      # shares of a = 20 (degree 1, threshold 2)
    g = lambda x: (35 + 60 * x) % p     # shares of b = 35
    a_shares = [(x, f(x)) for x in (1, 2, 3)]
    b_shares = [(x, g(x)) for x in (1, 2, 3)]
    assert [y for _, y in a_shares] == [27, 34, 41] and [y for _, y in b_shares] == [95, 58, 21]
    sums = [(x, (ya + yb) % p) for (x, ya), (_, yb) in zip(a_shares, b_shares)]
    assert [y for _, y in sums] == [25, 92, 62]
    assert lagrange_at_zero(sums[:2], p) == 55 and lagrange_at_zero(sums[1:], p) == 55     # a + b
    products = [(x, ya * yb % p) for (x, ya), (_, yb) in zip(a_shares, b_shares)]
    assert [y for _, y in products] == [43, 32, 85]
    assert lagrange_at_zero(products, p) == 20 * 35 % p == 21     # degree 2: needs all three points
    assert lagrange_at_zero(products[:2], p) == 54                 # two points give a wrong value
    print("Shamir mod 97: share sums reconstruct a + b = 55 from any two parties; "
          "products of shares need three points (21), two give 54")


def beaver_multiply(x, y, triple, p, parties=3):
    a, b, c = triple
    assert a * b % p == c
    xs, ys = share_additive(x, parties, p), share_additive(y, parties, p)
    as_, bs, cs = (share_additive(v, parties, p) for v in (a, b, c))
    d = sum((xi - ai) for xi, ai in zip(xs, as_)) % p          # opened: reveals x - a, which a masks
    e = sum((yi - bi) for yi, bi in zip(ys, bs)) % p
    zs = [(ci + d * bi + e * ai) % p for ci, ai, bi in zip(cs, as_, bs)]
    zs[0] = (zs[0] + d * e) % p                                 # one party adds the public d * e
    return d, e, sum(zs) % p


def beaver():
    d, e, product = beaver_multiply(12, 30, (5, 7, 35), 97)
    assert (d, e, product) == (7, 23, 69) and 12 * 30 % 97 == 69
    print("Beaver triple (5, 7, 35) mod 97: d = 7, e = 23, x * y = 35 + 7*7 + 23*5 + 7*23 = 360 = 69 mod 97")


def h(*parts):
    return hashlib.sha256(b"".join(parts)).digest()


def garbled_and():
    assert hashlib.sha256(b"abc").hexdigest() == (
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")      # FIPS 180-4 example
    offset = bytearray(secrets.token_bytes(16))
    offset[-1] |= 1                                    # free-XOR: global offset R with permute bit 1
    offset = bytes(offset)
    xor = lambda u, v: bytes(i ^ j for i, j in zip(u, v))
    label0 = {w: secrets.token_bytes(16) for w in ("a", "b", "out")}
    labels = {w: (k, xor(k, offset)) for w, k in label0.items()}           # label for 0 and for 1
    bit = lambda label: label[-1] & 1                                      # point-and-permute bit

    # Garbler: four rows, placed by the permute bits of the input labels, each encrypting the output label.
    table = [None] * 4
    for va in (0, 1):
        for vb in (0, 1):
            ka, kb = labels["a"][va], labels["b"][vb]
            row = 2 * bit(ka) + bit(kb)
            table[row] = xor(h(ka, kb, b"gate-1"), labels["out"][va & vb])
    decode = {labels["out"][0]: 0, labels["out"][1]: 1}

    # Evaluator: holds one label per wire (in a real protocol it gets its own label by oblivious transfer).
    for va in (0, 1):
        for vb in (0, 1):
            ka, kb = labels["a"][va], labels["b"][vb]
            out = xor(h(ka, kb, b"gate-1"), table[2 * bit(ka) + bit(kb)])   # decrypts exactly one row
            assert decode[out] == va & vb
            xor_out = xor(ka, kb)                                          # free-XOR gate: no table
            zero = xor(labels["a"][0], labels["b"][0])                     # output label for 0
            assert xor_out == (zero if va ^ vb == 0 else xor(zero, offset))
    print("Garbled AND gate: one row decrypted per evaluation, AND(1, 0) = 0, all four inputs correct; "
          "free-XOR gate needs no table")


if __name__ == "__main__":
    lesson_shares()
    fresh_run()
    shamir_linear_and_product()
    beaver()
    garbled_and()
    print("PASS crypto-multiparty-computation")
