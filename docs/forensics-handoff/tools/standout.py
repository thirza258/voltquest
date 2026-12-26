"""Questions whose correct option may stand out by its form. Usage: python3 docs/forensics-handoff/tools/standout.py [-q] [DF-101 ...]
Without codes it reads all courses; -q prints only the total.
Reads the course modules directly; nothing is written. A hit is a hint, not proof: read the question and decide."""
import importlib, re, sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[3] / 'scripts'))
sys.dont_write_bytecode = True
from forensics_courses.track import TRACK
CLAUSE = re.compile(r"\b(because|so that|since|therefore|which means|which proves|as a result|and so)\b|, so ", re.I)
ABSOLUTE = re.compile(r"\b(always|never|only|every|all|any|no|none|must|cannot|proves?|guarantees?|impossible|certain(ly)?|nobody|nothing|automatically)\b", re.I)
HEDGE = re.compile(r"\b(may|might|can|could|usually|often|likely|unless|depends|probably|possibly|some|not by itself|alone)\b", re.I)
quiet, codes = '-q' in sys.argv, {a for a in sys.argv[1:] if a != '-q'}
total = 0
for row in TRACK:
    if codes and row.code not in codes: continue
    course = importlib.import_module(f"forensics_courses.courses.{row.code.lower().replace('-', '_')}").COURSE
    named = [(f"lesson {n} check", l['check']) for n, l in enumerate(course['lessons'], 1)] + [(f"practice {n}", q) for n, q in enumerate(course['practice'], 1)] + [(f"exam {n}", q) for n, q in enumerate(course['exam'], 1)]
    hits = []
    for name, q in named:
        right, wrong, why = q['correct'], q['wrong'], []
        if not CLAUSE.search(right) and all(CLAUSE.search(w) for w in wrong): why.append('all three wrong options carry a reason clause, the right one does not')
        if CLAUSE.search(right) and not any(CLAUSE.search(w) for w in wrong): why.append('only the right option carries a reason clause')
        if not ABSOLUTE.search(right) and all(ABSOLUTE.search(w) for w in wrong): why.append('all three wrong options use absolute words, the right one does not')
        if HEDGE.search(right) and not any(HEDGE.search(w) for w in wrong): why.append('only the right option is hedged')
        if len(right) > 1.5 * max(map(len, wrong)): why.append('the right option is much longer')
        if len(right) < 0.55 * min(map(len, wrong)): why.append('the right option is much shorter')
        if why: hits.append((name, why, q))
    total += len(hits)
    print(f"{row.code}: {len(hits)} of {len(named)}")
    if not quiet:
        for name, why, q in hits:
            print(f"  {name}: {'; '.join(why)}\n     {q['prompt'][:150]}\n     + {q['correct'][:170]}")
print(total, 'possible give-aways')
