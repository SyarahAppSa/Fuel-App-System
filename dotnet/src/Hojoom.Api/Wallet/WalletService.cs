using System.Data;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Hojoom.Api.Core;
using Hojoom.Data;
using Microsoft.EntityFrameworkCore;

namespace Hojoom.Api.Wallet;

public record AllocateBody(string? branch_id, decimal? amount_sar, string? direction);
public record WithdrawBody(decimal? amount_sar, string? iban);

/// <summary>
/// محفظة الشركة والفروع. الرصيد = مجموع حركات wallet_ledger (لا يوجد عمود رصيد يُعدَّل)،
/// والمتاح = الرصيد ناقص المحجوز للطلبات المفتوحة. كل حركة سطر مستقل باسم المنفذ ومرجعها.
/// </summary>
public class WalletService(HojoomDb db, Platform pf)
{
    static readonly string[] Open = ["pending_carrier", "accepted", "in_progress"];
    static readonly string[] Done = ["delivered", "under_review", "closed", "cancelled", "rejected"];

    Task<long> LedgerSum(string companyId, string? branchId) =>
        db.WalletLedger.Where(l => l.CompanyId == companyId && (branchId == null ? l.BranchId == null : l.BranchId == branchId)).SumAsync(l => (long?)l.AmountHalalas).ContinueWith(t => t.Result ?? 0);

    /// <summary>المحجوز = المتبقي غير المفوتر من الطلبات المفتوحة التي لها رحلات جارية (مطابق لـ reserved() في payments.js).</summary>
    public async Task<long> Reserved(string companyId, string method, string? branchId, bool anyBranch = false)
    {
        var q = db.Orders.Where(o => o.CompanyId == companyId && o.PaymentMethod == method && Open.Contains(o.Status));
        if (!anyBranch) q = branchId == null ? q.Where(o => o.PaymentBranchId == null) : q.Where(o => o.PaymentBranchId == branchId);
        var rows = await q.Select(o => new
        {
            o.PriceSnapshotJson,
            invoiced = db.Invoices.Where(i => i.OrderId == o.Id).Sum(i => (long?)i.TotalHalalas) ?? 0,
            live = db.Trips.Any(t => t.OrderId == o.Id && !Done.Contains(t.Status)),
        }).ToListAsync();
        long sum = 0;
        foreach (var r in rows.Where(r => r.live))
        {
            long total = 0;
            try { using var j = JsonDocument.Parse(r.PriceSnapshotJson ?? "{}"); if (j.RootElement.TryGetProperty("total_halalas", out var t) && t.ValueKind == JsonValueKind.Number) total = (long)t.GetDouble(); } catch { }
            sum += Math.Max(0, total - r.invoiced);
        }
        return sum;
    }

