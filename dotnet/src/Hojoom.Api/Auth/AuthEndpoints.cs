using System.Security.Cryptography;
using System.Text.Json;
using Hojoom.Api.Core;
using Hojoom.Data;
using Microsoft.EntityFrameworkCore;

namespace Hojoom.Api.Auth;

public record LoginBody(string? email, string? password, string? membership_id);
public record TwoFaBody(string? challenge, string? code);

/// <summary>الدخول والجلسات — نفس عقد الخادم الحالي (POST /api/auth/login و /2fa و /logout) مع حد للمحاولات.</summary>
public static class AuthEndpoints
{
    /// <summary>حدود محاولات الدخول الفاشلة خلال 15 دقيقة (تُقرأ من سجل المحاولات المشترك بين الخادمين).</summary>
    public const int MaxFailsPerEmail = 5, MaxFailsPerIp = 30;
    const string Pending2fa = "بانتظار رمز التحقق بخطوتين";
    /// <summary>رفض لا يعني تخمينًا خاطئًا — لا يُحسب ضمن المحاولات الفاشلة (مطابق لـ NOT_GUESS في auth.js).</summary>
    static readonly string[] NotGuess = [Pending2fa, "لا توجد عضوية نشطة", "السائق موقوف", "حساب الشركة موقوف", "حساب عرض تجريبي في بيئة التشغيل", "مقفل مؤقتًا"];
    const string LockedMsg = "محاولات دخول فاشلة كثيرة — انتظر 15 دقيقة ثم أعد المحاولة";

    public static void Map(RouteGroupBuilder api)
    {
        var g = api.MapGroup("/auth").WithTags("الدخول والجلسات");
        g.MapPost("/login", Login).WithSummary("الدخول بالبريد وكلمة المرور").RequireRateLimiting("auth");
        g.MapPost("/2fa", TwoFa).WithSummary("إكمال الدخول برمز التحقق بخطوتين").RequireRateLimiting("auth");
        g.MapPost("/logout", Logout).WithSummary("الخروج وإنهاء الجلسة");
    }

