#!/usr/bin/env python3
"""يولّد نموذج EF Core (الكيانات + الإعداد) من مخطط SQLite الحالي لهجوم.
الاستخدام: python3 tools/gen_model.py <sqlite.db> <out_dir>
المخرجات: Entities.g.cs و HojoomDb.Model.g.cs — لا تُعدّل يدويًا، أعد التوليد عند تغيّر المخطط."""
import sqlite3, sys, re, os

db, out = sys.argv[1], sys.argv[2]
c = sqlite3.connect(db)
TS = "strftime('%Y-%m-%dT%H:%M:%fZ','now')"

def pascal(s):
    p = ''.join(w[:1].upper() + w[1:] for w in re.split(r'[_\W]+', s) if w)
    return ('_' + p) if p[:1].isdigit() else p

def checks_of(sql):
    res, i = [], 0
    while True:
        m = re.search(r'\bCHECK\s*\(', sql[i:], re.I)
        if not m: return res
        start = i + m.end(); depth = 1; j = start
        while depth:
            ch = sql[j]
            if ch == "'":
                j = sql.index("'", j + 1)
            elif ch == '(':
                depth += 1
            elif ch == ')':
                depth -= 1
            j += 1
        res.append(sql[start:j - 1].strip()); i = j

tables = [r[0] for r in c.execute("select name from sqlite_master where type='table' and name not like 'sqlite_%' and name <> 'idempotency_keys' order by name")]
ent, cfg = [], []
CS = {'INTEGER': 'long', 'REAL': 'double', 'TEXT': 'string'}
for t in tables:
    cols = list(c.execute(f"pragma table_info('{t}')"))
    sql = c.execute("select sql from sqlite_master where name=?", (t,)).fetchone()[0]
    cls = pascal(t) + 'Row'
    pk = sorted([x for x in cols if x[5]], key=lambda x: x[5])
    ent.append(f'[Table("{t}")]\npublic partial class {cls}\n{{')
    lines = [f'        b.Entity<{cls}>(e =>\n        {{', f'            e.ToTable("{t}", tb =>\n            {{']
    for n, ck in enumerate(checks_of(sql)):
        ck = ck.replace('"', '\\"').replace('\n', ' ')
        lines.append(f'                tb.HasCheckConstraint("ck_{t}_{n}", "{ck}");')
    lines.append('            });')
    if len(pk) == 1: lines.append(f'            e.HasKey(x => x.{pascal(pk[0][1])}).HasName("pk_{t}");')
    else: lines.append('            e.HasKey(x => new { ' + ', '.join('x.' + pascal(x[1]) for x in pk) + f' }}).HasName("pk_{t}");')
    for cid, name, typ, notnull, dflt, ispk in cols:
        ctype = CS.get(typ.upper(), 'string'); prop = pascal(name)
        if prop == cls: prop += '_'
        nullable = not notnull and not (ispk and ctype != 'string')
        if ispk and len(pk) == 1 and ctype == 'string': nullable = False
        q = '?' if nullable else ''
        init = ' = null!;' if (ctype == 'string' and not nullable) else ''
        ent.append(f'    [Column("{name}")] public {ctype}{q} {prop} {{ get; set; }}{init}')
        p = f'            e.Property(x => x.{prop}).HasColumnName("{name}")'
        if ispk and len(pk) == 1 and ctype == 'long': p += '.UseIdentityByDefaultColumn()'
        if dflt is not None:
            if dflt == TS or 'strftime' in dflt: p += '.HasDefaultValueSql(Ts)'
            elif dflt.startswith("'"): p += f'.HasDefaultValue("{dflt[1:-1]}")'
            # القيمة الحارسة: بدونها يعتبر EF الصفر «غير محدد» فيُدرج الافتراضي (مثل is_demo=1) بدل الصفر المقصود
            elif ctype == 'double': p += f'.HasDefaultValue({float(dflt)}d).HasSentinel(double.MinValue)'
            else: p += f'.HasDefaultValue({int(dflt)}L).HasSentinel(long.MinValue)'
        lines.append(p + ';')
    # الفهارس
    for seq, iname, uniq, origin, partial in c.execute(f"pragma index_list('{t}')"):
        if origin == 'pk': continue
        icols = [r[2] for r in c.execute(f"pragma index_info('{iname}')")]
        if any(x is None for x in icols): continue
        isql = c.execute("select sql from sqlite_master where name=?", (iname,)).fetchone()
        where = None
        if isql and isql[0]:
            m = re.search(r'\bWHERE\b(.*)$', isql[0], re.I | re.S)
            if m: where = m.group(1).strip().replace('"', '\\"')
        nm = iname if not iname.startswith('sqlite_autoindex') else f'ux_{t}_' + '_'.join(icols)
        l = '            e.HasIndex(x => new { ' + ', '.join('x.' + (pascal(x) + ('_' if pascal(x) == cls else '')) for x in icols) + f' }}, "{nm}")'
        if uniq: l += '.IsUnique()'
        if where: l += f'.HasFilter("{where}")'
        lines.append(l + ';')
    # المفاتيح الأجنبية
    fks = {}
    for fid, seq, rt, frm, to, *_ in c.execute(f"pragma foreign_key_list('{t}')"):
        fks.setdefault(fid, []).append((rt, frm, to))
    for fid, parts in fks.items():
        rt = parts[0][0]
        if rt not in tables: continue
        rcls = pascal(rt) + 'Row'
        rcols = [p[2] for p in parts]
        if any(x is None for x in rcols):
            rcols = [x[1] for x in sorted([x for x in c.execute(f"pragma table_info('{rt}')") if x[5]], key=lambda x: x[5])]
        fk = ', '.join('x.' + pascal(p[1]) for p in parts)
        pk_ = ', '.join('x.' + pascal(r) for r in rcols)
        lines.append(f'            e.HasOne<{rcls}>().WithMany().HasForeignKey(x => new {{ {fk} }}).HasPrincipalKey(x => new {{ {pk_} }}).HasConstraintName("fk_{t}_{fid}").OnDelete(DeleteBehavior.Restrict);')
    lines.append('        });')
    ent.append('}\n')
    cfg.append('\n'.join(lines))
    cfg_props = None

hdr = '// <auto-generated> مولّد من مخطط هجوم بواسطة tools/gen_model.py — لا تعدّل يدويًا </auto-generated>\n#nullable enable\n'
open(os.path.join(out, 'Entities.g.cs'), 'w').write(hdr + 'using System.ComponentModel.DataAnnotations.Schema;\nnamespace Hojoom.Data;\n\n' + '\n'.join(ent))
sets = '\n'.join(f'    public DbSet<{pascal(t)}Row> {pascal(t)} => Set<{pascal(t)}Row>();' for t in tables)
open(os.path.join(out, 'HojoomDb.Model.g.cs'), 'w').write(hdr + 'using Microsoft.EntityFrameworkCore;\nnamespace Hojoom.Data;\n\npublic partial class HojoomDb\n{\n' + sets + '\n\n    static void ConfigureGenerated(ModelBuilder b, string Ts)\n    {\n' + '\n'.join(cfg) + '\n    }\n}\n')
print(len(tables), 'tables')
