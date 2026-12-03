using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using Hojoom.Api.Core;
using Hojoom.Data;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Npgsql;

namespace Hojoom.Tests;

/// <summary>
/// بيئة اختبار معزولة: قاعدة PostgreSQL جديدة لكل تشغيل (أو SQLite عند HOJOOM_TEST_PROVIDER=Sqlite)
/// تُنشأ بترحيلات EF Core وتُعبأ ببيانات تجريبية صغيرة معروفة.
/// </summary>
public class Api : WebApplicationFactory<Program>, IAsyncLifetime
{
    public const string Pw = "Test@12345";
    public static readonly string Provider = Environment.GetEnvironmentVariable("HOJOOM_TEST_PROVIDER") ?? "Postgres";
    readonly string dbName = "hojoom_test_" + Guid.NewGuid().ToString("N")[..10];
    readonly string pgBase = Environment.GetEnvironmentVariable("HOJOOM_TEST_PG") ?? "Host=localhost;Username=postgres;Password=pg";
    string sqliteFile = "";
    public string Conn => Provider == "Sqlite" ? $"Data Source={sqliteFile};Default Timeout=30" : pgBase + ";Database=" + dbName + ";Maximum Pool Size=60";

    protected override void ConfigureWebHost(IWebHostBuilder b)
    {
        b.UseSetting("ConnectionStrings:Hojoom", Conn);
        b.UseSetting("Database:Provider", Provider);
        b.UseSetting("Legacy:BaseUrl", "");
        b.UseSetting("Hojoom:Environment", "production");
        b.UseSetting("FUELAPP_SECRET_KEY", "test-secret");
        b.UseSetting("Hojoom:AuthRatePerMinute", "1000");
    }

    public async Task InitializeAsync()
    {
        if (Provider == "Sqlite") sqliteFile = Path.Combine(Path.GetTempPath(), dbName + ".db");
        else { await using var c = new NpgsqlConnection(pgBase + ";Database=postgres"); await c.OpenAsync(); await new NpgsqlCommand($"CREATE DATABASE {dbName}", c).ExecuteNonQueryAsync(); }
        using var s = Services.CreateScope();
        var db = s.ServiceProvider.GetRequiredService<HojoomDb>();
        if (Provider == "Sqlite") await db.Database.EnsureCreatedAsync(); else await db.Database.MigrateAsync();
        await Seed.Run(db);
    }
    async Task IAsyncLifetime.DisposeAsync()
    {
        await base.DisposeAsync();
        if (Provider == "Sqlite") { File.Delete(sqliteFile); return; }
        NpgsqlConnection.ClearAllPools();
        await using var c = new NpgsqlConnection(pgBase + ";Database=postgres"); await c.OpenAsync();
        await new NpgsqlCommand($"DROP DATABASE IF EXISTS {dbName} WITH (FORCE)", c).ExecuteNonQueryAsync();
    }

    public HojoomDb Db() => Services.CreateScope().ServiceProvider.GetRequiredService<HojoomDb>();

    public async Task<HttpClient> As(string email)
    {
        var c = CreateClient();
        var r = await c.PostAsJsonAsync("/api/auth/login", new { email, password = Pw });
        r.EnsureSuccessStatusCode();
        var tok = (await r.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("token").GetString();
        c.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", tok);
        return c;
    }
    public async Task<long> Ledger(string company, string? branch) =>
        await Db().WalletLedger.Where(l => l.CompanyId == company && l.BranchId == branch).SumAsync(l => (long?)l.AmountHalalas) ?? 0;
}

public static class Seed
{
    public static async Task Run(HojoomDb db)
    {
        var t = U.Now();
        void Co(string id, string type, string name, long demo = 0) => db.Companies.Add(new CompaniesRow { Id = id, Type = type, NameAr = name, Status = "approved", IsDemo = demo, SettingsJson = "{}", CreatedAt = t });
        Co("co_fuelapp", "platform", "منصة هجوم"); Co("co_a", "client", "شركة أ"); Co("co_b", "client", "شركة ب"); Co("co_car", "carrier", "ناقل"); Co("co_demo", "client", "شركة عرض", 1); Co("co_susp", "client", "شركة ستوقف");
        db.Branches.Add(new BranchesRow { Id = "br_a1", CompanyId = "co_a", Name = "فرع الرياض" });
        db.Branches.Add(new BranchesRow { Id = "br_a2", CompanyId = "co_a", Name = "فرع جدة" });
        db.Branches.Add(new BranchesRow { Id = "br_b1", CompanyId = "co_b", Name = "فرع الدمام" });
        var hash = Passwords.Hash(Api.Pw);
        void Usr(string id, string email, string co, string role, string? branch = null)
        {
            db.Users.Add(new UsersRow { Id = id, Name = id, Email = email, PasswordHash = hash, CreatedAt = t });
            db.Memberships.Add(new MembershipsRow { Id = "m_" + id, UserId = id, CompanyId = co, Role = role, Active = 1, ScopeBranchId = branch });
        }
        Usr("u_admin_a", "admin@a.test", "co_a", "client_admin");
        Usr("u_fin_a", "fin@a.test", "co_a", "finance");
        Usr("u_branch_a", "branch@a.test", "co_a", "client_admin", "br_a1");
        Usr("u_recv_a", "recv@a.test", "co_a", "site_receiver");
        Usr("u_admin_b", "admin@b.test", "co_b", "client_admin");
        Usr("u_car", "car@car.test", "co_car", "carrier_admin");
        Usr("u_plat", "plat@hojoom.test", "co_fuelapp", "platform_admin");
        Usr("u_demo", "demo@demo.test", "co_demo", "client_admin");
        Usr("u_susp", "admin@susp.test", "co_susp", "client_admin");
        db.WalletLedger.Add(new WalletLedgerRow { Id = "wl_seed_a", CompanyId = "co_a", Kind = "topup", AmountHalalas = 100_000_00, Note = "شحن", CreatedAt = t });
        db.WalletLedger.Add(new WalletLedgerRow { Id = "wl_seed_b", CompanyId = "co_b", Kind = "topup", AmountHalalas = 50_000_00, Note = "شحن", CreatedAt = t });
        await db.SaveChangesAsync();
    }
}
