"""Classical Encryption Algorithms: a toy toolkit and the attacks that break it.

TOY CODE. Companion for the VoltQuest course crypto-classical-ciphers. The Caesar, affine, Vigenère,
columnar and rail fence ciphers below follow the rules of the course lab exactly: Caesar, affine and
Vigenère shift A-Z and a-z, keep each letter's case and copy other characters; the Vigenère key uses
its letters only and advances on letters only; the transpositions keep the letters, uppercased, and the
columnar cipher pads with X and reads the columns in the alphabetical order of the key (ties left to
right). None of these ciphers is secure: the script breaks each of them. The last section shows what to
use instead, AES-256-GCM from pyca/cryptography (pip install 'cryptography>=50').
Standard library plus cryptography; offline; well under a second.
"""

import math
import random
import secrets
from collections import Counter

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

# Letter frequencies of English in percent (Lewand, Cryptological Mathematics, 2000), A to Z.
ENGLISH = [8.167, 1.492, 2.782, 4.253, 12.702, 2.228, 2.015, 6.094, 6.966, 0.153, 0.772, 4.025, 2.406,
           6.749, 7.507, 1.929, 0.095, 5.987, 6.327, 9.056, 2.758, 0.978, 2.360, 0.150, 1.974, 0.074]


def _map_letters(text: str, shift_of) -> str:
    """Apply shift_of(index, position) to each ASCII letter; position counts letters only."""
    out, position = [], 0
    for ch in text:
        if "A" <= ch <= "Z" or "a" <= ch <= "z":
            base = ord("A") if ch <= "Z" else ord("a")
            out.append(chr(base + shift_of(ord(ch) - base, position) % 26))
            position += 1
        else:
            out.append(ch)
    return "".join(out)


def letters(text: str) -> str:
    return "".join(ch for ch in text.upper() if "A" <= ch <= "Z")


def caesar(text: str, shift: int, decrypt: bool = False) -> str:
    k = -shift if decrypt else shift
    return _map_letters(text, lambda x, _: x + k)


def affine(text: str, a: int, b: int, decrypt: bool = False) -> str:
    if math.gcd(a, 26) != 1:
        valid = [m for m in range(26) if math.gcd(m, 26) == 1]
        raise ValueError(f"a = {a} shares a factor with 26; valid multipliers: {valid}")
    if decrypt:
        inverse = pow(a, -1, 26)
        return _map_letters(text, lambda y, _: inverse * (y - b))
    return _map_letters(text, lambda x, _: a * x + b)


def vigenere(text: str, key: str, decrypt: bool = False) -> str:
    shifts = [ord(ch) - ord("A") for ch in letters(key)]
    if not shifts:
        raise ValueError("the key needs at least one letter")
    sign = -1 if decrypt else 1
    return _map_letters(text, lambda x, i: x + sign * shifts[i % len(shifts)])


def _column_order(key: str) -> list[int]:
    key = letters(key)
    if len(key) < 2:
        raise ValueError("the column key needs at least two letters")
    return sorted(range(len(key)), key=lambda column: (key[column], column))


