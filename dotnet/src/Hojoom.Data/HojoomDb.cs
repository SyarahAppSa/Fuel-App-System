using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace Hojoom.Data;

/// <summary>
/// قاعدة بيانات منصة هجوم. المحرك المستهدف PostgreSQL (ترحيلات EF Core في مجلد Migrations).
/// أثناء النقل التدريجي يمكن تشغيلها على ملف SQLite نفسه الذي يستخدمه الخادم الحالي (Provider=Sqlite)
/// وعندها لا تُطبّق الترحيلات لأن المخطط مملوك للخادم الحالي.
/// </summary>
public partial class HojoomDb(DbContextOptions<HojoomDb> options) : DbContext(options)
{
    public const string PgTimestampSql = "to_char(timezone('UTC', now()), 'YYYY-MM-DD\"T\"HH24:MI:SS.MS\"Z\"')";
    public const string SqliteTimestampSql = "strftime('%Y-%m-%dT%H:%M:%fZ','now')";

    public bool IsPostgres => Database.ProviderName?.Contains("Npgsql") == true;

    protected override void OnModelCreating(ModelBuilder b)
    {
        ConfigureGenerated(b, IsPostgres ? PgTimestampSql : SqliteTimestampSql);
        ConfigureHandWritten(b);
    }

    /// <summary>جداول أضافتها نسخة .NET (غير موجودة في الخادم الحالي).</summary>
    static void ConfigureHandWritten(ModelBuilder b)
    {
        b.Entity<IdempotencyKeyRow>(e =>
        {
            e.ToTable("idempotency_keys");
            e.HasKey(x => new { x.CompanyId, x.Key }).HasName("pk_idempotency_keys");
            e.Property(x => x.CompanyId).HasColumnName("company_id");
            e.Property(x => x.Key).HasColumnName("key").HasMaxLength(100);
            e.Property(x => x.Operation).HasColumnName("operation");
            e.Property(x => x.RequestHash).HasColumnName("request_hash");
            e.Property(x => x.ResponseJson).HasColumnName("response_json");
            e.Property(x => x.StatusCode).HasColumnName("status_code");
            e.Property(x => x.UserId).HasColumnName("user_id");
            e.Property(x => x.CreatedAt).HasColumnName("created_at");
        });
    }

    public static void Configure(DbContextOptionsBuilder o, string provider, string connection)
    {
        if (provider.Equals("Sqlite", StringComparison.OrdinalIgnoreCase)) o.UseSqlite(connection);
        else o.UseNpgsql(connection, n => n.MigrationsHistoryTable("__ef_migrations"));
    }
}

/// <summary>مفاتيح منع التكرار: إعادة إرسال نفس العملية تعيد النتيجة الأولى بدل تنفيذها مرة ثانية.</summary>
public class IdempotencyKeyRow
{
    public string CompanyId { get; set; } = null!;
    public string Key { get; set; } = null!;
    public string Operation { get; set; } = null!;
    public string RequestHash { get; set; } = null!;
    public string ResponseJson { get; set; } = null!;
    public int StatusCode { get; set; }
    public string? UserId { get; set; }
    public string CreatedAt { get; set; } = null!;
}

/// <summary>لأداة dotnet ef عند إنشاء الترحيلات (PostgreSQL).</summary>
public class DesignFactory : IDesignTimeDbContextFactory<HojoomDb>
{
    public HojoomDb CreateDbContext(string[] args)
    {
        var o = new DbContextOptionsBuilder<HojoomDb>();
        HojoomDb.Configure(o, "Postgres", Environment.GetEnvironmentVariable("HOJOOM_DB") ?? "Host=localhost;Database=hojoom_design;Username=postgres");
        return new HojoomDb(o.Options);
    }
}
