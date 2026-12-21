"""crypto-beginner-capstone.py - the beginner message workflow twice: as a toy, then done properly.

Run: python3 crypto-beginner-capstone.py   (Python 3.11+, pip install 'cryptography>=50')

Part 1 is TEACHING CODE: Vigenère encryption plus a keyless SHA-256 tag, the design of the toolkit
lab. It is broken on purpose and must never protect real data.
Part 2 does the same job with production-oriented code: a key from the OS CSPRNG, AES-256-GCM from
pyca/cryptography with a fresh 96-bit nonce per message, the sequence number bound as associated
data, and replay rejection. Known-answer tests come from the GCM specification and RFC 4231.
"""

import hashlib
import hmac
import os
import secrets
import string

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

# Relative letter frequencies of English text (percent), used by the frequency attack.
ENGLISH = dict(zip(string.ascii_uppercase, [
    8.2, 1.5, 2.8, 4.3, 12.7, 2.2, 2.0, 6.1, 7.0, 0.15, 0.77, 4.0, 2.4,
    6.7, 7.5, 1.9, 0.095, 6.0, 6.3, 9.1, 2.8, 0.98, 2.4, 0.15, 2.0, 0.074]))


def check(label, condition):
    if not condition:
        raise SystemExit("FAIL: " + label)
    print("ok  " + label)


def vigenere(text, key, decrypt=False):
    """Course 3 rules: shift A-Z and a-z, keep case, copy other characters, key advances on letters."""
    shifts = [ord(ch) - 65 for ch in key.upper() if "A" <= ch <= "Z"]
    out, i = [], 0
    for ch in text:
        if ch in string.ascii_letters:
            base = 65 if ch.isupper() else 97
            shift = -shifts[i % len(shifts)] if decrypt else shifts[i % len(shifts)]
            out.append(chr((ord(ch) - base + shift) % 26 + base))
            i += 1
        else:
            out.append(ch)
    return "".join(out)


def chi_squared(text):
    letters = [ch for ch in text.upper() if ch in ENGLISH]
    total = len(letters)
    return sum((letters.count(ch) - total * p / 100) ** 2 / (total * p / 100) for ch, p in ENGLISH.items())


def crack_caesar(ciphertext):
    """Try all 26 shifts and keep the one whose letter counts look most like English."""
    return min(range(26), key=lambda shift: chi_squared(vigenere(ciphertext, string.ascii_uppercase[shift], decrypt=True)))


def toy_receive(ciphertext, tag, key):
    """Toy receiver: recompute the keyless SHA-256 tag, then decrypt."""
    if hashlib.sha256(ciphertext.encode()).hexdigest() != tag.lower():
        return None
    return vigenere(ciphertext, key, decrypt=True)


class Channel:
    """AES-256-GCM with a sequence number in the associated data; the receiver rejects replays."""

    def __init__(self, key):
        self.aead = AESGCM(key)
        self.next_seq = 0
        self.last_seen = -1

    def seal(self, message):
        header = b"birchwood-v1|seq=%d" % self.next_seq
        nonce = os.urandom(12)  # 96-bit random nonce; SP 800-38D caps this at 2^32 messages per key
        self.next_seq += 1
        return header, nonce, self.aead.encrypt(nonce, message, header)

    def open(self, header, nonce, ciphertext):
        plaintext = self.aead.decrypt(nonce, ciphertext, header)  # raises InvalidTag if anything changed
        seq = int(header.rsplit(b"=", 1)[1])
        if seq <= self.last_seen:
            raise ValueError("replayed or reordered message")
        self.last_seen = seq
        return plaintext


def main():
    print("Part 1: the toy pipeline (Vigenère + keyless SHA-256 tag)")
    message, key = "TRANSFER 100 TO ALICE", "KEY"
    ciphertext = vigenere(message, key)
    tag = hashlib.sha256(ciphertext.encode()).hexdigest()
    check("Vigenère with key KEY gives DVYXWDOV 100 RY EJSGC", ciphertext == "DVYXWDOV 100 RY EJSGC")
    check("tag = SHA-256(ciphertext) = 3a6ac6ca...fd4f",
          tag == "3a6ac6ca1fcd5e6efe33aad95c41b9c15f8b62dce238a023a6dd07df9be0fd4f")
    check("an intact packet is accepted", toy_receive(ciphertext, tag, key) == message)
    altered = ciphertext.replace("100", "900")
    check("a change without a new tag is detected", toy_receive(altered, tag, key) is None)
    forged_tag = hashlib.sha256(altered.encode()).hexdigest()
    check("LIMITATION: the attacker recomputes the keyless tag and TRANSFER 900 TO ALICE is accepted",
          toy_receive(altered, forged_tag, key) == "TRANSFER 900 TO ALICE")
    notice = "MEET THE NEW STUDENTS IN THE LIBRARY AFTER LUNCH AND BRING THE SIGNED FORMS FOR THE SCIENCE TRIP NEXT WEEK"
    check("LIMITATION: a frequency attack recovers a Caesar shift of 3 from a short notice",
          crack_caesar(vigenere(notice, "D")) == 3)
    random_key = "".join(secrets.choice(string.ascii_uppercase) for _ in range(12))
    check("a random 12-letter key (CSPRNG) still leaves the digits readable",
          "100" in vigenere(message, random_key) and vigenere(vigenere(message, random_key), random_key, decrypt=True) == message)

    print("Part 2: the same job with standard primitives")
    kat = AESGCM(bytes(16)).encrypt(bytes(12), bytes(16), None)
    check("AES-128-GCM known answer (GCM specification, test case 2)",
          kat.hex() == "0388dace60b6a392f328c2b971b2fe78" + "ab6e47d42cec13bdf53a67b21257bddf")
    check("HMAC-SHA-256 known answer (RFC 4231, test case 2)",
          hmac.new(b"Jefe", b"what do ya want for nothing?", hashlib.sha256).hexdigest()
          == "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843")
    shared = AESGCM.generate_key(bit_length=256)  # 32 bytes from the OS CSPRNG
    sender, receiver = Channel(shared), Channel(shared)
    first = sender.seal(message.encode())
    check("AES-256-GCM round trip with the sequence number as associated data", receiver.open(*first) == message.encode())
    header, nonce, sealed = sender.seal(b"TRANSFER 250 TO BOB")
    tampered = bytes([sealed[0] ^ 1]) + sealed[1:]
    rejected = []
    for attempt in ((header, nonce, tampered), (b"birchwood-v1|seq=7", nonce, sealed)):
        try:
            receiver.open(*attempt)
        except InvalidTag:
            rejected.append(True)
    check("a flipped ciphertext bit or an edited header is rejected without plaintext", rejected == [True, True])
    check("the untouched message still opens", receiver.open(header, nonce, sealed) == b"TRANSFER 250 TO BOB")
    try:
        receiver.open(*first)
        replay_accepted = True
    except ValueError:
        replay_accepted = False
    check("a replayed old message is rejected by the sequence check", not replay_accepted)
    attacker = Channel(AESGCM.generate_key(bit_length=256))  # the attacker lacks the shared key
    try:
        receiver.open(*attacker.seal(b"TRANSFER 900 TO MALLORY"))
        forged = True
    except InvalidTag:
        forged = False
    check("without the key, an attacker cannot create an acceptable message", not forged)
    print("PASS crypto-beginner-capstone")


if __name__ == "__main__":
    main()
