"""crypto-randomness.py - secure randomness with the standard library, and why weak generators fail.

Run: python3 crypto-randomness.py   (Python 3.11+, standard library only)

Production code takes keys, tokens, salts and nonces from the secrets module (or os.urandom), which
read the operating system's CSPRNG (getrandom on Linux, the system generator on macOS and Windows).

The LCG, clock-seeded generator, middle-square and Mersenne Twister attacks below are TEACHING CODE.
They show why the random module, Math.random-style generators and time-based seeds must never
produce secrets. Do not write your own random generator for security.
"""

import math
import os
import random
import secrets
import string
from collections import Counter


def check(label, condition):
    if not condition:
        raise SystemExit("FAIL: " + label)
    print("ok  " + label)


def shannon_bits_per_symbol(data):
    """Plug-in Shannon entropy estimate of a sample (measures frequencies, not predictability)."""
    counts = Counter(data)
    total = len(data)
    return -sum(n / total * math.log2(n / total) for n in counts.values())


def uniform_entropy(symbols, length):
    return length * math.log2(symbols)


def lcg(a, c, m, seed, count):
    """X(n+1) = (a * X(n) + c) mod m, returning X1 ... X_count (teaching generator)."""
    values, x = [], seed % m
    for _ in range(count):
        x = (a * x + c) % m
        values.append(x)
    return values


def crack_lcg(m, x0, x1, x2):
    """Recover the secret constants of an LCG with a prime modulus from three outputs."""
    a = (x2 - x1) * pow(x1 - x0, -1, m) % m
    return a, (x1 - a * x0) % m


def middle_square(seed, count):
    """Von Neumann's middle-square with 4 digits: square, pad to 8 digits, keep the middle 4."""
    values, x = [], seed
    for _ in range(count):
        x = int(str(x * x).zfill(8)[2:6])
        values.append(x)
    return values


def untemper(y):
    """Invert the Mersenne Twister (MT19937) output tempering to get one state word back."""
    y ^= y >> 18
    y ^= (y << 15) & 0xEFC60000
    result = y
    for _ in range(4):
        result = y ^ ((result << 7) & 0x9D2C5680)
    y = result & 0xFFFFFFFF
    result = y
    for _ in range(2):
        result = y ^ (result >> 11)
    return result & 0xFFFFFFFF


def main():
    # Lesson 2: entropy of uniformly chosen secrets is length × log2(symbols).
    check("8 random lowercase letters = 37.60 bits", "%.2f" % uniform_entropy(26, 8) == "37.60")
    check("32 hex digits = 128.00 bits, a 4-digit PIN = 13.29 bits",
          "%.2f" % uniform_entropy(16, 32) == "128.00" and "%.2f" % uniform_entropy(10, 4) == "13.29")
    check("biased coin p = 0.9: Shannon 0.469 bits, min-entropy 0.152 bits",
          round(-(0.9 * math.log2(0.9) + 0.1 * math.log2(0.1)), 3) == 0.469 and round(-math.log2(0.9), 3) == 0.152)

    # Lesson 3: an LCG looks fine statistically but is completely predictable.
    small = lcg(5, 3, 16, 7, 17)
    check("LCG a=5, c=3, m=16, X0=7: period 16", small[:8] == [6, 1, 8, 11, 10, 5, 12, 15] and small[16] == small[0])
    classic = lcg(1103515245, 12345, 2 ** 31, 42, 4096)
    check("C-library LCG from seed 42 starts 1250496027, 1116302264",
          classic[:2] == [1250496027, 1116302264])
    top_bytes = bytes(x >> 23 for x in classic)  # the top 8 of 31 bits
    estimate = shannon_bits_per_symbol(top_bytes)
    print("    entropy estimate of 4096 LCG bytes: %.3f bits per byte" % estimate)
    check("its top bytes score close to 8 bits per byte", estimate > 7.9)
    check("yet its lowest bit strictly alternates", all((x & 1) != (y & 1) for x, y in zip(classic, classic[1:])))
    check("one observed output predicts the next ones",
          lcg(1103515245, 12345, 2 ** 31, classic[99], 5) == classic[100:105])
    m = 2 ** 31 - 1
    hidden = lcg(48271, 0, m, secrets.randbelow(m - 1) + 1, 4)  # MINSTD with an unknown seed
    check("secret constants fall too: three outputs reveal a and c",
          crack_lcg(m, *hidden[:3]) == (48271, 0) and lcg(48271, 0, m, hidden[2], 1)[0] == hidden[3])
    cycle16 = lcg(25173, 13849, 65536, 1, 65537)
    check("a 16-bit LCG repeats after at most 65,536 outputs", cycle16[65536] == cycle16[0])
    check("middle-square from 42 collapses to 0: 17, 2, 0, 0", middle_square(42, 4) == [17, 2, 0, 0])

    # A token from an LCG seeded with the server's start time (fictional, in whole seconds).
    window_start, start_time = 1767225600, 1767225600 + 1234  # 2026-01-01 00:00:00 UTC plus 1234 s
    leaked = lcg(1103515245, 12345, 2 ** 31, start_time, 2)
    found = [s for s in range(window_start, window_start + 3600) if lcg(1103515245, 12345, 2 ** 31, s, 2) == leaked]
    check("brute force over a one-hour window (3,600 seeds) recovers the clock seed", found == [start_time])

    # The random module (Mersenne Twister) is reproducible and recoverable: never use it for secrets.
    twins = random.Random(2026), random.Random(2026)
    check("random.Random with the same seed repeats exactly", [twins[0].random() for _ in range(3)] == [twins[1].random() for _ in range(3)])
    victim = random.Random(secrets.randbits(64))
    observed = [victim.getrandbits(32) for _ in range(624)]
    clone = random.Random()
    clone.setstate((3, tuple(untemper(v) for v in observed) + (624,), None))
    check("624 observed 32-bit outputs clone the Mersenne Twister state",
          [clone.getrandbits(32) for _ in range(10)] == [victim.getrandbits(32) for _ in range(10)])

    # Lesson 4: the right tools.
    key = secrets.token_bytes(32)
    token = secrets.token_urlsafe(32)
    check("token_bytes(32) gives 32 bytes (256 bits)", len(key) == 32)
    check("token_hex(16) gives 32 hex digits (128 bits)",
          len(secrets.token_hex(16)) == 32 and all(ch in string.hexdigits for ch in secrets.token_hex(16)))
    check("token_urlsafe(32) gives 43 Base64url characters",
          len(token) == 43 and set(token) <= set(string.ascii_letters + string.digits + "-_"))
    alphabet = string.ascii_letters + string.digits
    password = "".join(secrets.choice(alphabet) for _ in range(16))
    check("16 CSPRNG characters from 62 symbols carry 95.27 bits",
          len(password) == 16 and "%.2f" % uniform_entropy(len(alphabet), 16) == "95.27")
    bias = Counter(b % 10 for b in range(256))
    check("modulo bias: byte % 10 gives digits 0-5 26 times and 6-9 25 times out of 256",
          [bias[d] for d in range(10)] == [26] * 6 + [25] * 4)
    draws = Counter(secrets.randbelow(10) for _ in range(60000))
    check("secrets.randbelow(10) is unbiased (each digit near 6,000 of 60,000)",
          all(5000 < draws[d] < 7000 for d in range(10)))
    sample = os.urandom(65536)
    check("os.urandom: 65,536 bytes estimate above 7.99 bits per byte", shannon_bits_per_symbol(sample) > 7.99)
    print("PASS crypto-randomness")


if __name__ == "__main__":
    main()
