"""Frequency Analysis and Cryptanalysis Fundamentals: statistics that break classical ciphers.

TOY CODE. Companion for the VoltQuest course crypto-cryptanalysis-basics. It implements the classical
attacks of the course with the Python standard library: chi-squared ranking of Caesar shifts, the index
of coincidence, Vigenère key-length detection and column-by-column key recovery, a known-plaintext
attack and a chosen-plaintext attack. The ciphers attacked here are toys and give no security. The last
section shows why modern encryption resists the same attacks: AES-256-GCM from pyca/cryptography
(pip install 'cryptography>=50') is randomized, so equal plaintexts give different ciphertexts.
Offline, no files written, well under a second.
"""

import math
import secrets
from collections import Counter

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

# Letter frequencies of English in percent (Lewand, Cryptological Mathematics, 2000), A to Z.
ENGLISH = [8.167, 1.492, 2.782, 4.253, 12.702, 2.228, 2.015, 6.094, 6.966, 0.153, 0.772, 4.025, 2.406,
           6.749, 7.507, 1.929, 0.095, 5.987, 6.327, 9.056, 2.758, 0.978, 2.360, 0.150, 1.974, 0.074]

TEXT = (
    "Cryptanalysis is the study of how ciphers fail. A cipher that keeps the statistics of the language "
    "gives the analyst a foothold, because the common letters of the plaintext remain common in the "
    "ciphertext. The analyst counts letters, compares the counts with a table for the language, and tests "
    "each guess against the words that appear. Short texts make the work harder, but a few hundred letters "
    "are usually enough to recover the key of any classical cipher, which is why modern ciphers are built "
    "so that the ciphertext looks random to anyone without the key."
)


def letters(text: str) -> str:
    return "".join(ch for ch in text.upper() if "A" <= ch <= "Z")


def shift_letters(text: str, shifts: list[int]) -> str:
    """Shift A-Z and a-z by the repeating list of shifts; case and other characters are kept."""
    out, position = [], 0
    for ch in text:
        if "A" <= ch <= "Z" or "a" <= ch <= "z":
            base = ord("A") if ch <= "Z" else ord("a")
            out.append(chr(base + (ord(ch) - base + shifts[position % len(shifts)]) % 26))
            position += 1
        else:
            out.append(ch)
    return "".join(out)


def vigenere(text: str, key: str, decrypt: bool = False) -> str:
    sign = -1 if decrypt else 1
    return shift_letters(text, [sign * (ord(ch) - 65) for ch in letters(key)])


def chi_squared(text: str) -> float:
    counts, total = Counter(letters(text)), len(letters(text))
    return sum((counts[chr(65 + i)] - p / 100 * total) ** 2 / (p / 100 * total) for i, p in enumerate(ENGLISH))


def index_of_coincidence(text: str) -> float:
    counts, total = Counter(letters(text)), len(letters(text))
    return sum(n * (n - 1) for n in counts.values()) / (total * (total - 1))


def rank_caesar(ciphertext: str) -> list[tuple[float, int]]:
    return sorted((chi_squared(shift_letters(ciphertext, [-k])), k) for k in range(26))


def caesar_attack() -> None:
    ciphertext = "DBECD DRO GRYVO RSCDYQBKW, XYD YXO VODDOB"
    top = Counter(letters(ciphertext)).most_common(1)[0][0]
    assert (ord(top) - ord("E")) % 26 == 25  # the rule "commonest letter = E" would pick shift 25
    ranking = rank_caesar(ciphertext)
    assert ranking[0][1] == 10 and round(ranking[0][0], 1) == 15.0 and round(ranking[1][0], 1) == 83.9
    assert shift_letters(ciphertext, [-10]) == "TRUST THE WHOLE HISTOGRAM, NOT ONE LETTER"
    secret_shift = 1 + secrets.randbelow(25)
    assert rank_caesar(shift_letters(TEXT, [secret_shift]))[0][1] == secret_shift
    print("1. Chi-squared picks shift 10 (score 15.0, next 83.9) where 'commonest letter = E' picks 25;",
          "a random shift", secret_shift, "is recovered too")


