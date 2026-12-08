"""Add build/exlib_extra.py (EXTRA rows, ALIAS map) to an existing js/exlib.js in place.
Usage: python3 build/patch_exlib.py js/exlib.js   (safe to re-run: existing ids are skipped)"""
import json, re, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from exlib_extra import EXTRA, ALIAS

path = sys.argv[1]
text = open(path).read()
head, body = text.split('window.GriffinExLib = ', 1)
lib = json.loads(body.rstrip().rstrip(';'))
MUS, EQ = lib['muscles'], lib['equipment']
slug = lambda s: re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')
ids = {r[0] for r in lib['rows']}
added = 0
for name, eq, mech, force, lv, pri, sec in EXTRA:
    sid = slug(name)
    if sid in ids:
        continue
    ids.add(sid); added += 1
    lib['rows'].append([sid, name, EQ.index(eq), mech, force, 0, lv, [MUS.index(m) for m in pri], [MUS.index(m) for m in sec], 1])
missing = [k for k in ALIAS if k not in ids]
if missing:
    sys.exit('alias targets missing: ' + ', '.join(missing))
lib['alias'] = ALIAS
lib['rows'].sort(key=lambda r: r[1].lower())
open(path, 'w').write(head + 'window.GriffinExLib = ' + json.dumps(lib, separators=(',', ':')) + ';\n')
print('added', added, 'rows;', len(lib['rows']), 'total;', len(ALIAS), 'aliased entries')
