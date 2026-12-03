using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Hojoom.Api.Core;
using Microsoft.EntityFrameworkCore;

namespace Hojoom.Tests;

public class AuthTests(Api api) : IClassFixture<Api>
{
    [Fact(DisplayName = "تجزئة كلمة المرور متوافقة مع الخادم الحالي (scrypt)")]
    public void ScryptMatchesNode()
    {
        // القيمة من: node -e "crypto.scryptSync('FuelApp@2026','abc',32).toString('hex')"
        Assert.Equal("c10134df10a7b2c601cb7557623fe3aa3da1a1f82333e57ca00f0724c488b2a0",
            Convert.ToHexStringLower(Passwords.Derive("FuelApp@2026"u8.ToArray(), "abc"u8.ToArray())));
        Assert.True(Passwords.Verify("x", Passwords.Hash("x")));
        Assert.False(Passwords.Verify("y", Passwords.Hash("x")));
    }

    [Fact(DisplayName = "الدخول الصحيح ينشئ جلسة وسجل دخول، والخاطئ يُرفض")]
    public async Task Login()
    {
        var c = api.CreateClient();
        var bad = await c.PostAsJsonAsync("/api/auth/login", new { email = "fin@a.test", password = "nope" });
        Assert.Equal(HttpStatusCode.Unauthorized, bad.StatusCode);
        Assert.Equal("البريد أو كلمة المرور غير صحيحة", (await bad.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("error").GetString());
        var ok = await c.PostAsJsonAsync("/api/auth/login", new { email = "FIN@a.test ", password = Api.Pw });
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        var j = await ok.Content.ReadFromJsonAsync<JsonElement>();
        var token = j.GetProperty("token").GetString()!;
        Assert.Equal(64, token.Length);
        Assert.Equal("المالية", j.GetProperty("memberships")[0].GetProperty("role_ar").GetString());
        var db = api.Db();
        var s = await db.Sessions.SingleAsync(x => x.Token == token);
        Assert.NotNull(await db.LoginSessions.SingleOrDefaultAsync(x => x.Id == s.LoginId && x.Kind == "password"));
        Assert.True(await db.AuditLog.AnyAsync(a => a.Action == "auth.login" && a.UserId == "u_fin_a"));
        // كلمة المرور لا تُخزَّن في أي سجل
        Assert.False(await db.AuditLog.AnyAsync(a => a.DataJson != null && a.DataJson.Contains(Api.Pw)));
        Assert.False(await db.LoginAttempts.AnyAsync(a => a.Reason != null && a.Reason.Contains("nope")));
    }

    [Fact(DisplayName = "إيقاف مؤقت بعد 5 محاولات فاشلة لنفس البريد (حتى بكلمة المرور الصحيحة)")]
    public async Task Lockout()
    {
        var c = api.CreateClient();
        for (var i = 0; i < 5; i++)
            Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/auth/login", new { email = "recv@a.test", password = "wrong" + i })).StatusCode);
        var r = await c.PostAsJsonAsync("/api/auth/login", new { email = "recv@a.test", password = Api.Pw });
        Assert.Equal((HttpStatusCode)429, r.StatusCode);
    }

    [Fact(DisplayName = "الخروج يلغي الجلسة فورًا، وتعطيل العضوية يلغي الجلسة المفتوحة")]
    public async Task Revocation()
    {
        var c = await api.As("admin@b.test");
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/api/wallet")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await c.PostAsync("/api/auth/logout", null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/wallet")).StatusCode);

        var c2 = await api.As("admin@b.test");
        Assert.Equal(HttpStatusCode.OK, (await c2.GetAsync("/api/wallet")).StatusCode);
        var db = api.Db();
        await db.Memberships.Where(m => m.Id == "m_u_admin_b").ExecuteUpdateAsync(x => x.SetProperty(p => p.Active, 0));
        Assert.Equal(HttpStatusCode.Unauthorized, (await c2.GetAsync("/api/wallet")).StatusCode);
        await db.Memberships.Where(m => m.Id == "m_u_admin_b").ExecuteUpdateAsync(x => x.SetProperty(p => p.Active, 1));
    }

    [Fact(DisplayName = "الإنتاج: الدخول التجريبي وروابط البوابات بلا كلمة مرور معطلة")]
    public async Task DemoDisabledInProduction()
    {
        var c = api.CreateClient();
        Assert.Equal(HttpStatusCode.NotFound, (await c.PostAsJsonAsync("/api/demo/enter", new { email = "admin@a.test" })).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await c.GetAsync("/portal/admin")).StatusCode);
        Assert.False((await c.GetFromJsonAsync<JsonElement>("/api/demo/config")).GetProperty("open").GetBoolean());
    }

    [Fact(DisplayName = "التحقق بخطوتين إلزامي للإدارة: الجلسة مقيدة حتى التفعيل")]
    public async Task Required2fa()
    {
        var db = api.Db();
        db.PlatformFlags.Add(new Hojoom.Data.PlatformFlagsRow { Key = "security.require_2fa_company_admins", ValueJson = "true" });
        await db.SaveChangesAsync();
        try
        {
            var c = api.CreateClient();
            var j = await (await c.PostAsJsonAsync("/api/auth/login", new { email = "admin@a.test", password = Api.Pw })).Content.ReadFromJsonAsync<JsonElement>();
            Assert.True(j.GetProperty("setup_2fa").GetBoolean());
            c.DefaultRequestHeaders.Authorization = new("Bearer", j.GetProperty("token").GetString());
            var r = await c.GetAsync("/api/wallet");
            Assert.Equal(HttpStatusCode.Forbidden, r.StatusCode);
            Assert.Contains("فعّل التحقق بخطوتين", await r.Content.ReadAsStringAsync());
        }
        finally { await db.PlatformFlags.Where(f => f.Key == "security.require_2fa_company_admins").ExecuteDeleteAsync(); }
    }

    [Fact(DisplayName = "التحقق بخطوتين: كلمة المرور وحدها لا تكفي، والرمز لا يُستخدم مرتين")]
    public async Task TwoFactor()
    {
        // مفتاح التشفير من الإعداد (FUELAPP_SECRET_KEY) — نفس طريقة الخادم الحالي
        var key = System.Security.Cryptography.SHA256.HashData("test-secret"u8.ToArray());
        const string secret = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP";
        var iv = System.Security.Cryptography.RandomNumberGenerator.GetBytes(12); var plain = System.Text.Encoding.UTF8.GetBytes(secret);
        var enc = new byte[plain.Length]; var tag = new byte[16];
        using (var g = new System.Security.Cryptography.AesGcm(key, 16)) g.Encrypt(iv, plain, enc, tag);
        var db = api.Db();
        db.User2fa.Add(new Hojoom.Data.User2faRow { UserId = "u_car", SecretEnc = $"{Convert.ToBase64String(iv)}.{Convert.ToBase64String(tag)}.{Convert.ToBase64String(enc)}", Enabled = 1, RecoveryJson = JsonSerializer.Serialize(new[] { Totp.HashRecovery("ABCD-1234") }), CreatedAt = U.Now() });
        await db.SaveChangesAsync();

        var c = api.CreateClient();
        var j = await (await c.PostAsJsonAsync("/api/auth/login", new { email = "car@car.test", password = Api.Pw })).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(j.GetProperty("need_2fa").GetBoolean());
        Assert.False(j.TryGetProperty("token", out _));
        var ch = j.GetProperty("challenge").GetString();
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.PostAsJsonAsync("/api/auth/2fa", new { challenge = ch, code = "000000" })).StatusCode);
        var code = Totp.Code(secret, DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 30);
        var ok = await c.PostAsJsonAsync("/api/auth/2fa", new { challenge = ch, code });
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        // نفس الرمز مرة ثانية يُرفض
        var j2 = await (await c.PostAsJsonAsync("/api/auth/login", new { email = "car@car.test", password = Api.Pw })).Content.ReadFromJsonAsync<JsonElement>();
        var again = await c.PostAsJsonAsync("/api/auth/2fa", new { challenge = j2.GetProperty("challenge").GetString(), code });
        Assert.Equal(HttpStatusCode.Unauthorized, again.StatusCode);
        // رمز الاسترداد يعمل مرة واحدة
        var j3 = await (await c.PostAsJsonAsync("/api/auth/login", new { email = "car@car.test", password = Api.Pw })).Content.ReadFromJsonAsync<JsonElement>();
        var rec = await (await c.PostAsJsonAsync("/api/auth/2fa", new { challenge = j3.GetProperty("challenge").GetString(), code = "abcd-1234" })).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(0, rec.GetProperty("recovery_remaining").GetInt32());
    }

    [Fact(DisplayName = "الشركة الموقوفة: الجلسة المفتوحة تسقط فورًا والدخول يُرفض")]
    public async Task SuspendedCompany()
    {
        var c = await api.As("admin@susp.test");
        Assert.Equal(HttpStatusCode.OK, (await c.GetAsync("/api/wallet")).StatusCode);
        var db = api.Db();
        await db.Companies.Where(x => x.Id == "co_susp").ExecuteUpdateAsync(x => x.SetProperty(p => p.Status, "suspended"));
        Assert.Equal(HttpStatusCode.Unauthorized, (await c.GetAsync("/api/wallet")).StatusCode);
        var r = await api.CreateClient().PostAsJsonAsync("/api/auth/login", new { email = "admin@susp.test", password = Api.Pw });
        Assert.Equal(HttpStatusCode.Forbidden, r.StatusCode);
        Assert.Contains("حساب الشركة موقوف", await r.Content.ReadAsStringAsync());
    }

    [Fact(DisplayName = "الإنتاج: حسابات العرض التجريبي لا تدخل بكلمة المرور")]
    public async Task DemoAccountsBlockedInProduction()
    {
        var r = await api.CreateClient().PostAsJsonAsync("/api/auth/login", new { email = "demo@demo.test", password = Api.Pw });
        Assert.Equal(HttpStatusCode.Forbidden, r.StatusCode);
        Assert.Contains("حسابات العرض التجريبي", await r.Content.ReadAsStringAsync());
    }

    [Fact(DisplayName = "الإنتاج: التحقق بخطوتين إلزامي افتراضيًا لموظفي المنصة")]
    public async Task PlatformStaffMust2fa()
    {
        var j = await (await api.CreateClient().PostAsJsonAsync("/api/auth/login", new { email = "plat@hojoom.test", password = Api.Pw })).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(j.GetProperty("setup_2fa").GetBoolean());
        var db = api.Db();
        Assert.Equal("2fa_setup", (await db.Sessions.SingleAsync(s => s.Token == j.GetProperty("token").GetString())).Restricted);
    }

    [Fact(DisplayName = "عنوان IP لا يُزوَّر عبر X-Forwarded-For (تُؤخذ آخر قيمة من الوسيط)")]
    public async Task ForwardedForNotSpoofable()
    {
        var c = api.CreateClient();
        var m = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login") { Content = JsonContent.Create(new { email = "nobody@x.test", password = "x" }) };
        m.Headers.Add("X-Forwarded-For", "6.6.6.6, 10.1.2.3");
        await c.SendAsync(m);
        var db = api.Db();
        var a = await db.LoginAttempts.Where(x => x.Email == "nobody@x.test").OrderByDescending(x => x.Id).FirstAsync();
        Assert.Equal("10.1.2.3", a.Ip);
    }
}