    public async Task<object> View(Ctx ctx)
    {
        var branches = await db.Branches.Where(b => b.CompanyId == ctx.CompanyId && (ctx.ScopeBranchId == null || b.Id == ctx.ScopeBranchId)).OrderBy(b => b.Name).ToListAsync();
        async Task<Dictionary<string, object?>> W(BranchesRow? b)
        {
            var bal = await LedgerSum(ctx.CompanyId, b?.Id); var res = await Reserved(ctx.CompanyId, "wallet", b?.Id);
            return new() { ["branch_id"] = b?.Id, ["name"] = b?.Name ?? "المحفظة الرئيسية", ["city"] = b?.City, ["balance_halalas"] = bal, ["reserved_halalas"] = res, ["available_halalas"] = bal - res };
        }
        var main = ctx.ScopeBranchId == null ? await W(null) : null;
        var list = new List<Dictionary<string, object?>>(); foreach (var b in branches) list.Add(await W(b));
        long Total(string k) => (main == null ? 0 : (long)main[k]!) + list.Sum(w => (long)w[k]!);
        var ledger = await (from l in db.WalletLedger
                            join b in db.Branches on l.BranchId equals b.Id into bj from b in bj.DefaultIfEmpty()
                            join u in db.Users on l.CreatedBy equals u.Id into uj from u in uj.DefaultIfEmpty()
                            join i in db.Invoices on new { a = l.RefType == "invoice" ? l.RefId : null } equals new { a = (string?)i.Id } into ij from i in ij.DefaultIfEmpty()
                            join o in db.Orders on i.OrderId equals o.Id into oj from o in oj.DefaultIfEmpty()
                            where l.CompanyId == ctx.CompanyId && (ctx.ScopeBranchId == null || l.BranchId == ctx.ScopeBranchId)
                            orderby l.CreatedAt descending, l.Id descending
                            select new { l, branch_name = b.Name, by_name = u.Name, order_number = o.Number }).Take(200).ToListAsync();
        var topups = ctx.ScopeBranchId != null ? [] : await (from t in db.WalletTopups join u in db.Users on t.RequestedBy equals u.Id into uj from u in uj.DefaultIfEmpty()
                                                             where t.CompanyId == ctx.CompanyId orderby t.CreatedAt descending select new { t, requested_by_name = u.Name }).Take(30).ToListAsync();
        return new
        {
            main, branches = list,
            totals = new { balance_halalas = Total("balance_halalas"), reserved_halalas = Total("reserved_halalas"), available_halalas = Total("available_halalas") },
            ledger = ledger.Select(x => { var d = U.Row(x.l); d["branch_name"] = x.branch_name; d["by_name"] = x.by_name; d["order_number"] = x.order_number; return d; }),
            topups = topups.Select(x => { var d = U.Row(x.t); d["requested_by_name"] = x.requested_by_name; return d; }),
        };
    }

    public async Task<object> Credit(Ctx ctx)
    {
        var cid = ctx.CompanyId;
        var acc = await (from c in db.CreditAccounts join u in db.Users on c.ApprovedBy equals u.Id into uj from u in uj.DefaultIfEmpty() where c.CompanyId == cid select new { c, approved_by_name = u.Name }).FirstOrDefaultAsync();
        Task<long> Used(string? branch) => (from i in db.Invoices join o in db.Orders on i.OrderId equals o.Id
                                            where i.ClientId == cid && o.PaymentMethod == "credit" && i.Status != "void" && (branch == null || o.PaymentBranchId == branch)
                                            select (long?)(i.TotalHalalas - i.PaidHalalas)).SumAsync().ContinueWith(t => t.Result ?? 0);
        var used = await Used(null); var res = await Reserved(cid, "credit", null, anyBranch: true);
        var caps = await (from b in db.Branches join cc in db.CreditBranchCaps on new { b.Id, b.CompanyId } equals new { Id = cc.BranchId, cc.CompanyId } into cj from cc in cj.DefaultIfEmpty()
                          where b.CompanyId == cid && (ctx.ScopeBranchId == null || b.Id == ctx.ScopeBranchId) orderby b.Name
                          select new { branch_id = b.Id, b.Name, b.City, cap = (long?)cc.CapHalalas }).ToListAsync();
        var branches = new List<object>();
        foreach (var b in caps)
        {
            var u = await Used(b.branch_id); var r = await Reserved(cid, "credit", b.branch_id);
            branches.Add(new { b.branch_id, name = b.Name, city = b.City, cap_halalas = b.cap, used_halalas = u, reserved_halalas = r, available_halalas = b.cap == null ? (long?)null : b.cap - u - r });
        }
        var now = U.Now();
        var overdue = await (from i in db.Invoices join o in db.Orders on i.OrderId equals o.Id
                             where i.ClientId == cid && o.PaymentMethod == "credit" && i.Status != "paid" && string.Compare(i.DueAt, now) < 0
                             select (long?)(i.TotalHalalas - i.PaidHalalas)).SumAsync() ?? 0;
        Dictionary<string, object?>? account = null;
        if (acc != null) { account = U.Row(acc.c); account["approved_by_name"] = acc.approved_by_name; }
        return new
        {
            account, limit_halalas = acc?.c.LimitHalalas ?? 0, terms_days = acc?.c.TermsDays, status = acc?.c.Status ?? "none",
            used_halalas = used, reserved_halalas = res, available_halalas = acc == null ? 0 : acc.c.LimitHalalas - used - res, overdue_halalas = overdue,
            caps_total_halalas = caps.Sum(c => c.cap ?? 0), branches,
        };
    }

