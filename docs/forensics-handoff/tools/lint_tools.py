"""Checks scripts/forensics_courses/tools.py (or the file named as argument) against docs/forensics-handoff/tool-guides.md, the page and the wording rules."""
import importlib.util, json, re, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[3]
sys.path.insert(0, str(ROOT / 'scripts'))
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('draft', sys.argv[1] if len(sys.argv) > 1 else ROOT / 'scripts/forensics_courses/tools.py'); module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
import generate_forensics_json as gen
from forensics_courses import meta
CASES = json.loads((ROOT / 'content/digital-forensics/cases.json').read_text(encoding='utf-8'))['cases']
packs = {c['id'] for c in CASES}
bad = []
def check(ok, where, message):
    if not ok: bad.append(f'{where}: {message}')
KEYS = {'id', 'title', 'use', 'summary', 'license', 'homepage', 'version', 'released', 'checkedAt', 'systems', 'install', 'check', 'exercise', 'differences', 'troubleshooting', 'sources'}
ids = [t['id'] for t in module.TOOLS]
check(ids == [i for i in meta.TOOL_IDS if i in ids], 'TOOLS', 'order or unknown id')
for t in module.TOOLS:
    w = t['id']
    check(set(t) == KEYS, w, f'keys {set(t) ^ KEYS}')
    check(1 <= len(t['use'].split()) <= 8, w, 'use has at most 8 words')
    sentences = [s for s in re.split(r'(?<=[.!?])\s+', t['summary']) if s]
    check(2 <= len(sentences) <= 4, w, f'summary has {len(sentences)} sentences')
    check(re.fullmatch(r'\d{4}-\d\d-\d\d', t['released']), w, 'released')
    check(re.fullmatch(r'\d{4}-\d\d-\d\d', t['checkedAt']), w, 'checkedAt')
    check(set(t['systems']) <= {'windows', 'linux', 'macos'}, w, 'systems')
    systems = [i['system'] for i in t['install']]
    check(len(set(systems)) == len(systems) and set(systems) == set(t['systems']), w, f'one install entry per system {systems} {t["systems"]}')
    check(all(set(i) <= {'system', 'text', 'command'} and len(i['text']) > 60 for i in t['install']), w, 'install entries')
    check(set(t['check']) == {'command', 'expected'}, w, 'check')
    e = t['exercise']
    check(set(e) <= {'pack', 'title', 'steps', 'command', 'expected', 'provenance'} and {'pack', 'title', 'steps', 'expected', 'provenance'} <= set(e), w, 'exercise keys')
    check(5 <= len(e['steps']) <= 8 and len(set(e['steps'])) == len(e['steps']), w, f'{len(e["steps"])} steps')
    if e['pack'] not in packs: print(f'note: {w}: pack {e["pack"]} does not exist yet')
    check(len(t['differences']) >= 3 and len({d['topic'] for d in t['differences']}) == len(t['differences']) and all(set(d) == {'topic', 'lab', 'tool'} for d in t['differences']), w, 'differences')
    check(len(t['troubleshooting']) >= 3 and len({d['problem'] for d in t['troubleshooting']}) == len(t['troubleshooting']) and all(set(d) == {'problem', 'fix'} for d in t['troubleshooting']), w, 'troubleshooting')
    urls = [s['url'] for s in t['sources']]
    check(len(urls) >= 2 and len(set(urls)) == len(urls) and all(u.startswith('https://') for u in urls) and t['homepage'].startswith('https://'), w, 'sources')
    text = json.dumps(t, ensure_ascii=False)
    for pattern in gen.BANNED:
        if m := pattern.search(text): bad.append(f'{w}: banned {m.group(0)}')
    prose = [t['summary'], t['check']['expected'], e['title'], e['provenance'], *e['steps'], *(i['text'] for i in t['install']), *(d[k] for d in t['differences'] for k in d), *(d[k] for d in t['troubleshooting'] for k in d)]
    for ip in gen.PUBLIC_IP.findall(text): bad.append(f'{w}: public address {ip}')
    for p in ('/Users/', 'scratchpad', '/private/tmp', 'C:\\Users\\'):
        check(p not in text, w, f'local detail {p!r}')
    for p in prose:
        check('`' not in p and '**' not in p, w, f'markup in: {p[:60]}')
        check(' – ' not in p and ' — ' not in p, w, f'dash between clauses: {p[:60]}')
        for s in re.split(r'(?<=[.!?])\s+', p):
            n = len(gen.WORD.findall(s))
            if n > 38: print(f'note: {w}: long sentence ({n} words): {s[:90]}')
    check(all(ord(c) < 0x2500 or c in '─│└├┬┴┼' for c in text), w, 'emoji or unusual character')
    # A long line wraps in the page; more than about 200 characters is hard to read.
    for line in e['expected'].splitlines():
        if len(line) > 200: print(f'note: {w}: output line with {len(line)} characters')
print('\n'.join(bad) or f'lint ok: {len(module.TOOLS)} guides, {sum(len(json.dumps(t)) for t in module.TOOLS):,} characters')
sys.exit(bool(bad))
