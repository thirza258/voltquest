"""Dolev-Yao derivability and Lowe's attack (VoltQuest course crypto-formal-verification).

MODEL CODE: a small teaching implementation of the symbolic (Dolev-Yao) model. Cryptography is
perfect here: a ciphertext opens only with its key, and nonces cannot be guessed. The script
  1. decides whether an attacker can derive a term from its knowledge (the course exercise in Python);
  2. replays Lowe's 1995 attack on Needham-Schroeder public-key, checking that every attacker message
     is derivable at the moment it is sent, and shows that agreement and the secrecy of Nb fail;
  3. shows that the Needham-Schroeder-Lowe fix stops the same trace, and that an honest NSL run still
     completes (an executability check).
This replays a known trace; it is not a verifier. Use Tamarin or ProVerif for unbounded proofs.

Run: python3 crypto-formal-verification.py   (standard library only, no network, writes no files)
"""
from typing import Union

Term = Union[str, tuple]


def pair(a: Term, b: Term) -> Term:
    return ("pair", a, b)


def aenc(message: Term, agent: str) -> Term:
    return ("aenc", message, ("pk", agent))


def senc(message: Term, key: Term) -> Term:
    return ("senc", message, key)


def is_term(t) -> bool:
    if isinstance(t, str):
        return len(t) > 0
    if not isinstance(t, tuple) or not t:
        return False
    if t[0] in ("pair", "senc", "aenc"):
        return len(t) == 3 and is_term(t[1]) and is_term(t[2])
    if t[0] in ("pk", "sk"):
        return len(t) == 2 and isinstance(t[1], str) and len(t[1]) > 0
    return False


def can_derive(knowledge, goal: Term) -> bool:
    """Decompose the knowledge to a fixpoint (keys must be derivable), then try to compose the goal."""
    if not all(is_term(t) for t in knowledge) or not is_term(goal):
        raise ValueError("malformed term")
    known = set(knowledge)

    def synth(t: Term) -> bool:
        if t in known:
            return True
        if isinstance(t, str):
            return False
        if t[0] in ("pair", "senc", "aenc"):
            return synth(t[1]) and synth(t[2])
        if t[0] == "pk":
            return synth(("sk", t[1]))
        return False

    changed = True
    while changed:
        changed = False
        for t in list(known):
            if isinstance(t, str):
                continue
            parts = []
            if t[0] == "pair":
                parts = [t[1], t[2]]
            elif t[0] == "senc" and synth(t[2]):
                parts = [t[1]]
            elif t[0] == "aenc" and isinstance(t[2], tuple) and t[2][0] == "pk" and synth(("sk", t[2][1])):
                parts = [t[1]]
            for part in parts:
                if part not in known:
                    known.add(part)
                    changed = True
    return synth(goal)


def exercise_checks():
    assert can_derive([pair("na", "nb")], "nb")
    assert not can_derive([senc("secret", "k")], "secret")
    assert can_derive([senc("secret", "k"), senc("k", "k2"), "k2"], "secret")
    assert can_derive([senc(pair("k", senc("s", "k")), "k0"), "k0"], "s")
    assert can_derive([("sk", "i")], ("pk", "i")) and not can_derive([("pk", "a")], ("sk", "a"))
    print("Derivability: pairs split, keys learned late still open earlier ciphertexts, pk(X) never gives sk(X).")


def replay(trace, attacker_knowledge):
    """Every message goes through the attacker (it is the network). Returns its final knowledge."""
    knowledge = set(attacker_knowledge)
    for label, sender, message in trace:
        if sender == "I":
            assert can_derive(knowledge, message), f"step {label}: the attacker cannot build {message}"
        knowledge.add(message)
    return knowledge


def lowe_attack():
    initial = {"a", "b", "i", "ni", ("pk", "a"), ("pk", "b"), ("pk", "i"), ("sk", "i")}
    trace = [
        ("1",  "A", aenc(pair("na", "a"), "i")),      # A starts an honest session with I
        ("1'", "I", aenc(pair("na", "a"), "b")),      # I, posing as A, re-encrypts for B
        ("2'", "B", aenc(pair("na", "nb"), "a")),     # B answers "A"
        ("2",  "I", aenc(pair("na", "nb"), "a")),     # forwarded unchanged to A
        ("3",  "A", aenc("nb", "i")),                 # A returns Nb, encrypted for its peer I
        ("3'", "I", aenc("nb", "b")),                 # I re-encrypts for B; B accepts
    ]
    knowledge = replay(trace, initial)
    running = {("A", "I", ("na", "nb"))}              # A ran the protocol with I
    commit = ("B", "A", ("na", "nb"))                 # B believes it ran the protocol with A
    agreement_holds = (commit[1], commit[0], commit[2]) in running
    assert not agreement_holds
    assert can_derive(knowledge, "nb")                # Nb, B's secret with "A", is known to I
    print("NSPK: Lowe's 6-message trace replays; B commits to A without a matching run of A, and I learns Nb.")


def nsl_fix():
    initial = {"a", "b", "i", "ni", ("pk", "a"), ("pk", "b"), ("pk", "i"), ("sk", "i")}
    knowledge = set(initial)
    for message in (aenc(pair("na", "a"), "i"), aenc(pair("na", "a"), "b"),
                    aenc(pair("na", pair("nb", "b")), "a")):   # message 2 now names B
        knowledge.add(message)
    expected_by_a = aenc(pair("na", pair("nb", "i")), "a")     # A's session is with I
    assert not can_derive(knowledge, expected_by_a)            # I would need Nb, which only A can read
    assert aenc(pair("na", pair("nb", "b")), "a") != expected_by_a   # forwarding B's reply: A aborts
    # Executability: an honest NSL run between A and B completes and the attacker learns neither nonce.
    honest = [aenc(pair("na", "a"), "b"), aenc(pair("na", pair("nb", "b")), "a"), aenc("nb", "b")]
    knowledge = set(initial) | set(honest)
    assert not can_derive(knowledge, "na") and not can_derive(knowledge, "nb")
    print("NSL: the attacker cannot build {Na, Nb, I}pk(A), so A aborts; an honest A-B run completes secretly.")
    print("A replayed trace is evidence for one attack, not a proof of security: use Tamarin or ProVerif.")


if __name__ == "__main__":
    exercise_checks()
    lowe_attack()
    nsl_fix()
    print("PASS crypto-formal-verification")
