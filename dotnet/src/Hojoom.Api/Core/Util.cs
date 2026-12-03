using System.Reflection;
using System.Security.Cryptography;
using System.ComponentModel.DataAnnotations.Schema;

namespace Hojoom.Api.Core;

/// <summary>خطأ مقصود يظهر نصه للمستخدم كما هو (مثل HttpError في الخادم الحالي).</summary>
public class ApiError(int status, string message, object? details = null) : Exception(message)
{
    public int Status { get; } = status;
    public object? Details { get; } = details;
}

public static class U
{
    /// <summary>نفس صيغة toISOString في الخادم الحالي — المقارنات النصية للتواريخ تعتمد عليها.</summary>
    public static string Now() => Iso(DateTime.UtcNow);
    public static string Iso(DateTime d) => d.ToUniversalTime().ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", System.Globalization.CultureInfo.InvariantCulture);
    public static string Uid(string prefix = "") => prefix + Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(10));
    public static string Sar(long halalas) => (halalas / 100m).ToString("#,##0.00", System.Globalization.CultureInfo.InvariantCulture);

    static readonly Dictionary<Type, (string name, PropertyInfo p)[]> Cols = [];
    /// <summary>يحوّل صف الجدول إلى كائن بأسماء الأعمدة الأصلية (snake_case) كما تعيده واجهة الخادم الحالي.</summary>
    public static Dictionary<string, object?> Row(object e)
    {
        var t = e.GetType();
        if (!Cols.TryGetValue(t, out var cols))
            lock (Cols) Cols[t] = cols = t.GetProperties().Select(p => (p.GetCustomAttribute<ColumnAttribute>()?.Name ?? p.Name, p)).ToArray();
        return cols.ToDictionary(c => c.name, c => c.p.GetValue(e));
    }
}
