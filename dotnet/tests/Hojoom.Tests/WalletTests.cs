using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;

namespace Hojoom.Tests;

public class WalletTests(Api api) : IClassFixture<Api>
{
    static HttpRequestMessage Post(string url, object body, string? key = null)
    {
        var m = new HttpRequestMessage(HttpMethod.Post, url) { Content = JsonContent.Create(body) };
        if (key != null) m.Headers.Add("Idempotency-Key", key);
        return m;
    }

    [Fact(DisplayName = "عرض المحفظة: الرئيسية والفروع والحركات بنفس صيغة الخادم الحالي")]
    public async Task View()
    {
        var c = await api.As("fin@a.test");
        var j = await c.GetFromJsonAsync<JsonElement>("/api/wallet");
        var w = j.GetProperty("wallet");
        Assert.Equal("المحفظة الرئيسية", w.GetProperty("main").GetProperty("name").GetString());
        Assert.Equal(2, w.GetProperty("branches").GetArrayLength());
        Assert.True(w.GetProperty("ledger").GetArrayLength() >= 1);
        Assert.True(w.GetProperty("ledger")[0].TryGetProperty("amount_halalas", out _));
        Assert.Equal("none", j.GetProperty("credit").GetProperty("status").GetString());
    }

    [Fact(DisplayName = "عزل الشركات: شركة ب لا ترى رصيد شركة أ ولا توزّع لفروعها")]
    public async Task TenantIsolation()
    {
        var b = await api.As("admin@b.test");
        var j = await b.GetFromJsonAsync<JsonElement>("/api/wallet");
        Assert.Equal(await api.Ledger("co_b", null), j.GetProperty("wallet").GetProperty("main").GetProperty("balance_halalas").GetInt64());
        Assert.DoesNotContain("br_a1", j.ToString());
        var r = await b.SendAsync(Post("/api/wallet/allocate", new { branch_id = "br_a1", amount_sar = 10 }));
        Assert.Equal(HttpStatusCode.BadRequest, r.StatusCode);
        Assert.False(await api.Db().WalletLedger.AnyAsync(l => l.CompanyId == "co_b" && l.BranchId == "br_a1"));
    }

    [Fact(DisplayName = "الصلاحيات: مستلم الموقع والناقل ومدير الفرع لا يحرّكون الرصيد")]
    public async Task Permissions()
    {
        Assert.Equal(HttpStatusCode.Forbidden, (await (await api.As("recv@a.test")).SendAsync(Post("/api/wallet/allocate", new { branch_id = "br_a1", amount_sar = 1 }))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await (await api.As("car@car.test")).GetAsync("/api/wallet")).StatusCode);
        var br = await api.As("branch@a.test");
        Assert.Equal(HttpStatusCode.Forbidden, (await br.SendAsync(Post("/api/wallet/allocate", new { branch_id = "br_a1", amount_sar = 1 }))).StatusCode);
        // مدير الفرع يرى فرعه فقط
        var j = await br.GetFromJsonAsync<JsonElement>("/api/wallet");
        Assert.Equal(JsonValueKind.Null, j.GetProperty("wallet").GetProperty("main").ValueKind);
        Assert.Equal(1, j.GetProperty("wallet").GetProperty("branches").GetArrayLength());
    }

