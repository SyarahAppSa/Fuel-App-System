using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Hojoom.Data;
using Microsoft.EntityFrameworkCore;

namespace Hojoom.Api.Core;

/// <summary>خدمات مشتركة: مفاتيح المنصة، سجل التدقيق، الإشعارات، تشفير الأسرار.</summary>
public class Platform(HojoomDb db, IConfiguration cfg)
{
    /// <summary>بيئة التشغيل: Hojoom:Environment أو FUELAPP_ENV (نفس متغير الخادم الحالي).</summary>
    public bool IsProduction => (cfg["Hojoom:Environment"] ?? cfg["FUELAPP_ENV"]) == "production";

    /// <summary>مطابق لـ required() في security.js: موظفو المنصة إلزامي افتراضيًا في الإنتاج، ومديرو الشركات حسب المفتاح.</summary>
    public async Task<bool> TwoFaRequired(string role)
    {
        if (Roles.Platform.Contains(role)) return await Flag("security.require_2fa_platform", IsProduction);
        if (role is "client_admin" or "carrier_admin") return await Flag("security.require_2fa_company_admins", false);
        return false;
    }

    public async Task<T> Flag<T>(string key, T def)
    {
        var r = await db.PlatformFlags.AsNoTracking().FirstOrDefaultAsync(x => x.Key == key);
        if (r == null) return def;
        try { return JsonSerializer.Deserialize<T>(r.ValueJson) ?? def; } catch { return def; }
    }

    /// <summary>سجل التدقيق: باسم المستخدم الفعلي ورقم جلسته. لا تُمرَّر كلمات المرور أو الرموز في data أبدًا.</summary>
    public void Audit(Ctx? ctx, string action, string? entity, string? entityId, object? data = null, string? companyId = null, string? userId = null, string? role = null)
        => db.AuditLog.Add(new AuditLogRow
        {
            CompanyId = companyId ?? ctx?.CompanyId, UserId = userId ?? ctx?.UserId, MembershipRole = role ?? ctx?.Role, Action = action, Entity = entity, EntityId = entityId,
            DataJson = data == null ? null : JsonSerializer.Serialize(data, Json.Opts), LoginId = ctx?.LoginId, SupportId = ctx?.SupportId, At = U.Now(),
        });

    /// <summary>
    /// إشعار داخل المنصة. fanout_pending=1 يجعل مرسل الرسائل في الخادم الحالي يوزعه على واتساب/الإيميل
    /// (مهمة notifications_fanout) حتى يُنقل مرسل الرسائل إلى .NET.
    /// </summary>
    public async Task Notify(string companyId, string? role, string title, string? body, string? link, string? sourceKey)
    {
        var sql = "INSERT INTO notifications(company_id,role,title,body,link,source_key,fanout_pending) VALUES ({0},{1},{2},{3},{4},{5},1) ON CONFLICT(source_key) DO NOTHING";
        await db.Database.ExecuteSqlRawAsync(sql, companyId, (object?)role ?? DBNull.Value, title, (object?)body ?? DBNull.Value, (object?)link ?? DBNull.Value, (object?)sourceKey ?? DBNull.Value);
    }

    byte[]? key;
    /// <summary>نفس مفتاح الخادم الحالي: FUELAPP_SECRET_KEY (SHA-256)، وإلا ملف .fuelapp-secret.key بجانب القاعدة.</summary>
    byte[] Key()
    {
        if (key != null) return key;
        var env = cfg["FUELAPP_SECRET_KEY"];
        if (!string.IsNullOrEmpty(env)) return key = SHA256.HashData(Encoding.UTF8.GetBytes(env));
        var f = cfg["Hojoom:SecretKeyFile"];
        if (string.IsNullOrEmpty(f) || !File.Exists(f)) throw new ApiError(500, "مفتاح تشفير الأسرار غير مضبوط");
        return key = Convert.FromHexString(File.ReadAllText(f).Trim());
    }
    public string Decrypt(string blob)
    {
        var p = blob.Split('.').Select(Convert.FromBase64String).ToArray();
        var plain = new byte[p[2].Length];
        using var g = new AesGcm(Key(), 16);
        g.Decrypt(p[0], p[2], p[1], plain);
        return Encoding.UTF8.GetString(plain);
    }
}

public static class Json
{
    public static readonly JsonSerializerOptions Opts = new(JsonSerializerDefaults.Web) { PropertyNamingPolicy = null, Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
}

/// <summary>رمز التحقق بخطوتين (TOTP) ورموز الاسترداد — مطابق لـ services/security.js.</summary>
public static class Totp
{
    const string B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
    public static byte[] B32Decode(string s)
    {
        var clean = new string(s.ToUpperInvariant().Where(ch => B32.Contains(ch)).ToArray());
        int bits = 0, val = 0; var o = new List<byte>();
        foreach (var ch in clean) { val = (val << 5) | B32.IndexOf(ch); bits += 5; if (bits >= 8) { o.Add((byte)((val >> (bits - 8)) & 255)); bits -= 8; } }
        return [.. o];
    }
    public static string Code(string secret, long step)
    {
        var msg = new byte[8]; System.Buffers.Binary.BinaryPrimitives.WriteInt64BigEndian(msg, step);
        var h = HMACSHA1.HashData(B32Decode(secret), msg);
        var o = h[^1] & 15;
        var bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
        return (bin % 1_000_000).ToString("D6");
    }
    public static long? Match(string secret, string code)
    {
        var c = new string(code.Where(char.IsDigit).ToArray()); if (c.Length != 6) return null;
        var s = DateTimeOffset.UtcNow.ToUnixTimeSeconds() / 30;
        foreach (var d in new[] { 0, -1, 1 })
            if (CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Code(secret, s + d)), Encoding.ASCII.GetBytes(c))) return s + d;
        return null;
    }
    public static string HashRecovery(string c) => Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(new string(c.ToUpperInvariant().Where(char.IsAsciiLetterOrDigit).ToArray()))));
}
