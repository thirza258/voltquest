"""Post-quantum migration triage (VoltQuest course crypto-post-quantum).

Production-oriented parts use pyca/cryptography (>= 50): real X25519, Ed25519, RSA-3072, ML-KEM-768 and
ML-DSA-65 keys, checked against RFC 7748 Section 6.1 and the FIPS 203 / FIPS 204 size tables, and an
inventory triage that applies Mosca's inequality and the NIST IR 8547 (final, October 2026) dates.

TOY PART: the order finding for N = 91 uses classical brute force in place of the quantum step of
Shor's algorithm. It only works for tiny numbers and shows the classical post-processing, nothing more.

Run: python3 crypto-post-quantum.py   (no network, writes no files)
"""
import math

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ed25519, mldsa, mlkem, rsa, x25519

DEPRECATED_AFTER = 2030   # NIST IR 8547: quantum-vulnerable public-key algorithms deprecated after 2030
DISALLOWED_AFTER = 2035   # ... and disallowed under NIST standards after 2035
VULNERABLE = {"RSA", "DH", "ECDH", "ECDSA", "EDDSA", "X25519"}
RESISTANT = {"AES", "SHA-2", "SHA-3", "HMAC", "ML-KEM", "ML-DSA", "SLH-DSA"}


def x25519_rfc7748():
    """RFC 7748 Section 6.1: Alice's and Bob's keys and their shared secret."""
    alice = x25519.X25519PrivateKey.from_private_bytes(bytes.fromhex(
        "77076d0a7318a57d3c16c17251b26645df4c2f87ebc0992ab177fba51db92c2a"))
    bob = x25519.X25519PrivateKey.from_private_bytes(bytes.fromhex(
        "5dab087e624a8a4b79e17f8b83800ee66f3bb1292618b6fd1c2f8b27ff88e0eb"))
    assert alice.public_key().public_bytes_raw().hex() == (
        "8520f0098930a754748b7ddcb43ef75a0dbf3a0d26381af4eba4a98eaa9b4e6a")
    shared = alice.exchange(bob.public_key())
    assert shared == bob.exchange(alice.public_key())
    assert shared.hex() == "4a5d9d5ba4ce2de1728e3bf480350f25e07e21c947d19e3376f09b3c1e161742"
    return len(alice.public_key().public_bytes_raw())