    static async Task<IResult> Login(LoginBody b, HojoomDb db, Platform pf, HttpContext h)
    {
        var em = (b.email ?? "").Trim().ToLowerInvariant();
        await Throttle(db, h, em, null);
        var u = await db.Users.FirstOrDefaultAsync(x => x.Email == em);
        if (u == null || !Passwords.Verify(b.password ?? "", u.PasswordHash))
        {
            await Attempt(db, h, em, u?.Id, null, "password", "failed", u != null ? "كلمة مرور غير صحيحة" : "بريد غير مسجل");
            throw new ApiError(401, "البريد أو كلمة المرور غير صحيحة");
        }
        // محاولات رمز التحقق الفاشلة تُحسب على المستخدم عبر كل التحديات: لا يُصدر تحدٍّ جديد أثناء القفل
        await Throttle(db, h, em, u.Id);
        var all = await (from m in db.Memberships join c in db.Companies on m.CompanyId equals c.Id
                         where m.UserId == u.Id && m.Active == 1 orderby m.Id
                         select new { id = m.Id, role = m.Role, company_id = c.Id, company_name = c.NameAr, company_type = c.Type, status = c.Status, demo = c.IsDemo }).ToListAsync();
        if (all.Count == 0) { await Attempt(db, h, em, u.Id, null, "password", "failed", "لا توجد عضوية نشطة"); throw new ApiError(403, "لا توجد عضوية نشطة"); }
        // بيئة التشغيل: حسابات العرض (كل عضوياتها في شركات تجريبية) لا تدخل بكلمة المرور المنشورة
        if (pf.IsProduction && all.All(x => x.demo == 1)) { await Attempt(db, h, em, u.Id, null, "password", "failed", "حساب عرض تجريبي في بيئة التشغيل"); throw new ApiError(403, "حسابات العرض التجريبي غير متاحة في بيئة التشغيل"); }
        var ms = all.Where(x => x.company_type == "platform" || !Sessions.BlockedCompany.Contains(x.status)).Select(x => new { x.id, x.role, x.company_id, x.company_name, x.company_type }).ToList();
        if (ms.Count == 0) { await Attempt(db, h, em, u.Id, all[0].company_id, "password", "failed", "حساب الشركة موقوف"); throw new ApiError(403, Sessions.CompanyBlockedMsg); }
        var m0 = ms.FirstOrDefault(x => x.id == b.membership_id) ?? ms[0];
        var msOut = ms.Select(x => new { x.id, x.role, x.company_id, x.company_name, x.company_type, role_ar = Roles.Labels.GetValueOrDefault(x.role) }).ToList();
        if (await db.User2fa.AnyAsync(x => x.UserId == u.Id && x.Enabled == 1))
        {
            var id = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(24));
            db.LoginChallenges.Add(new LoginChallengesRow { Id = id, UserId = u.Id, MembershipId = m0.id, ExpiresAt = U.Iso(DateTime.UtcNow.AddMinutes(5)), CreatedAt = U.Now() });
            await Attempt(db, h, em, u.Id, m0.company_id, "password", "failed", Pending2fa);
            return Results.Ok(new { need_2fa = true, challenge = id, memberships = msOut });
        }
        var required = await pf.TwoFaRequired(m0.role);
        var (token, loginId) = await CreateSession(db, h, u.Id, m0.id, "password", required ? "2fa_setup" : null, mfa: false);
        await Attempt(db, h, em, u.Id, m0.company_id, "password", "success", null, loginId);
        pf.Audit(null, "auth.login", "user", u.Id, null, m0.company_id, u.Id, m0.role);
        await db.SaveChangesAsync();
        return Results.Ok(new { token, memberships = msOut, setup_2fa = required ? true : (bool?)null });
    }

    static async Task<IResult> TwoFa(TwoFaBody b, HojoomDb db, Platform pf, HttpContext h)
    {
        var c = await db.LoginChallenges.FirstOrDefaultAsync(x => x.Id == (b.challenge ?? ""));
        if (c != null) await Throttle(db, h, await db.Users.Where(x => x.Id == c.UserId).Select(x => x.Email).FirstOrDefaultAsync() ?? "", c.UserId, "2fa");
        string? fail = null; string method = "totp"; int? remaining = null;
        if (c == null || string.CompareOrdinal(c.ExpiresAt, U.Now()) < 0) fail = "انتهت مهلة الدخول — أعد إدخال البريد وكلمة المرور";
        else if (c.Attempts >= 5) { db.LoginChallenges.Remove(c); await db.SaveChangesAsync(); throw new ApiError(429, "محاولات كثيرة — أعد تسجيل الدخول"); }
        else
        {
            var f = await db.User2fa.FirstOrDefaultAsync(x => x.UserId == c.UserId && x.Enabled == 1);
            var code = (b.code ?? "").Trim();
            if (f == null) fail = "التحقق بخطوتين غير مفعّل";
            else if (System.Text.RegularExpressions.Regex.IsMatch(code.Replace(" ", ""), @"^\d{6}$"))
            {
                var step = Totp.Match(pf.Decrypt(f.SecretEnc), code);
                if (step == null) fail = "رمز التحقق غير صحيح";
                else if (f.LastStep != null && step <= f.LastStep) fail = "هذا الرمز استُخدم — انتظر الرمز التالي";
                else f.LastStep = step;
            }
            else
            {
                var list = JsonSerializer.Deserialize<List<string>>(f.RecoveryJson) ?? [];
                var i = list.IndexOf(Totp.HashRecovery(code));
                if (i < 0) fail = "رمز التحقق غير صحيح";
                else { list.RemoveAt(i); f.RecoveryJson = JsonSerializer.Serialize(list); method = "recovery"; remaining = list.Count; }
            }
        }
        if (fail != null)
        {
            if (c != null) c.Attempts++;
            await Attempt(db, h, null, c?.UserId, null, "2fa", "failed", fail);
            await db.SaveChangesAsync();
            throw new ApiError(401, fail);
        }
        db.LoginChallenges.Remove(c!);
        var m = await db.Memberships.FirstOrDefaultAsync(x => x.Id == c!.MembershipId && x.Active == 1) ?? throw new ApiError(403, "لا توجد عضوية نشطة");
        var co = await db.Companies.AsNoTracking().FirstAsync(x => x.Id == m.CompanyId);
        if (co.Type != "platform" && Sessions.BlockedCompany.Contains(co.Status)) { await db.SaveChangesAsync(); throw new ApiError(403, Sessions.CompanyBlockedMsg); }
        var (token, loginId) = await CreateSession(db, h, c!.UserId, m.Id, "password", null, mfa: true);
        var email = await db.Users.Where(x => x.Id == c.UserId).Select(x => x.Email).FirstAsync();
        await Attempt(db, h, email, c.UserId, m.CompanyId, method == "recovery" ? "2fa_recovery" : "2fa", "success", null, loginId);
        pf.Audit(null, "auth.login", "user", c.UserId, new { second_factor = method }, m.CompanyId, c.UserId, m.Role);
        await db.SaveChangesAsync();
        return Results.Ok(new { token, recovery_remaining = remaining });
    }

    static async Task<IResult> Logout(HojoomDb db, HttpContext h)
    {
        var ctx = Sessions.Of(h) ?? throw new ApiError(401, "يلزم تسجيل الدخول");
        await EndSession(db, ctx.Token, "logout");
        return Results.Ok(new { ok = true });
    }

    /// <summary>منع التخمين: 5 محاولات فاشلة للحساب (بريد أو مستخدم) أو 30 لعنوان IP خلال 15 دقيقة (مطابق لـ assertNotLocked).</summary>
    public static async Task Throttle(HojoomDb db, HttpContext h, string email, string? userId, string method = "password")
    {
        var since = U.Iso(DateTime.UtcNow.AddMinutes(-15)); var ip = ClientInfo.Ip(h);
        var q = db.LoginAttempts.Where(a => a.Result == "failed" && string.Compare(a.At, since) >= 0 && (a.Reason == null || !NotGuess.Contains(a.Reason)));
        var e = email == "" ? "-" : email; var uid = userId ?? "-";
        if (await q.CountAsync(a => a.Email == e || a.UserId == uid) >= MaxFailsPerEmail || ip != null && await q.CountAsync(a => a.Ip == ip) >= MaxFailsPerIp)
        {
            await Attempt(db, h, email, userId, null, method, "failed", "مقفل مؤقتًا");
            throw new ApiError(429, LockedMsg, new { code = "locked", retry_after_s = 900 });
        }
    }

    public static async Task<(string token, string loginId)> CreateSession(HojoomDb db, HttpContext h, string userId, string membershipId, string kind, string? restricted, bool mfa)
    {
        var token = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
        var exp = U.Iso(DateTime.UtcNow.AddDays(7)); var t = U.Now();
        var m = await db.Memberships.AsNoTracking().FirstAsync(x => x.Id == membershipId);
        var pb = m.ScopeProjectId == null ? null : await db.Projects.Where(p => p.Id == m.ScopeProjectId).Select(p => p.BranchId).FirstOrDefaultAsync();
        var ua = h.Request.Headers.UserAgent.ToString(); if (ua.Length > 400) ua = ua[..400];
        var d = ClientInfo.Parse(ua);
        var loginId = U.Uid("lgn_");
        db.LoginSessions.Add(new LoginSessionsRow
        {
            Id = loginId, No = await NextLoginNo(db), UserId = userId, MembershipId = membershipId, CompanyId = m.CompanyId, Role = m.Role, BranchId = m.ScopeBranchId ?? pb,
            Kind = kind, Ip = ClientInfo.Ip(h), UserAgent = ua == "" ? null : ua, Device = d.device, Os = d.os, Browser = d.browser, StartedAt = t, LastSeenAt = t, ExpiresAt = exp,
        });
        db.Sessions.Add(new SessionsRow { Token = token, UserId = userId, MembershipId = membershipId, ExpiresAt = exp, LoginId = loginId, Restricted = restricted, Mfa = mfa ? 1 : 0 });
        return (token, loginId);
    }
    static async Task<string> NextLoginNo(HojoomDb db)
    {
        var v = await db.Database.SqlQueryRaw<long>("INSERT INTO counters(name,value) VALUES('login_session',1) ON CONFLICT(name) DO UPDATE SET value = counters.value + 1 RETURNING value AS \"Value\"").ToListAsync();
        return "S-" + (1000 + v[0]);
    }
    public static async Task EndSession(HojoomDb db, string token, string reason)
    {
        var s = await db.Sessions.FirstOrDefaultAsync(x => x.Token == token);
        if (s == null) return;
        if (s.LoginId != null)
            await db.LoginSessions.Where(x => x.Id == s.LoginId && x.EndedAt == null).ExecuteUpdateAsync(x => x.SetProperty(p => p.EndedAt, U.Now()).SetProperty(p => p.EndReason, reason));
        db.Sessions.Remove(s); await db.SaveChangesAsync();
    }
    static async Task Attempt(HojoomDb db, HttpContext h, string? email, string? userId, string? companyId, string method, string result, string? reason, string? loginId = null)
    {
        var d = ClientInfo.Parse(h.Request.Headers.UserAgent.ToString());
        db.LoginAttempts.Add(new LoginAttemptsRow { At = U.Now(), Email = email == "" ? null : email, UserId = userId, CompanyId = companyId, Method = method, Result = result, Reason = reason, Ip = ClientInfo.Ip(h), Device = d.device, Os = d.os, Browser = d.browser, LoginId = loginId });
        if (result == "failed") await db.SaveChangesAsync();
    }
}