    public async Task<object> Authorizations(string companyId)
    {
        var today = U.Now()[..10];
        var rows = await (from a in db.AramcoAuthorizations join c in db.Companies on a.CompanyId equals c.Id
                          join u in db.Users on a.ReviewedBy equals u.Id into uj from u in uj.DefaultIfEmpty()
                          where a.CompanyId == companyId orderby a.CreatedAt descending select new { a, company_name = c.NameAr, reviewed_by_name = u.Name }).ToListAsync();
        return rows.Select(x => { var d = U.Row(x.a); d["company_name"] = x.company_name; d["reviewed_by_name"] = x.reviewed_by_name; d["expired"] = string.CompareOrdinal(x.a.ValidUntil, today) < 0; return d; });
    }

    static long Amount(decimal? sar) { var v = (long)Math.Round((sar ?? 0) * 100, MidpointRounding.AwayFromZero); return v > 0 ? v : throw new ApiError(400, "حدد مبلغًا أكبر من صفر"); }

    /// <summary>توزيع من الرئيسية لفرع أو استرجاع منه — حركتان متقابلتان في معاملة واحدة.</summary>
    public Task<IResult> Allocate(Ctx ctx, AllocateBody b, string? idemKey) => Money(ctx, "wallet.allocate", b, idemKey, async () =>
    {
        if (ctx.ScopeBranchId != null) throw new ApiError(403, "التوزيع من المحفظة الرئيسية لمدير الحساب أو المالية");
        var amt = Amount(b.amount_sar);
        var br = await db.Branches.FirstOrDefaultAsync(x => x.Id == b.branch_id && x.CompanyId == ctx.CompanyId) ?? throw new ApiError(400, "اختر الفرع");
        var back = b.direction == "return"; var from = back ? br.Id : null;
        var avail = await LedgerSum(ctx.CompanyId, from) - await Reserved(ctx.CompanyId, "wallet", from);
        if (amt > avail) throw new ApiError(409, $"المتاح غير المحجوز {U.Sar(avail)} ر.س فقط");
        var note = back ? $"استرجاع من {br.Name}" : null;
        Entry(ctx, from, back ? "return" : "allocate", -amt, "branch", br.Id, note ?? $"توزيع إلى {br.Name}");
        Entry(ctx, back ? null : br.Id, back ? "return" : "allocate", amt, "branch", br.Id, note ?? "توزيع من الرئيسية");
        pf.Audit(ctx, back ? "wallet.return" : "wallet.allocate", "branch", br.Id, new { amount = amt });
        Activity(ctx, "transfer", "حوّل رصيدًا بين الفروع", "/wallet/allocate", new { b.branch_id, b.amount_sar, b.direction });
        return new { ok = true };
    });

    public Task<IResult> Withdraw(Ctx ctx, WithdrawBody b, string? idemKey) => Money(ctx, "wallet.withdraw", b, idemKey, async () =>
    {
        if (ctx.ScopeBranchId != null) throw new ApiError(403, "السحب لمدير الحساب أو المالية");
        var amt = Amount(b.amount_sar);
        var iban = (b.iban ?? "").Replace(" ", "").ToUpperInvariant();
        if (!System.Text.RegularExpressions.Regex.IsMatch(iban, @"^SA\d{22}$")) throw new ApiError(400, "آيبان سعودي غير صالح (SA + 22 رقمًا)");
        var avail = await LedgerSum(ctx.CompanyId, null) - await Reserved(ctx.CompanyId, "wallet", null);
        if (amt > avail) throw new ApiError(409, $"المتاح غير المحجوز في الرئيسية {U.Sar(avail)} ر.س");
        Entry(ctx, null, "withdraw", -amt, "iban", iban[^4..], $"سحب إلى آيبان ينتهي بـ {iban[^4..]}");
        pf.Audit(ctx, "wallet.withdraw", "company", ctx.CompanyId, new { amount = amt });
        Activity(ctx, "balances", "سحب من المحفظة", "/wallet/withdraw", new { b.amount_sar, iban = "••••" + iban[^4..] });
        await pf.Notify("co_fuelapp", "platform_admin", $"طلب سحب من محفظة {ctx.CompanyName}", $"{U.Sar(amt)} ر.س", "/admin/payments", $"wd:{ctx.CompanyId}:{U.Now()}");
        return new { ok = true };
    });

