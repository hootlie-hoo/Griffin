#!/usr/bin/env python3
"""Convert openCalory's food catalog (SQLite, ODbL-1.0) into Griffin's compact foods file.

Usage: python3 build/build_foods.py path/to/food-catalog.db[.gz] [out=data/foods.tsv.gz]

Source: github.com/NathanP278/openCalory, public/data/food-catalog.db.gz. The output is the same
data in another format (a derivative database), so it stays under the Open Database License; see
data/FOODS-LICENSE.md. One food per line, tab separated:
  name, brand, aliases, source, tier, kcal, protein, carbs, fat, fiber, basis, servings, barcodes
Nutrients are per 100 g (basis g) or per 100 ml (basis ml). servings is "label~grams|label~grams".
"""
import gzip, json, os, shutil, sqlite3, sys, tempfile

SRC = {'usda_foundation': 'uf', 'usda_sr_legacy': 'us', 'usda_fndds': 'un', 'usda_branded': 'ub', 'cnf': 'cn', 'openfoodfacts': 'of'}


def clean(s):
    return ' '.join(str(s or '').replace('\t', ' ').replace('\n', ' ').replace('|', '/').replace('~', '-').split())


def num(v):
    v = float(v or 0)
    return ('%.1f' % v).rstrip('0').rstrip('.') if v else '0'


def main():
    src = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.join(os.path.dirname(__file__), '..', 'data', 'foods.tsv.gz')
    tmp = None
    if src.endswith('.gz'):
        tmp = tempfile.NamedTemporaryFile(suffix='.db', delete=False)
        with gzip.open(src, 'rb') as f:
            shutil.copyfileobj(f, tmp)
        tmp.close()
        src = tmp.name
    db = sqlite3.connect(src)
    alias = {}
    for bc, cid in db.execute('select barcode, canonical_id from food_barcode_aliases'):
        alias.setdefault(cid, []).append(bc)
    meta = dict(db.execute('select key, value from catalog_meta'))
    rows = db.execute('select id, barcode, source, accuracy_tier, name, brand, aliases, basis, serving_weight_grams, calories, protein, carbs, fat, fiber, serving_options_json, search_rank from foods order by search_rank desc, accuracy_tier, length(name)')
    lines, n = [], 0
    for (fid, bc, source, tier, name, brand, aliases, basis, swg, k, p, c, f, fib, sopts, rank) in rows:
        k, p, c, f, fib = [float(x or 0) for x in (k, p, c, f, fib)]
        servs = []
        try:
            for o in json.loads(sopts or '[]'):
                if o.get('unit') in ('g', 'oz', 'ml') or not o.get('grams'):
                    continue
                servs.append('%s~%s' % (clean(o.get('label') or o.get('unit')), num(o['grams'])))
        except ValueError:
            pass
        b = 'ml' if basis == 'per100ml' else 'g'
        if basis == 'perServing':
            # store per 100 g using the serving weight; without one, a serving counts as 100 g
            g = float(swg or 0) or 100.0
            m = 100.0 / g
            k, p, c, f, fib = k * m, p * m, c * m, f * m, fib * m
            if not servs:
                servs = ['serving~%s' % num(g)]
        codes = [x for x in [bc] + alias.get(fid, []) if x]
        src_code = SRC.get(source, 'cu')
        al = clean(aliases)[:80]
        lines.append('\t'.join([clean(name), clean(brand), al, src_code, str(int(tier or 4)), num(k), num(p), num(c), num(f), num(fib), b, '|'.join(servs[:4]), ','.join(dict.fromkeys(codes))]))
        n += 1
    head = '#griffin-foods\t%s\t%s\t%d' % (meta.get('version', ''), meta.get('license', 'ODbL-1.0'), n)
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with gzip.open(out, 'wt', encoding='utf-8', compresslevel=9) as f:
        f.write(head + '\n' + '\n'.join(lines) + '\n')
    if tmp:
        os.unlink(tmp.name)
    print('wrote', out, n, 'foods,', os.path.getsize(out), 'bytes')


if __name__ == '__main__':
    main()
