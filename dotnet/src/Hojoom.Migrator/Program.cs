// أداة نقل بيانات منصة هجوم من SQLite (الخادم الحالي) إلى PostgreSQL ومطابقتها.
//   migrate   --sqlite <file> --pg <conn> [--uploads <dir>] [--report <file.md>]
//   reconcile --sqlite <file> --pg <conn> [--uploads <dir>] [--report <file.md>]
using System.Diagnostics;
using System.Security.Cryptography;
using System.Text;
using Hojoom.Data;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Npgsql;
using NpgsqlTypes;

var cmd = args.FirstOrDefault() ?? "help";
string Arg(string n, string? def = null) { var i = Array.IndexOf(args, "--" + n); return i >= 0 && i + 1 < args.Length ? args[i + 1] : def ?? throw new ArgumentException($"--{n} مطلوب"); }
if (cmd is not ("migrate" or "reconcile")) { Console.WriteLine("الاستخدام: migrate|reconcile --sqlite <file> --pg <conn> [--uploads <dir>] [--report <file>]"); return 2; }

var sqlitePath = Arg("sqlite"); var pgConn = Arg("pg"); var uploads = Arg("uploads", ""); var reportPath = Arg("report", "");
// قراءة فقط من النسخة المصدر حتى لا تتغير أثناء النقل
await using var lite = new SqliteConnection($"Data Source={sqlitePath};Mode=ReadOnly");
await lite.OpenAsync();
await using var pg = new NpgsqlConnection(pgConn);
await pg.OpenAsync();
var report = new Report();
var sw = Stopwatch.StartNew();

var tables = await PgTables(pg);
if (cmd == "migrate")
{
    // ١) المخطط عبر ترحيلات EF Core
    var o = new DbContextOptionsBuilder<HojoomDb>(); HojoomDb.Configure(o, "Postgres", pgConn);
    await using (var db = new HojoomDb(o.Options)) await db.Database.MigrateAsync();
    tables = await PgTables(pg);
    foreach (var t in tables.Keys)
        if (await Scalar<long>(pg, $"SELECT COUNT(*) FROM \"{t}\"") > 0 && t != "__ef_migrations")
            throw new InvalidOperationException($"قاعدة الوجهة ليست فارغة (الجدول {t}) — النقل يتم إلى قاعدة جديدة فقط");
    // ٢) النسخ بترتيب يحترم المفاتيح الأجنبية
    var order = await TopoOrder(pg, tables.Keys.Where(t => t is not ("__ef_migrations" or "idempotency_keys")).ToList());
    foreach (var t in order)
    {
        var t0 = sw.ElapsedMilliseconds;
        var n = await CopyTable(lite, pg, t, tables[t]);
        report.Copy.Add((t, n, sw.ElapsedMilliseconds - t0));
    }
    // ٣) إعادة ضبط تسلسلات المعرفات الرقمية
    foreach (var (t, cols) in tables)
        foreach (var c in cols.Where(c => c.Identity))
            await Exec(pg, $"SELECT setval(pg_get_serial_sequence('\"{t}\"','{c.Name}'), GREATEST((SELECT COALESCE(MAX(\"{c.Name}\"),0) FROM \"{t}\"),1))");
    report.Line($"مدة النقل: {sw.Elapsed.TotalSeconds:F1} ث");
}

// ٤) المطابقة
await Reconcile(lite, pg, tables, uploads, report);
report.Line($"المدة الكلية: {sw.Elapsed.TotalSeconds:F1} ث");
var md = report.ToMarkdown(cmd, sqlitePath);
if (reportPath != "") await File.WriteAllTextAsync(reportPath, md);
Console.WriteLine(md);
return report.Failures == 0 ? 0 : 1;

