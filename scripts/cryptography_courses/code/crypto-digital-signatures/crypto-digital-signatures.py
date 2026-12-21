"""Digital signatures companion for the VoltQuest course crypto-digital-signatures.

Production-oriented: every signature is made and checked by pyca/cryptography
(pip install 'cryptography>=50'). Ed25519 is checked against RFC 8032 section 7.1, deterministic ECDSA
P-256 against RFC 6979 appendix A.2.5, and RSA-PSS uses a fresh 3072-bit key. The test-vector keys are
published values: never sign anything real with them. No files are written and no network is used.

RSA, ECDSA and EdDSA are quantum-vulnerable (NIST IR 8547: deprecated after 2030, disallowed after 2035);
ML-DSA (FIPS 204) is the post-quantum replacement.
"""

import base64
import hashlib

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, ed25519, padding, rsa
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature

RAW = (serialization.Encoding.Raw, serialization.PublicFormat.Raw)

# RFC 8032 section 7.1: (secret key, public key, message, signature), all hex.
RFC8032 = [
    ("9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
     "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "",
     "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46b"
     "d25bf5f0595bbe24655141438e7a100b"),
    ("4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb",
     "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", "72",
     "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c"
     "387b2eaeb4302aeeb00d291612bb0c00"),
    ("c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7",
     "fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025", "af82",
     "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc659"
     "4a7c15e9716ed28dc027beceea1ec40a"),
]


def rejects(verify) -> bool:
    try:
        verify()
    except InvalidSignature:
        return True
    return False


def ed25519_vectors() -> None:
    for number, (secret, public, message, signature) in enumerate(RFC8032, start=1):
        key = ed25519.Ed25519PrivateKey.from_private_bytes(bytes.fromhex(secret))
        assert key.public_key().public_bytes(*RAW).hex() == public
        made = key.sign(bytes.fromhex(message))
        assert made.hex() == signature and key.sign(bytes.fromhex(message)) == made  # deterministic
        key.public_key().verify(made, bytes.fromhex(message))
    print("Ed25519 RFC 8032 TEST 1-3: public keys and 64-byte signatures match; signing twice gives the same bytes")

    public = ed25519.Ed25519PublicKey.from_public_bytes(bytes.fromhex(RFC8032[1][1]))
    signature = bytes.fromhex(RFC8032[1][3])
    flipped = bytearray(signature)
    flipped[0] ^= 0x01
    other_key = ed25519.Ed25519PublicKey.from_public_bytes(bytes.fromhex(RFC8032[2][1]))
    assert rejects(lambda: public.verify(signature, bytes.fromhex("73")))
    assert rejects(lambda: public.verify(bytes(flipped), bytes.fromhex("72")))
    assert rejects(lambda: other_key.verify(signature, bytes.fromhex("72")))
    print("tampering rejected: changed message, flipped signature bit, wrong public key")


def ecdsa_p256() -> None:
    # RFC 6979 A.2.5: P-256 with SHA-256 and deterministic nonces.
    x = int("C9AFA9D845BA75166B5C215767B1D6934E50C3DB36E89B127B8A622B120F6721", 16)
    key = ec.derive_private_key(x, ec.SECP256R1())
    numbers = key.public_key().public_numbers()
    assert numbers.x == int("60FED4BA255A9D31C961EB74C6356D68C049B8923B61FA6CE669622E60F29FB6", 16)
    assert numbers.y == int("7903FE1008B8BC99A41AE9E95628BC64F2F1B20C2D7E9F5177A3C294D4462299", 16)
    expected = {
        b"sample": ("EFD48B2AACB6A8FD1140DD9CD45E81D69D2C877B56AAF991C34D0EA84EAF3716",
                    "F7CB1C942D657C41D436C7A1B6E29F65F3E900DBB9AFF4064DC4AB2F843ACDA8"),
        b"test": ("F1ABB023518351CD71D881567B1EA663ED3EFCF6C5132B354F28D3B0B7D38367",
                  "019F4113742A2B14BD25926B49C649155F267E60D3814B4C0CC84250E46F0083"),
    }
    for message, (r_hex, s_hex) in expected.items():
        signature = key.sign(message, ec.ECDSA(hashes.SHA256(), deterministic_signing=True))
        assert decode_dss_signature(signature) == (int(r_hex, 16), int(s_hex, 16))
        key.public_key().verify(signature, message, ec.ECDSA(hashes.SHA256()))
    print("ECDSA P-256 RFC 6979 A.2.5: deterministic (r, s) for 'sample' and 'test' match")

    fresh = ec.generate_private_key(ec.SECP256R1())
    document = b"Delivery note 118, Orchard Lane Bakery"
    first = fresh.sign(document, ec.ECDSA(hashes.SHA256()))
    second = fresh.sign(document, ec.ECDSA(hashes.SHA256()))
    assert first != second and decode_dss_signature(first)[0] != decode_dss_signature(second)[0]
    for signature in (first, second):
        fresh.public_key().verify(signature, document, ec.ECDSA(hashes.SHA256()))
    print(f"random-nonce ECDSA: two different DER signatures ({len(first)} and {len(second)} bytes), both valid")


def rsa_pss() -> None:
    key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    pss = padding.PSS(mgf=padding.MGF1(hashes.SHA256()), salt_length=padding.PSS.DIGEST_LENGTH)
    document = b"Firmware 4.2 for Riverbend Water Works pumps"
    signature = key.sign(document, pss, hashes.SHA256())
    assert len(signature) == 384 and signature != key.sign(document, pss, hashes.SHA256())  # salted
    key.public_key().verify(signature, document, pss, hashes.SHA256())
    assert rejects(lambda: key.public_key().verify(signature, document + b".", pss, hashes.SHA256()))
    print("RSA-3072-PSS-SHA256: 384-byte salted signatures, a changed document is rejected")


def fingerprints() -> None:
    public = ed25519.Ed25519PublicKey.from_public_bytes(bytes.fromhex(RFC8032[0][1]))
    raw = public.public_bytes(*RAW)
    assert hashlib.sha256(raw).hexdigest() == "21fe31dfa154a261626bf854046fd2271b7bed4b6abe45aa58877ef47f9721b9"
    openssh = public.public_bytes(serialization.Encoding.OpenSSH, serialization.PublicFormat.OpenSSH).decode()
    blob = base64.b64decode(openssh.split()[1])
    fingerprint = "SHA256:" + base64.b64encode(hashlib.sha256(blob).digest()).decode().rstrip("=")
    assert fingerprint == "SHA256:bbXpuKG6zhzdmnxq256TlqzFBzRl2f6OOg722cYNbU8"
    print("fingerprints of the RFC 8032 TEST 1 key: raw", hashlib.sha256(raw).hexdigest()[:16] + "...,", fingerprint)


def main() -> None:
    ed25519_vectors()
    ecdsa_p256()
    rsa_pss()
    fingerprints()
    print("PASS crypto-digital-signatures")


if __name__ == "__main__":
    main()