def columnar(text: str, key: str, decrypt: bool = False) -> str:
    order, t = _column_order(key), letters(text)
    width = len(order)
    if not decrypt:
        t += "X" * (-len(t) % width)
        return "".join(t[column::width] for column in order)
    height, full = -(-len(t) // width), len(t) % width or width  # irregular grids are allowed
    columns, offset = [""] * width, 0
    for column in order:
        size = height if column < full else height - 1
        columns[column], offset = t[offset:offset + size], offset + size
    return "".join(col[row] for row in range(height) for col in columns if row < len(col))


def rail_fence(text: str, rails: int, decrypt: bool = False) -> str:
    t = letters(text)
    cycle = 2 * (rails - 1)
    rail_of = [min(i % cycle, cycle - i % cycle) for i in range(len(t))]
    positions = sorted(range(len(t)), key=lambda i: (rail_of[i], i))
    if not decrypt:
        return "".join(t[i] for i in positions)
    out = [""] * len(t)
    for ch, i in zip(t, positions):
        out[i] = ch
    return "".join(out)


def chi_squared(text: str) -> float:
    counts, total = Counter(letters(text)), len(letters(text))
    return sum((counts[chr(65 + i)] - p / 100 * total) ** 2 / (p / 100 * total) for i, p in enumerate(ENGLISH))


def lesson_examples() -> None:
    assert caesar("ATTACK AT DAWN", 3) == "DWWDFN DW GDZQ"
    assert caesar(caesar("Hello, World!", 13), 13) == "Hello, World!"
    assert affine("AFFINE CIPHER", 5, 8) == "IHHWVC SWFRCP" and affine("Attack at dawn!", 5, 8) == "Izzisg iz xiov!"
    assert affine("IHHWVC SWFRCP", 5, 8, decrypt=True) == "AFFINE CIPHER"
    assert vigenere("Attack at dawn!", "LEMON") == "Lxfopv ef rnhr!"
    assert vigenere("THE SUN AND THE MOON", "KEY") == "DLC CYL KRB DLC WSMX"
    assert columnar("WE ARE DISCOVERED FLEE AT ONCE", "ZEBRAS") == "EVLNXACDTXESEAXROFOXDEECXWIREE"
    assert rail_fence("WE ARE DISCOVERED FLEE AT ONCE", 3) == "WECRLTEERDSOEEFEAOCAIVDEN"
    assert rail_fence("WECRLTEERDSOEEFEAOCAIVDEN", 3, decrypt=True) == "WEAREDISCOVEREDFLEEATONCE"
    print("1. Lesson examples reproduce: DWWDFN DW GDZQ, IHHWVC SWFRCP, LXFOPV EF RNHR, EVLNX…WIREE")


def round_trips() -> None:
    rng = random.Random(7)  # fixed seed: reproducible test texts and toy keys
    alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz ,.!?-'0123456789é"
    for _ in range(40):
        text = "".join(rng.choice(alphabet) for _ in range(rng.randint(0, 60)))
        assert all(caesar(caesar(text, k), k, decrypt=True) == text for k in range(26))
        assert all(affine(affine(text, a, b), a, b, decrypt=True) == text
                   for a in range(26) if math.gcd(a, 26) == 1 for b in range(26))
        key = "".join(rng.choice("ABCDEFGHIJKLMNOPQRSTUVWXYZ") for _ in range(rng.randint(1, 12)))
        assert vigenere(vigenere(text, key), key, decrypt=True) == text
        column_key = "".join(rng.choice("ABCDEFGHIJ") for _ in range(rng.randint(2, 10)))
        padding = "X" * (-len(letters(text)) % len(column_key))
        assert columnar(columnar(text, column_key), column_key, decrypt=True) == letters(text) + padding
        assert all(rail_fence(rail_fence(text, r), r, decrypt=True) == letters(text) for r in range(2, 9))
    print("2. Round trips pass for all 26 Caesar shifts, all 312 affine keys, random keywords and column keys")


def attacks() -> None:
    plaintext = "Frequency analysis needs no key, only enough ciphertext and a table of English letter counts."
    secret_shift = 1 + secrets.randbelow(25)
    ciphertext = caesar(plaintext, secret_shift)
    best = min(range(26), key=lambda k: chi_squared(caesar(ciphertext, k, decrypt=True)))
    assert best == secret_shift
    # Affine from two known pairs: A -> I gives b; F -> H gives 5a + b = 7 (mod 26).
    b = ord("I") - ord("A")
    a = (ord("H") - ord("A") - b) * pow(5, -1, 26) % 26
    assert (a, b) == (5, 8) and affine("AF", a, b) == "IH"
    # Kasiski: the repeated trigram DLC sits 9 letters apart, so the key length divides 9.
    c = letters(vigenere("THE SUN AND THE MOON", "KEY"))
    places = [i for i in range(len(c) - 2) if c[i:i + 3] == "DLC"]
    assert places[1] - places[0] == 9 and 9 % len("KEY") == 0
    # Transposition keeps the letter counts of the plaintext exactly.
    t = "WE ARE DISCOVERED FLEE AT ONCE"
    assert Counter(rail_fence(t, 3)) == Counter(letters(t))
    print("3. Broken: Caesar shift", secret_shift, "found by chi-squared; affine key (5, 8) from two letter pairs;",
          "Kasiski distance 9; transposition keeps letter counts")


def what_to_use_instead() -> None:
    key = AESGCM.generate_key(bit_length=256)
    nonce = secrets.token_bytes(12)  # unique per message under one key
    sealed = AESGCM(key).encrypt(nonce, b"ATTACK AT DAWN", b"header")
    assert AESGCM(key).decrypt(nonce, sealed, b"header") == b"ATTACK AT DAWN"
    print("4. Real systems use an authenticated cipher such as AES-256-GCM:", len(sealed), "bytes of ciphertext and tag")


if __name__ == "__main__":
    lesson_examples()
    round_trips()
    attacks()
    what_to_use_instead()
    print("PASS crypto-classical-ciphers")