/* ---------------------------------------------------------------- */
static async Task<Dictionary<string, List<Col>>> PgTables(NpgsqlConnection pg)
{
    var res = new Dictionary<string, List<Col>>();
    await using var cmd = new NpgsqlCommand(@"SELECT table_name, column_name, data_type, is_identity FROM information_schema.columns
        WHERE table_schema = 'public' ORDER BY table_name, ordinal_position", pg);
    await using var r = await cmd.ExecuteReaderAsync();
    while (await r.ReadAsync())
    {
        var t = r.GetString(0);
        if (!res.TryGetValue(t, out var l)) res[t] = l = [];
        l.Add(new Col(r.GetString(1), r.GetString(2), r.GetString(3) == "YES"));
    }
    return res;
}
static async Task<List<string>> TopoOrder(NpgsqlConnection pg, List<string> tables)
{
    var deps = tables.ToDictionary(t => t, _ => new HashSet<string>());
    await using (var cmd = new NpgsqlCommand(@"SELECT tc.table_name, ccu.table_name FROM information_schema.table_constraints tc
        JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name WHERE tc.constraint_type = 'FOREIGN KEY'", pg))
    await using (var r = await cmd.ExecuteReaderAsync())
        while (await r.ReadAsync()) if (deps.ContainsKey(r.GetString(0)) && r.GetString(0) != r.GetString(1)) deps[r.GetString(0)].Add(r.GetString(1));
    var done = new List<string>(); var seen = new HashSet<string>();
    void Visit(string t, HashSet<string> path)
    {
        if (seen.Contains(t)) return;
        if (!path.Add(t)) throw new InvalidOperationException("حلقة في المفاتيح الأجنبية عند " + t);
        foreach (var d in deps[t]) if (deps.ContainsKey(d)) Visit(d, path);
        path.Remove(t); seen.Add(t); done.Add(t);
    }
    foreach (var t in tables.OrderBy(x => x)) Visit(t, []);
    return done;
}
static async Task<long> CopyTable(SqliteConnection lite, NpgsqlConnection pg, string t, List<Col> cols)
{
    var names = string.Join(",", cols.Select(c => $"\"{c.Name}\""));
    await using var sel = new SqliteCommand($"SELECT {string.Join(",", cols.Select(c => $"\"{c.Name}\""))} FROM \"{t}\"", lite);
    await using var r = await sel.ExecuteReaderAsync();
    await using var w = await pg.BeginBinaryImportAsync($"COPY \"{t}\" ({names}) FROM STDIN (FORMAT BINARY)");
    long n = 0;
    while (await r.ReadAsync())
    {
        await w.StartRowAsync();
        for (var i = 0; i < cols.Count; i++)
        {
            if (r.IsDBNull(i)) { await w.WriteNullAsync(); continue; }
            var v = r.GetValue(i);
            try
            {
                switch (cols[i].Type)
                {
                    case "bigint": await w.WriteAsync(Convert.ToInt64(v), NpgsqlDbType.Bigint); break;
                    case "double precision": await w.WriteAsync(Convert.ToDouble(v), NpgsqlDbType.Double); break;
                    case "integer": await w.WriteAsync(Convert.ToInt32(v), NpgsqlDbType.Integer); break;
                    default: await w.WriteAsync(Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture)!, NpgsqlDbType.Text); break;
                }
            }
            catch (FormatException) { throw new InvalidOperationException($"قيمة لا تطابق نوع العمود {t}.{cols[i].Name}: «{v}»"); }
        }
        n++;
    }
    await w.CompleteAsync();
    return n;
}
static async Task Reconcile(SqliteConnection lite, NpgsqlConnection pg, Dictionary<string, List<Col>> tables, string uploads, Report rep)
{
    // أ) العدد وبصمة المحتوى لكل جدول (كل الصفوف، مرتبة بالمفتاح)
    foreach (var (t, cols) in tables.OrderBy(x => x.Key))
    {
        if (t is "__ef_migrations" or "idempotency_keys") continue;
        var pk = await PkCols(pg, t);
        var sel = $"SELECT {string.Join(",", cols.Select(c => $"\"{c.Name}\""))} FROM \"{t}\" ORDER BY {string.Join(",", pk.Select(c => $"\"{c}\""))}";
        var (n1, h1) = await Digest(new SqliteCommand(sel, lite));
        var selPg = $"SELECT {string.Join(",", cols.Select(c => $"\"{c.Name}\""))} FROM \"{t}\" ORDER BY {string.Join(",", pk.Select(c => $"\"{c}\"" + (cols.First(x => x.Name == c).Type == "text" ? " COLLATE \"C\"" : "")))}";
        var (n2, h2) = await Digest(new NpgsqlCommand(selPg, pg));
        rep.Table(t, n1, n2, h1 == h2);
    }
    // ب) الأرصدة لكل شركة وفرع
    const string bal = "SELECT company_id, COALESCE(branch_id,'(الرئيسية)') b, SUM(amount_halalas) s, COUNT(*) n FROM wallet_ledger GROUP BY company_id, COALESCE(branch_id,'(الرئيسية)') ORDER BY company_id{C}, COALESCE(branch_id,'(الرئيسية)'){C}";
    var a = await Rows(new SqliteCommand(bal.Replace("{C}", ""), lite)); var b2 = await Rows(new NpgsqlCommand(bal.Replace("{C}", " COLLATE \"C\""), pg));
    rep.Check("أرصدة المحافظ لكل شركة وفرع (مجموع الحركات وعددها)", Same(a, b2), $"{a.Count} محفظة · الإجمالي {a.Sum(x => Convert.ToInt64(x[2])) / 100m:N2} ر.س");
    foreach (var (label, sql) in new[] {
        ("إجماليات الفواتير لكل عميل", "SELECT client_id, COUNT(*), SUM(total_halalas), SUM(paid_halalas) FROM invoices GROUP BY client_id ORDER BY client_id{C}"),
        ("الطلبات حسب الحالة", "SELECT status, COUNT(*) FROM orders GROUP BY status ORDER BY status{C}"),
        ("الرحلات حسب الحالة والكميات", "SELECT status, COUNT(*), SUM(COALESCE(loaded_ml,0)), (SELECT SUM(COALESCE(delivered_ml,0)) FROM trip_stops s WHERE s.trip_id IN (SELECT id FROM trips t2 WHERE t2.status = trips.status)) FROM trips GROUP BY status ORDER BY status{C}"),
        ("رموز QR النشطة (المعدات والخزانات)", "SELECT kind, COUNT(*) FROM qr_codes WHERE status = 'active' GROUP BY kind ORDER BY kind{C}"),
        ("أصول العُهد برمز QR", "SELECT COUNT(*), COUNT(qr_token) FROM cx_assets"),
    })
    {
        try
        {
            var x = await Rows(new SqliteCommand(sql.Replace("{C}", ""), lite)); var y = await Rows(new NpgsqlCommand(sql.Replace("{C}", " COLLATE \"C\""), pg));
            rep.Check(label, Same(x, y), string.Join(" · ", x.Take(6).Select(r => string.Join("/", r))));
        }
        catch (Exception e) { rep.Check(label, false, e.Message); }
    }
    // ج) عينات QR: الرمز المطبوع يفتح نفس السجل
    var qr = await Rows(new NpgsqlCommand("SELECT token, kind, ref_id FROM qr_codes WHERE status='active' ORDER BY random() LIMIT 20", pg));
    var okQr = 0; foreach (var r in qr) { var c = new SqliteCommand("SELECT kind||':'||ref_id FROM qr_codes WHERE token=$t AND status='active'", lite); c.Parameters.AddWithValue("$t", r[0]); if ((string?)await c.ExecuteScalarAsync() == $"{r[1]}:{r[2]}") okQr++; }
    rep.Check("عينة 20 رمز QR (/q/<token>) تفتح نفس المعدة/الخزان", okQr == qr.Count, $"{okQr}/{qr.Count}");
    // د) المرفقات: الملف موجود وبصمته مطابقة
    if (uploads != "")
    {
        var files = await Rows(new NpgsqlCommand("SELECT id, storage_path, sha256, size FROM files", pg));
        int ok = 0, missing = 0, bad = 0;
        foreach (var f in files)
        {
            var p = Path.Combine(uploads, f[1] as string ?? "");
            if (!File.Exists(p)) { missing++; continue; }
            var h = Convert.ToHexStringLower(SHA256.HashData(await File.ReadAllBytesAsync(p)));
            if (f[2] is string s && s != h) bad++; else ok++;
        }
        rep.Check("المرفقات (files): الملف موجود وبصمة SHA-256 مطابقة", missing == 0 && bad == 0, $"سليم {ok} · مفقود {missing} · بصمة مختلفة {bad} من {files.Count}");
        var rc = await Rows(new NpgsqlCommand("SELECT receipt_path FROM wallet_topups WHERE receipt_path IS NOT NULL", pg));
        var rcMissing = rc.Count(x => !File.Exists(Path.Combine(uploads, x[0] as string ?? "")));
        rep.Check("إيصالات شحن المحفظة", rcMissing == 0, $"{rc.Count - rcMissing}/{rc.Count} موجودة");
    }
}
static async Task<List<string>> PkCols(NpgsqlConnection pg, string t)
{
    var l = new List<string>();
    await using var c = new NpgsqlCommand(@"SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
        WHERE i.indrelid = ('""' || @t || '""')::regclass AND i.indisprimary ORDER BY array_position(i.indkey, a.attnum)", pg);
    c.Parameters.AddWithValue("t", t);
    await using var r = await c.ExecuteReaderAsync(); while (await r.ReadAsync()) l.Add(r.GetString(0));
    return l;
}
static async Task<(long, string)> Digest(System.Data.Common.DbCommand cmd)
{
    using var h = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
    long n = 0;
    await using var r = await cmd.ExecuteReaderAsync();
    while (await r.ReadAsync())
    {
        var sb = new StringBuilder();
        for (var i = 0; i < r.FieldCount; i++) sb.Append(Canon(r.IsDBNull(i) ? null : r.GetValue(i))).Append('\u001f');
        h.AppendData(Encoding.UTF8.GetBytes(sb.Append('\u001e').ToString())); n++;
    }
    return (n, Convert.ToHexStringLower(h.GetHashAndReset()));
}
static string Canon(object? v) => v switch { null => "∅", double d => d.ToString("R", System.Globalization.CultureInfo.InvariantCulture), float f => ((double)f).ToString("R", System.Globalization.CultureInfo.InvariantCulture), long or int or short => Convert.ToInt64(v).ToString(), _ => Convert.ToString(v, System.Globalization.CultureInfo.InvariantCulture)! };
static async Task<List<object?[]>> Rows(System.Data.Common.DbCommand cmd)
{
    var l = new List<object?[]>(); await using var r = await cmd.ExecuteReaderAsync();
    while (await r.ReadAsync()) { var a = new object?[r.FieldCount]; for (var i = 0; i < a.Length; i++) a[i] = r.IsDBNull(i) ? null : r.GetValue(i); l.Add(a); }
    return l;
}
static bool Same(List<object?[]> a, List<object?[]> b) => a.Count == b.Count && a.Zip(b).All(p => p.First.Select(Canon).SequenceEqual(p.Second.Select(Canon)));
static async Task Exec(NpgsqlConnection pg, string sql) { await using var c = new NpgsqlCommand(sql, pg); await c.ExecuteNonQueryAsync(); }
static async Task<T> Scalar<T>(NpgsqlConnection pg, string sql) { await using var c = new NpgsqlCommand(sql, pg); return (T)Convert.ChangeType((await c.ExecuteScalarAsync())!, typeof(T)); }

record Col(string Name, string Type, bool Identity);
class Report
{
    public List<(string t, long n, long ms)> Copy = [];
    readonly List<(string t, long a, long b, bool same)> tables = [];
    readonly List<(string label, bool ok, string detail)> checks = [];
    readonly List<string> lines = [];
    public int Failures => tables.Count(x => !x.same || x.a != x.b) + checks.Count(x => !x.ok);
    public void Table(string t, long a, long b, bool same) => tables.Add((t, a, b, same));
    public void Check(string l, bool ok, string d) => checks.Add((l, ok, d));
    public void Line(string s) => lines.Add(s);
    public string ToMarkdown(string cmd, string src)
    {
        var sb = new StringBuilder();
        sb.AppendLine($"# تقرير {(cmd == "migrate" ? "نقل ومطابقة" : "مطابقة")} البيانات — منصة هجوم").AppendLine();
        sb.AppendLine($"- الوقت: {DateTime.UtcNow:yyyy-MM-dd HH:mm} UTC").AppendLine($"- المصدر: SQLite (`{Path.GetFileName(src)}`) ← الوجهة: PostgreSQL");
        foreach (var l in lines) sb.AppendLine("- " + l);
        sb.AppendLine($"- **النتيجة: {(Failures == 0 ? "مطابقة كاملة ✅" : $"{Failures} اختلاف ❌")}**").AppendLine();
        sb.AppendLine("## فحوص الأعمال").AppendLine().AppendLine("| الفحص | النتيجة | التفاصيل |").AppendLine("|---|---|---|");
        foreach (var c in checks) sb.AppendLine($"| {c.label} | {(c.ok ? "✅ مطابق" : "❌ مختلف")} | {c.detail.Replace("|", "/")} |");
        sb.AppendLine().AppendLine($"## الجداول ({tables.Count}) — العدد وبصمة SHA-256 لكل الصفوف").AppendLine();
        sb.AppendLine($"- جداول مطابقة: {tables.Count(x => x.same && x.a == x.b)} · مختلفة: {tables.Count(x => !(x.same && x.a == x.b))} · إجمالي الصفوف: {tables.Sum(x => x.a):N0}").AppendLine();
        sb.AppendLine("| الجدول | SQLite | PostgreSQL | المحتوى |").AppendLine("|---|---:|---:|---|");
        foreach (var t in tables.OrderBy(x => x.same && x.a == x.b).ThenByDescending(x => x.a)) sb.AppendLine($"| {t.t} | {t.a:N0} | {t.b:N0} | {(t.same ? "✅" : "❌")} |");
        return sb.ToString();
    }
}