    void Entry(Ctx ctx, string? branchId, string kind, long amt, string refType, string refId, string note) =>
        db.WalletLedger.Add(new WalletLedgerRow { Id = U.Uid("wl_"), CompanyId = ctx.CompanyId, BranchId = branchId, Kind = kind, AmountHalalas = amt, RefType = refType, RefId = refId, Note = note, CreatedBy = ctx.UserId, CreatedAt = U.Now() });

    void Activity(Ctx ctx, string cat, string verb, string path, object body)
    {
        if (ctx.LoginId == null) return;
        db.ActivityLog.Add(new ActivityLogRow
        {
            At = U.Now(), LoginId = ctx.LoginId, UserId = ctx.UserId, CompanyId = ctx.CompanyId, Role = ctx.Role, SupportId = ctx.SupportId, Action = verb, Category = cat, Entity = "wallet", Summary = verb,
            ChangesJson = JsonSerializer.Serialize(new[] { new { field = "البيانات", from = (string?)null, to = JsonSerializer.Serialize(body, Json.Opts) } }, Json.Opts), Method = "POST", Path = "/api" + path,
        });
    }

    /// <summary>
    /// غلاف كل عملية مالية:
    /// ١) قفل محفظة الشركة طوال المعاملة (PostgreSQL: قفل استشاري؛ SQLite: BEGIN IMMEDIATE) فلا تُحسب عمليتان متزامنتان على نفس الرصيد.
    /// ٢) مفتاح منع التكرار (Idempotency-Key): إعادة نفس الطلب تعيد النتيجة الأولى ولا تنفّذ الخصم مرة ثانية.
    /// </summary>
    async Task<IResult> Money(Ctx ctx, string op, object body, string? idemKey, Func<Task<object>> fn)
    {
        if (idemKey != null && (idemKey.Length is < 8 or > 100)) throw new ApiError(400, "مفتاح منع التكرار غير صالح");
        var hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(op + ":" + JsonSerializer.Serialize(body, Json.Opts))));
        var strategy = db.Database.CreateExecutionStrategy();
        return await strategy.ExecuteAsync(async () =>
        {
            await using var tx = await db.Database.BeginTransactionAsync(db.IsPostgres ? IsolationLevel.ReadCommitted : IsolationLevel.Serializable);
            if (db.IsPostgres) await db.Database.ExecuteSqlRawAsync("SELECT pg_advisory_xact_lock(hashtext({0}))", "wallet:" + ctx.CompanyId);
            if (idemKey != null)
            {
                var prev = await db.Set<IdempotencyKeyRow>().AsNoTracking().FirstOrDefaultAsync(x => x.CompanyId == ctx.CompanyId && x.Key == idemKey);
                if (prev != null)
                {
                    if (prev.RequestHash != hash || prev.Operation != op) throw new ApiError(422, "مفتاح منع التكرار استُخدم لعملية مختلفة");
                    return Results.Text(prev.ResponseJson, "application/json", Encoding.UTF8, prev.StatusCode);
                }
            }
            var result = await fn();
            var json = JsonSerializer.Serialize(result, Json.Opts);
            if (idemKey != null)
                db.Set<IdempotencyKeyRow>().Add(new IdempotencyKeyRow { CompanyId = ctx.CompanyId, Key = idemKey, Operation = op, RequestHash = hash, ResponseJson = json, StatusCode = 200, UserId = ctx.UserId, CreatedAt = U.Now() });
            await db.SaveChangesAsync();
            await tx.CommitAsync();
            return Results.Text(json, "application/json", Encoding.UTF8, 200);
        });
    }
}