def measured_sizes():
    """Bytes on the wire for one key establishment and one signature, from real keys."""
    message = b"wire transfer #4471 approved"
    sizes = {"X25519": (x25519_rfc7748(), 32)}

    kem = mlkem.MLKEM768PrivateKey.generate()
    shared, ciphertext = kem.public_key().encapsulate()
    assert kem.decapsulate(ciphertext) == shared and len(shared) == 32
    sizes["ML-KEM-768"] = (len(kem.public_key().public_bytes_raw()), len(ciphertext))

    rsa_key = rsa.generate_private_key(public_exponent=65537, key_size=3072)
    rsa_der = rsa_key.public_key().public_bytes(serialization.Encoding.DER,
                                                serialization.PublicFormat.SubjectPublicKeyInfo)
    sizes["RSA-3072 (OAEP)"] = (len(rsa_der), rsa_key.key_size // 8)

    ed = ed25519.Ed25519PrivateKey.generate()
    ed_signature = ed.sign(message)
    ed.public_key().verify(ed_signature, message)
    sizes["Ed25519"] = (len(ed.public_key().public_bytes_raw()), len(ed_signature))

    dsa = mldsa.MLDSA65PrivateKey.generate()
    dsa_signature = dsa.sign(message)
    dsa.public_key().verify(dsa_signature, message)
    sizes["ML-DSA-65"] = (len(dsa.public_key().public_bytes_raw()), len(dsa_signature))

    # Published sizes: FIPS 203 Table 3 (ek 1184, ct 1088) and FIPS 204 Table 2 (pk 1952, sig 3309).
    assert sizes["ML-KEM-768"] == (1184, 1088)
    assert sizes["ML-DSA-65"] == (1952, 3309)
    assert sizes["Ed25519"] == (32, 64)
    assert sizes["RSA-3072 (OAEP)"] == (422, 384)   # SubjectPublicKeyInfo DER, ciphertext = modulus size
    return sizes


def triage(asset, this_year):
    """Mosca's inequality plus the IR 8547 deadline for one inventory entry.

    For confidentiality, x is how long the data must stay secret. For a signature, x is how long verifiers
    (devices in service, archived documents) must be able to rely on it.
    """
    years = (asset["shelf_life"], asset["migration_years"], asset["threat_years"])
    if not all(isinstance(v, (int, float)) and math.isfinite(v) and v >= 0 for v in years):
        return "invalid", "years must be numbers of at least 0"
    x, y, z = years
    family = asset["algorithm"].upper()
    if family in RESISTANT:
        return "keep", "not broken by Shor's algorithm; check the Grover margin (prefer 256-bit keys for long-lived data)"
    if family not in VULNERABLE:
        return "review", "unknown family: classify it by hand"
    if x + y > z:
        if asset.get("purpose") == "signature":
            # Signatures are not harvested: the risk is relying on them (devices, archives) after a CRQC exists.
            return "migrate-now", "x + y = %g > z = %g: verifiers still trust these signatures after the threat" % (x + y, z)
        return "migrate-now", "x + y = %g > z = %g: harvest now, decrypt later already applies" % (x + y, z)
    if this_year + y > DISALLOWED_AFTER:
        return "migrate-now", "a %g-year migration started in %d ends after the %d disallowance" % (y, this_year, DISALLOWED_AFTER)
    return "plan", "x + y = %g <= z = %g; finish before %d" % (x + y, z, DISALLOWED_AFTER)


def toy_order(a, n):
    """TOY: brute-force order of a modulo n (the quantum computer's job in Shor's algorithm)."""
    value, r = a % n, 1
    while value != 1:
        value, r = value * a % n, r + 1
    return r


def toy_shor_factor(n, a):
    assert math.gcd(a, n) == 1
    r = toy_order(a, n)
    half = pow(a, r // 2, n)
    if r % 2 or half == n - 1:
        return None   # unlucky base: pick another a
    return r, half, math.gcd(half - 1, n), math.gcd(half + 1, n)


def main():
    sizes = measured_sizes()
    print("Bytes on the wire (public key, ciphertext or signature):")
    for name, (public, other) in sizes.items():
        print("  %-16s %5d  %5d" % (name, public, other))

    inventory = [
        {"name": "customer archive", "algorithm": "RSA", "shelf_life": 25, "migration_years": 6, "threat_years": 12},
        {"name": "branch VPN", "algorithm": "DH", "shelf_life": 1, "migration_years": 3, "threat_years": 12},
        {"name": "ATM firmware", "algorithm": "ECDSA", "purpose": "signature", "shelf_life": 15, "migration_years": 4,
         "threat_years": 12},
        {"name": "backups", "algorithm": "AES", "shelf_life": 25, "migration_years": 0, "threat_years": 12},
        {"name": "old tokens", "algorithm": "SHA-1", "shelf_life": 1, "migration_years": 1, "threat_years": 12},
        {"name": "mainframe link", "algorithm": "ECDH", "shelf_life": 1, "migration_years": 10, "threat_years": 12},
    ]
    verdicts = {item["name"]: triage(item, this_year=2026) for item in inventory}
    print("Inventory triage (this year 2026, IR 8547: deprecated after %d, disallowed after %d):"
          % (DEPRECATED_AFTER, DISALLOWED_AFTER))
    for name, (action, reason) in verdicts.items():
        print("  %-16s %-12s %s" % (name, action, reason))
    assert [v[0] for v in verdicts.values()] == ["migrate-now", "plan", "migrate-now", "keep", "review", "migrate-now"]
    assert triage({"name": "edge", "algorithm": "DH", "shelf_life": 7, "migration_years": 5, "threat_years": 12}, 2026)[0] == "plan"

    r, half, p, q = toy_shor_factor(91, 3)
    assert (r, half, p, q) == (6, 27, 13, 7) and p * q == 91
    print("Toy order finding: order of 3 mod 91 is %d, 3^%d mod 91 = %d, gcds %d and %d" % (r, r // 2, half, p, q))

    grover = math.pi / 4 * 2 ** 64
    instances = 2 ** 128 // 2 ** 80          # each instance limited to 2^40 iterations
    assert instances == 2 ** 48 and instances * 2 ** 40 == 2 ** 88
    print("Grover on AES-128: about %.2e sequential iterations; with a 2^40 depth limit, 2^48 instances "
          "and 2^88 iterations in total" % grover)
    print("PASS crypto-post-quantum")


if __name__ == "__main__":
    main()
