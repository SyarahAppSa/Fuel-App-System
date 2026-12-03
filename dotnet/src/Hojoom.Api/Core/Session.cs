using Hojoom.Data;
using Microsoft.EntityFrameworkCore;

namespace Hojoom.Api.Core;

/// <summary>الأدوار وصلاحياتها — منقولة حرفيًا من server/auth.js (ROLE_CAPS) ويجب أن تبقى متطابقة أثناء النقل.</summary>
public static class Roles
{
    public static readonly Dictionary<string, string[]> Caps = new()
    {
        ["client_admin"] = ["team.manage", "wallet.manage", "org.manage", "order.create", "order.view", "price.view", "asset.view", "asset.manage", "nfc.manage", "fueling.create", "fueling.view", "inventory.view", "inventory.manage", "exception.decide", "report.view", "finance.view", "receipt.confirm", "doc.view"],
        ["procurement"] = ["order.create", "order.view", "price.view", "report.view", "doc.view", "asset.view", "inventory.view"],
        ["project_manager"] = ["order.view", "price.view", "asset.view", "asset.manage", "fueling.view", "inventory.view", "exception.decide", "report.view", "receipt.confirm", "doc.view"],
        ["fuel_supervisor"] = ["order.view", "asset.view", "nfc.manage", "fueling.create", "fueling.view", "inventory.view", "inventory.manage", "receipt.confirm"],
        ["finance"] = ["wallet.manage", "order.view", "price.view", "asset.view", "fueling.view", "inventory.view", "exception.decide", "report.view", "finance.view", "doc.view"],
        ["site_receiver"] = ["order.view", "receipt.confirm"],
        ["carrier_admin"] = ["team.manage", "carrier.dispatch", "carrier.fleet", "carrier.prices", "price.view"],
        ["dispatcher"] = ["carrier.dispatch", "price.view"],
        ["driver"] = ["driver.execute"],
        ["platform_admin"] = ["platform.admin", "platform.view", "platform.finance", "platform.export", "platform.manage", "platform.support", "platform.staff"],
        ["platform_ops"] = ["platform.view", "platform.export", "platform.manage"],
        ["platform_support"] = ["platform.support"],
        ["platform_reviewer"] = ["platform.view", "platform.finance", "platform.export"],
        ["supplier_admin"] = [], ["hr_officer"] = [], ["employee"] = [],
        ["storekeeper"] = ["asset.view"], ["line_manager"] = ["asset.view"],
    };
    public static readonly Dictionary<string, string> Labels = new()
    {
        ["client_admin"] = "مدير حساب الشركة", ["procurement"] = "المشتريات", ["project_manager"] = "مدير المشروع", ["fuel_supervisor"] = "مشرف الوقود",
        ["finance"] = "المالية", ["site_receiver"] = "مستلم الموقع", ["carrier_admin"] = "مدير الناقل", ["dispatcher"] = "مسؤول الإسناد", ["driver"] = "سائق",
        ["platform_admin"] = "إدارة هجوم", ["platform_ops"] = "العمليات (هجوم)", ["platform_reviewer"] = "المراجعة (هجوم)", ["platform_support"] = "موظف دعم هجوم",
        ["supplier_admin"] = "مدير المورد", ["hr_officer"] = "الموارد البشرية", ["employee"] = "موظف", ["storekeeper"] = "أمين مستودع", ["line_manager"] = "مدير معتمد",
    };
    public static readonly string[] Platform = ["platform_admin", "platform_ops", "platform_reviewer", "platform_support"];
}

/// <summary>سياق الجلسة لكل طلب (مقابل req.ctx في الخادم الحالي).</summary>
public class Ctx
{
    public string Token = null!; public string? LoginId; public string? Restricted; public string? SupportId; public bool Mfa;
    public string UserId = null!; public string UserName = null!; public string Email = null!;
    public string MembershipId = null!; public string CompanyId = null!; public string CompanyType = null!; public string CompanyName = null!;
    public string Role = null!; public string? ScopeBranchId; public string? ScopeProjectId;
    public HashSet<string> Caps = [];
    public bool Can(string c) => Caps.Contains(c);
    public bool IsSupport => SupportId != null;
}

public static class Sessions
{
    public const string Key = "hojoom.ctx";
    public static Ctx? Of(HttpContext h) => h.Items.TryGetValue(Key, out var c) ? c as Ctx : null;

    public static string? TokenOf(HttpRequest r)
    {
        var a = r.Headers.Authorization.ToString();
        return a.StartsWith("Bearer ") ? a[7..] : null; // لا نقبل الرمز في الرابط على المسارات المنقولة
    }

    /// <summary>يحمّل الجلسة: العضوية يجب أن تكون نشطة الآن (سحب الوصول يلغي الجلسة فورًا) ولم تنتهِ مدتها.</summary>
    public static readonly string[] BlockedCompany = ["suspended", "rejected"];
    public const string CompanyBlockedMsg = "حساب الشركة موقوف — تواصل مع إدارة هجوم";

    public static async Task<Ctx?> Load(HojoomDb db, Platform pf, string? token)
    {
        if (string.IsNullOrEmpty(token)) return null;
        var s = await (from se in db.Sessions
                       join m in db.Memberships on se.MembershipId equals m.Id
                       join u in db.Users on se.UserId equals u.Id
                       join c in db.Companies on m.CompanyId equals c.Id
                       where se.Token == token && m.Active == 1
                       select new { se, m, u, c }).AsNoTracking().FirstOrDefaultAsync();
        if (s == null || string.CompareOrdinal(s.se.ExpiresAt, U.Now()) < 0) return null;
        // الشركة الموقوفة/المرفوضة: الجلسة غير صالحة فورًا (pending تبقى لإكمال التسجيل)
        if (s.se.SupportId == null && s.c.Type != "platform" && BlockedCompany.Contains(s.c.Status)) return null;
        // سياسة الإلزام بالتحقق بخطوتين تسري على الجلسات المفتوحة: تُقيَّد بصفحة التفعيل دون إخراج المستخدم
        var restricted = s.se.Restricted;
        if (restricted == null && await pf.TwoFaRequired(s.m.Role) && !await db.User2fa.AnyAsync(x => x.UserId == s.u.Id && x.Enabled == 1)) restricted = "2fa_setup";
        return new Ctx
        {
            Token = token, LoginId = s.se.LoginId, Restricted = restricted, Mfa = s.se.Mfa == 1, SupportId = s.se.SupportId,
            UserId = s.u.Id, UserName = s.u.Name, Email = s.u.Email, MembershipId = s.m.Id, CompanyId = s.c.Id, CompanyType = s.c.Type, CompanyName = s.c.NameAr,
            Role = s.m.Role, ScopeBranchId = s.m.ScopeBranchId, ScopeProjectId = s.m.ScopeProjectId,
            Caps = [.. Roles.Caps.GetValueOrDefault(s.m.Role, [])],
        };
    }
}