public static class ClientInfo
{
    public static string? Ip(HttpContext h)
    {
        // آخر قيمة يضيفها وسيط المنصة المستضيفة (مثل trust proxy = 1 في الخادم الحالي)؛ القيم الأولى يرسلها العميل ويمكن تزويرها
        var hops = h.Request.Headers["X-Forwarded-For"].ToString().Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var trust = int.TryParse(Environment.GetEnvironmentVariable("FUELAPP_TRUST_PROXY"), out var t) && t > 0 ? t : 1;
        var f = hops.Length >= trust ? hops[^trust] : "";
        var ip = f != "" ? f : h.Connection.RemoteIpAddress?.ToString();
        return ip?.Replace("::ffff:", "");
    }
    public static (string? device, string? os, string? browser) Parse(string ua)
    {
        if (string.IsNullOrEmpty(ua)) return (null, null, null);
        bool Has(string s) => ua.Contains(s, StringComparison.Ordinal);
        var bot = System.Text.RegularExpressions.Regex.IsMatch(ua, "node|undici|curl|axios|python", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        var os = Has("iPhone") || Has("iPad") ? "iOS" : Has("Android") ? "Android" : Has("Windows NT 10") ? "Windows 10/11" : Has("Windows") ? "Windows" : Has("Mac OS X") ? "macOS" : Has("CrOS") ? "ChromeOS" : Has("Linux") ? "Linux" : "غير معروف";
        var br = Has("Edg/") ? "Edge" : Has("SamsungBrowser") ? "Samsung Internet" : Has("OPR/") ? "Opera" : Has("CriOS") || Has("Chrome/") ? "Chrome" : Has("Firefox") || Has("FxiOS") ? "Firefox" : Has("Safari/") ? "Safari" : bot ? "برنامج (API)" : "غير معروف";
        var dev = Has("iPad") || Has("Tablet") || (Has("Android") && !Has("Mobile")) ? "جهاز لوحي" : Has("iPhone") || Has("Mobile") || Has("Android") ? "جوال" : bot ? "خادم/برنامج" : "كمبيوتر";
        return (dev, os, br);
    }
}
