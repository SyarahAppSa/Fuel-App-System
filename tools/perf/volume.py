# يضاعف سجلات جداول مختارة لمحاكاة سنة تشغيل (بيانات تجريبية فقط)
import sqlite3, sys
db, plan = sys.argv[1], dict(x.split('=') for x in sys.argv[2:])
c = sqlite3.connect(db); c.execute('PRAGMA foreign_keys=OFF')
for t, target in plan.items():
    target = int(target)
    cols = [r[1] for r in c.execute(f"pragma table_info('{t}')")]
    pk = [r[1] for r in c.execute(f"pragma table_info('{t}')") if r[5]]
    uniq = set(pk)
    for _, name, u, *_ in c.execute(f"pragma index_list('{t}')"):
        if u: uniq |= {r[2] for r in c.execute(f"pragma index_info('{name}')")}
    types = {r[1]: r[2] for r in c.execute(f"pragma table_info('{t}')")}
    base = c.execute(f'select count(*) from "{t}"').fetchone()[0]
    n = 0
    while base * (n + 1) < target:
        n += 1
        sel = ', '.join((f'"{x}" || \'_v{n}\'' if x in uniq and types[x] == 'TEXT' else (f'"{x}" + {n} * 10000000' if x in uniq else f'"{x}"')) for x in cols)
        c.execute(f'INSERT INTO "{t}" ({", ".join(chr(34)+x+chr(34) for x in cols)}) SELECT {sel} FROM "{t}" WHERE rowid <= {base}')
    c.commit()
    print(t, c.execute(f'select count(*) from "{t}"').fetchone()[0])