def index_of_coincidence_demo() -> None:
    assert abs(index_of_coincidence("BANANA") - 8 / 30) < 1e-12
    plain = index_of_coincidence(TEXT)
    caesar = index_of_coincidence(shift_letters(TEXT, [11]))
    poly = index_of_coincidence(vigenere(TEXT, "LANTERN"))
    assert abs(plain - caesar) < 1e-12  # substitution renames letters, the IoC is unchanged
    assert plain > 0.06 and poly < 0.05
    print(f"2. IoC: plaintext {plain:.3f}, Caesar {caesar:.3f} (unchanged), Vigenère LANTERN {poly:.3f};",
          f"uniform {1 / 26:.3f}")


def vigenere_attack() -> None:
    key = "LANTERN"
    stream = letters(vigenere(TEXT, key))
    scores = {}
    for length in range(1, 13):
        columns = [stream[c::length] for c in range(length)]
        scores[length] = sum(index_of_coincidence(column) for column in columns) / length
    best = max(scores.values())
    found_length = min(length for length, score in scores.items() if score >= 0.9 * best and score > 0.055)
    assert found_length == len(key)
    recovered = "".join(chr(65 + rank_caesar(stream[c::found_length])[0][1]) for c in range(found_length))
    assert recovered == key
    print("3. Vigenère: average column IoC peaks at length", found_length,
          f"({scores[found_length]:.3f}); chi-squared per column gives the key", recovered)


def known_plaintext() -> None:
    ciphertext = "ZHZQAVUT RSFZCEJ NCEKAP BH GPEI GCLY"
    crib = "SHIPMENT"
    keystream = "".join(chr(65 + (ord(c) - ord(p)) % 26) for c, p in zip(letters(ciphertext), crib))
    assert keystream == "HARBORHA"  # the key repeats after 6 letters
    assert vigenere(ciphertext, keystream[:6], decrypt=True) == "SHIPMENT ARRIVES MONDAY AT PIER FOUR"
    print("4. Known plaintext: the crib SHIPMENT gives the key stream", keystream, "so the key is HARBOR")


def chosen_plaintext() -> None:
    secret_key = "".join(secrets.choice("ABCDEFGHIJKLMNOPQRSTUVWXYZ") for _ in range(9))

    def oracle(plaintext: str) -> str:  # the attacker may submit text but never sees the key
        return vigenere(plaintext, secret_key)

    leaked = oracle("A" * 18)
    assert leaked == secret_key * 2  # A is the shift 0, so the output is the key itself
    assert oracle("YES") == oracle("YES")  # deterministic: a guess can be confirmed by encrypting it
    print("5. Chosen plaintext: encrypting AAAA… returns the secret key", leaked[:9], "and repeats it")


def randomized_encryption() -> None:
    aead = AESGCM(AESGCM.generate_key(bit_length=256))
    first_nonce, second_nonce = secrets.token_bytes(12), secrets.token_bytes(12)  # never reuse a nonce
    first = aead.encrypt(first_nonce, b"YES", None)
    second = aead.encrypt(second_nonce, b"YES", None)
    assert first != second
    assert aead.decrypt(first_nonce, first, None) == aead.decrypt(second_nonce, second, None) == b"YES"
    print("6. AES-256-GCM with fresh nonces: two encryptions of YES differ, so comparing guesses reveals nothing")


if __name__ == "__main__":
    assert math.isclose(sum(ENGLISH), 100, abs_tol=0.1)
    caesar_attack()
    index_of_coincidence_demo()
    vigenere_attack()
    known_plaintext()
    chosen_plaintext()
    randomized_encryption()
    print("PASS crypto-cryptanalysis-basics")