    [Fact(DisplayName = "منع التكرار: إعادة إرسال نفس العملية لا تخصم مرتين")]
    public async Task Idempotent()
    {
        var c = await api.As("admin@a.test");
        var before = await api.Ledger("co_a", "br_a2");
        var key = "test-" + Guid.NewGuid();
        var r1 = await c.SendAsync(Post("/api/wallet/allocate", new { branch_id = "br_a2", amount_sar = 123.45m }, key));
        var r2 = await c.SendAsync(Post("/api/wallet/allocate", new { branch_id = "br_a2", amount_sar = 123.45m }, key));
        Assert.Equal(HttpStatusCode.OK, r1.StatusCode); Assert.Equal(HttpStatusCode.OK, r2.StatusCode);
        Assert.Equal(await r1.Content.ReadAsStringAsync(), await r2.Content.ReadAsStringAsync());
        Assert.Equal(before + 12345, await api.Ledger("co_a", "br_a2"));
        // نفس المفتاح لعملية مختلفة يُرفض
        var r3 = await c.SendAsync(Post("/api/wallet/allocate", new { branch_id = "br_a2", amount_sar = 999 }, key));
        Assert.Equal((HttpStatusCode)422, r3.StatusCode);
        Assert.Equal(before + 12345, await api.Ledger("co_a", "br_a2"));
        // إرسال متزامن لنفس المفتاح 10 مرات = خصم واحد
        var key2 = "test-" + Guid.NewGuid();
        var rs = await Task.WhenAll(Enumerable.Range(0, 10).Select(_ => c.SendAsync(Post("/api/wallet/allocate", new { branch_id = "br_a2", amount_sar = 1 }, key2))));
        Assert.All(rs, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        Assert.Equal(before + 12345 + 100, await api.Ledger("co_a", "br_a2"));
    }

    [Fact(DisplayName = "التزامن: 40 عملية متزامنة على نفس الرصيد لا تتجاوزه")]
    public async Task Concurrency()
    {
        // شركة ب: 50,000 ر.س — 40 سحب متزامن × 2,000 = 80,000 → يجب أن ينجح 25 فقط ويبقى الرصيد صفرًا
        var c = await api.As("admin@b.test");
        var start = await api.Ledger("co_b", null);
        var n = (int)(start / 2000_00);
        var rs = await Task.WhenAll(Enumerable.Range(0, 40).Select(i => c.SendAsync(Post("/api/wallet/withdraw", new { amount_sar = 2000, iban = "SA0380000000608010167519" }, "wd-" + Guid.NewGuid()))));
        Assert.Equal(n, rs.Count(r => r.StatusCode == HttpStatusCode.OK));
        Assert.All(rs.Where(r => r.StatusCode != HttpStatusCode.OK), r => Assert.Equal(HttpStatusCode.Conflict, r.StatusCode));
        var end = await api.Ledger("co_b", null);
        Assert.True(end >= 0);
        Assert.Equal(start - n * 2000_00, end);
        // كل حركة مرتبطة بالمنفذ وسجل التدقيق لا يحتوي الآيبان كاملًا
        var db = api.Db();
        Assert.True(await db.WalletLedger.Where(l => l.CompanyId == "co_b" && l.Kind == "withdraw").AllAsync(l => l.CreatedBy == "u_admin_b"));
        Assert.Equal(n, await db.AuditLog.CountAsync(a => a.Action == "wallet.withdraw" && a.CompanyId == "co_b"));
        Assert.False(await db.AuditLog.AnyAsync(a => a.DataJson != null && a.DataJson.Contains("SA0380000000608010167519")));
        Assert.False(await db.ActivityLog.AnyAsync(a => a.ChangesJson != null && a.ChangesJson.Contains("SA0380000000608010167519")));
        Assert.True(await db.Notifications.AnyAsync(x => x.CompanyId == "co_fuelapp" && x.FanoutPending == 1));
    }

    [Fact(DisplayName = "التحقق من المدخلات: مبلغ صفر أو آيبان غير صالح")]
    public async Task Validation()
    {
        var c = await api.As("admin@a.test");
        Assert.Equal(HttpStatusCode.BadRequest, (await c.SendAsync(Post("/api/wallet/withdraw", new { amount_sar = 0, iban = "SA0380000000608010167519" }))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.SendAsync(Post("/api/wallet/withdraw", new { amount_sar = 5, iban = "GB00" }))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await c.SendAsync(Post("/api/wallet/allocate", new { branch_id = "br_a1", amount_sar = -5 }))).StatusCode);
    }

    [Fact(DisplayName = "حدود Kestrel تسمح بروابط ملصقات 500 أصل (≈12.5KB) ورفع 15MB")]
    public void KestrelLimits()
    {
        // خادم الاختبار لا يمر عبر Kestrel، لذا نتحقق من الإعداد نفسه (والسلوك الفعلي جُرّب يدويًا: 200 بدل 414)
        var o = ((Microsoft.Extensions.Options.IOptions<Microsoft.AspNetCore.Server.Kestrel.Core.KestrelServerOptions>)api.Services
            .GetService(typeof(Microsoft.Extensions.Options.IOptions<Microsoft.AspNetCore.Server.Kestrel.Core.KestrelServerOptions>))!).Value;
        Assert.True(o.Limits.MaxRequestLineSize >= 64 * 1024);
        Assert.True(o.Limits.MaxRequestBodySize >= 15 * 1024 * 1024);
    }
}
