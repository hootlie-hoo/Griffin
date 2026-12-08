"""Build js/exlib.js from free-exercise-db (Unlicense, github.com/yuhonas/free-exercise-db).
Drops stretching / foam-roll entries, keeps names, equipment, mechanic, force, level and muscle mappings,
then appends a few kettlebell / ring variations that the dataset lacks (tagged src 'griffin')."""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from exlib_extra import EXTRA, ALIAS  # common lifts the dataset lacks, and gym-name search aliases

src, out = sys.argv[1], sys.argv[2]
raw = json.load(open(src))
MUS = ['chest', 'shoulders', 'triceps', 'lats', 'middle back', 'traps', 'biceps', 'forearms', 'lower back',
       'abdominals', 'quadriceps', 'hamstrings', 'glutes', 'calves', 'adductors', 'abductors', 'neck']
EQ = ['body only', 'kettlebells', 'dumbbell', 'barbell', 'cable', 'machine', 'bands', 'other', 'medicine ball',
      'exercise ball', 'e-z curl bar', 'rings']
CAT = ['strength', 'powerlifting', 'olympic weightlifting', 'strongman', 'plyometrics', 'cardio']
LV = ['beginner', 'intermediate', 'expert']

def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')

rows, seen = [], set()
for x in raw:
    if x['category'] not in CAT or x.get('equipment') == 'foam roll':
        continue
    eq = x.get('equipment') or 'other'
    if 'ring' in x['name'].lower() and eq == 'other':
        eq = 'rings'
    sid = slug(x['name'])
    if sid in seen:
        continue
    seen.add(sid)
    rows.append([sid, x['name'], EQ.index(eq), {'compound': 1, 'isolation': 2}.get(x.get('mechanic'), 0),
                 {'push': 1, 'pull': 2, 'static': 3}.get(x.get('force'), 0), CAT.index(x['category']),
                 LV.index(x['level']) if x.get('level') in LV else 0,
                 [MUS.index(m) for m in x['primaryMuscles']], [MUS.index(m) for m in x['secondaryMuscles'] if m not in x['primaryMuscles']]])

# Variations missing from the dataset. Muscle maps copy the closest dataset entry (noted per row).
CUSTOM = [
    # name, equipment, mech, force, primary, secondary, based on
    ('Power Pull-Up', 'body only', 1, 2, ['lats'], ['biceps', 'middle back'], 'Pullups'),
    ('Single-Arm Kettlebell Overhead Press', 'kettlebells', 1, 1, ['shoulders'], ['triceps'], 'Two-Arm Kettlebell Military Press'),
    ('Weighted Decline Push-Up (KB Handles)', 'kettlebells', 1, 1, ['chest'], ['shoulders', 'triceps'], 'Push-Ups With Feet Elevated'),
    ('Kettlebell Handle Push-Up', 'kettlebells', 1, 1, ['chest'], ['shoulders', 'triceps'], 'Pushups'),
    ('Weighted Push-Up', 'other', 1, 1, ['chest'], ['shoulders', 'triceps'], 'Pushups'),
    ('Two-Arm Kettlebell Swing', 'kettlebells', 1, 2, ['hamstrings'], ['calves', 'glutes', 'lower back', 'shoulders'], 'One-Arm Kettlebell Swings'),
    ('Kettlebell Split Squat', 'kettlebells', 1, 1, ['quadriceps'], ['glutes', 'hamstrings', 'calves'], 'Goblet Squat'),
    ('Weighted Ring Dips', 'rings', 1, 1, ['triceps'], ['chest', 'shoulders'], 'Ring Dips'),
    ('Two-Hand Kettlebell Curl', 'kettlebells', 2, 2, ['biceps'], ['forearms'], 'Dumbbell Alternate Bicep Curl'),
    ('Ring Push-Up', 'rings', 1, 1, ['chest'], ['shoulders', 'triceps'], 'Suspended Push-Up'),
    ('Ring Row', 'rings', 1, 2, ['middle back'], ['lats', 'biceps'], 'Inverted Row'),
    ('Kettlebell Lunge', 'kettlebells', 1, 1, ['quadriceps'], ['glutes', 'hamstrings', 'calves'], 'Dumbbell Lunges'),
    ('Kettlebell B-Stance RDL', 'kettlebells', 1, 2, ['hamstrings'], ['glutes', 'lower back'], 'Romanian Deadlift'),
    ('Kettlebell Lateral Squat', 'kettlebells', 1, 1, ['quadriceps'], ['adductors', 'glutes', 'hamstrings'], 'Goblet Squat'),
    ('Weighted Hip Bridge', 'other', 1, 1, ['glutes'], ['hamstrings', 'calves'], 'Barbell Glute Bridge'),
    ('Decline Ring Push-Up', 'rings', 1, 1, ['chest'], ['shoulders', 'triceps'], 'Push-Ups With Feet Elevated'),
    ('Kettlebell Floor Press', 'kettlebells', 1, 1, ['chest'], ['shoulders', 'triceps'], 'One-Arm Kettlebell Floor Press'),
    ('Single-Leg Push-Up', 'body only', 1, 1, ['chest'], ['shoulders', 'triceps', 'abdominals'], 'Pushups'),
    ('Decline Single-Leg Push-Up', 'body only', 1, 1, ['chest'], ['shoulders', 'triceps', 'abdominals'], 'Push-Ups With Feet Elevated'),
]
for name, eq, mech, force, pri, sec, _ in CUSTOM:
    sid = slug(name)
    if sid in seen:
        continue
    seen.add(sid)
    rows.append([sid, name, EQ.index(eq), mech, force, 0, 1, [MUS.index(m) for m in pri], [MUS.index(m) for m in sec], 1])

for name, eq, mech, force, lv, pri, sec in EXTRA:
    sid = slug(name)
    if sid in seen:
        continue
    seen.add(sid)
    rows.append([sid, name, EQ.index(eq), mech, force, 0, lv, [MUS.index(m) for m in pri], [MUS.index(m) for m in sec], 1])

rows.sort(key=lambda r: r[1].lower())
js = ('// Exercise library: free-exercise-db (public domain, Unlicense; github.com/yuhonas/free-exercise-db),\n'
      '// stretching removed, plus kettlebell / ring variations and common gym lifts (last field 1 = added by Griffin); alias = extra search names.\n'
      '// Row: [id, name, equipment, mechanic 1 compound / 2 isolation, force 1 push / 2 pull / 3 static, category, level, primary[], secondary[], custom]\n'
      'window.GriffinExLib = ' + json.dumps({'muscles': MUS, 'equipment': EQ, 'categories': CAT, 'levels': LV, 'rows': rows, 'alias': {k: v for k, v in ALIAS.items() if k in seen}}, separators=(',', ':')) + ';\n')
open(out, 'w').write(js)
print(len(rows), 'exercises,', len(js) // 1024, 'KB')
