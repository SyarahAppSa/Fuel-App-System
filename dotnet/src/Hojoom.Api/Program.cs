using System.Threading.RateLimiting;
using Hojoom.Api.Auth;
using Hojoom.Api.Core;
using Hojoom.Api.Wallet;
using Hojoom.Data;
using Microsoft.EntityFrameworkCore;
using Scalar.AspNetCore;

var builder = WebApplication.CreateBuilder(args);
var cfg = builder.Configuration;
var env = cfg["Hojoom:Environment"] ?? cfg["FUELAPP_ENV"] ?? "staging"; // staging | production
var provider = cfg["Database:Provider"] ?? "Postgres";
var conn = cfg.GetConnectionString("Hojoom") ?? throw new InvalidOperationException("ConnectionStrings__Hojoom غير مضبوط");

// روابط طويلة مستخدمة فعلًا (ملصقات QR لـ500 أصل في رابط واحد ≈ 12.5KB) ورفع ملفات حتى 15MB كالخادم الحالي
builder.WebHost.ConfigureKestrel(k => { k.Limits.MaxRequestLineSize = 64 * 1024; k.Limits.MaxRequestHeadersTotalSize = 96 * 1024; k.Limits.MaxRequestBodySize = 16 * 1024 * 1024; });
builder.Services.AddDbContext<HojoomDb>(o => HojoomDb.Configure(o, provider, conn));
builder.Services.AddScoped<Platform>();
builder.Services.AddScoped<WalletService>();
builder.Services.AddSingleton<Legacy>();
builder.Services.AddHttpForwarder();
builder.Services.AddOpenApi("v1", o => o.AddDocumentTransformer((d, _, _) =>
{
    d.Info.Title = "واجهة منصة هجوم (.NET)";
    d.Info.Description = "المسارات المنقولة إلى ASP.NET Core. بقية المسارات (/api/*) تعمل من الخادم الحالي عبر نفس العنوان إلى أن تُنقل. المصادقة: Authorization: Bearer <token>. المبالغ بالهللة.";
    return Task.CompletedTask;
}));
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = 429;
    o.OnRejected = async (c, ct) => await c.HttpContext.Response.WriteAsJsonAsync(new { error = "طلبات كثيرة — انتظر قليلًا ثم أعد المحاولة" }, ct);
    o.AddPolicy("auth", h => RateLimitPartition.GetFixedWindowLimiter(ClientInfo.Ip(h) ?? "?", _ => new FixedWindowRateLimiterOptions { PermitLimit = cfg.GetValue("Hojoom:AuthRatePerMinute", 20), Window = TimeSpan.FromMinutes(1) }));
});
builder.Services.ConfigureHttpJsonOptions(o => { o.SerializerOptions.NumberHandling = System.Text.Json.Serialization.JsonNumberHandling.AllowReadingFromString; o.SerializerOptions.PropertyNamingPolicy = null; o.SerializerOptions.Encoder = Json.Opts.Encoder; });

var app = builder.Build();
var legacy = app.Services.GetRequiredService<Legacy>();

// ١) ترويسات الأمان
app.Use(async (h, next) =>
{
    var hd = h.Response.Headers;
    hd.XContentTypeOptions = "nosniff"; hd["Referrer-Policy"] = "same-origin"; hd.XFrameOptions = "SAMEORIGIN";
    if (env == "production") hd.StrictTransportSecurity = "max-age=31536000; includeSubDomains";
    await next();
});
// ٢) أخطاء موحدة بنفس صيغة الخادم الحالي: { error, details }
app.Use(async (h, next) =>
{
    try { await next(); }
    catch (ApiError e) when (!h.Response.HasStarted) { h.Response.StatusCode = e.Status; await h.Response.WriteAsJsonAsync(new { error = e.Message, details = e.Details }); }
    catch (BadHttpRequestException) when (!h.Response.HasStarted) { h.Response.StatusCode = 400; await h.Response.WriteAsJsonAsync(new { error = "بيانات الطلب غير صالحة" }); }
    catch (Exception e) when (!h.Response.HasStarted)
    {
        app.Logger.LogError(e, "خطأ غير متوقع {Path}", h.Request.Path);
        h.Response.StatusCode = 500; await h.Response.WriteAsJsonAsync(new { error = "خطأ داخلي في الخادم" });
    }
});
// ٣) الإنتاج: لا دخول تجريبي ولا روابط بوابات بلا كلمة مرور، حتى لو فُعّل خطأً في الخادم الحالي
if (env == "production")
    app.Use(async (h, next) =>
    {
        var p = h.Request.Path.Value ?? "";
        if (p.StartsWith("/api/demo/enter") || p.StartsWith("/portal/")) { h.Response.StatusCode = 404; await h.Response.WriteAsJsonAsync(new { error = "المسار غير موجود" }); return; }
        if (p == "/api/demo/config") { await h.Response.WriteAsJsonAsync(new { open = false }); return; }
        if (p == "/api/demo-accounts") { await h.Response.WriteAsJsonAsync(Array.Empty<object>()); return; }
        await next();
    });
app.UseRateLimiter();
// ٤) الجلسة + بوابة تفعيل التحقق بخطوتين + وضع الصيانة (نفس قواعد server/app.js)
var setupAllowed = new System.Text.RegularExpressions.Regex(@"^/(me|security/2fa/(status|setup|confirm)|auth/logout|demo/config|lookups|notifications)");
var maintenanceFree = new System.Text.RegularExpressions.Regex(@"^/(auth|security|demo|public|tracking/ingest|webhooks)");
app.UseWhen(h => h.Request.Path.StartsWithSegments("/api/wallet") || h.Request.Path.StartsWithSegments("/api/auth/logout"), b => b.Use(async (h, next) =>
{
    h.Request.EnableBuffering();
    var db = h.RequestServices.GetRequiredService<HojoomDb>();
    var pf = h.RequestServices.GetRequiredService<Platform>();
    var ctx = await Sessions.Load(db, pf, Sessions.TokenOf(h.Request));
    if (ctx != null) h.Items[Sessions.Key] = ctx;
    var sub = h.Request.Path.Value!["/api".Length..];
    if (ctx?.Restricted == "2fa_setup" && !setupAllowed.IsMatch(sub)) throw new ApiError(403, "فعّل التحقق بخطوتين أولًا لمتابعة استخدام المنصة", new { code = "2fa_setup" });
    if (ctx != null && !HttpMethods.IsGet(h.Request.Method) && !ctx.Can("platform.admin") && !maintenanceFree.IsMatch(sub) && await pf.Flag("maintenance.read_only", false))
        throw new ApiError(503, await pf.Flag("maintenance.message", "المنصة في وضع الصيانة مؤقتًا — العرض متاح والتعديل موقوف"));
    if (ctx?.LoginId != null)
    {
        var lid = ctx.LoginId; var cutoff = U.Iso(DateTime.UtcNow.AddSeconds(-30)); var nowIso = U.Now();
        await db.LoginSessions.Where(x => x.Id == lid && string.Compare(x.LastSeenAt, cutoff) < 0).ExecuteUpdateAsync(x => x.SetProperty(p => p.LastSeenAt, nowIso));
    }
    await next();
}));

// ٥) المسارات المنقولة
var api = app.MapGroup("/api");
api.AddEndpointFilter(async (f, next) => { f.HttpContext.Response.Headers["X-Hojoom-Engine"] = "dotnet"; return await next(f); });
api.MapGet("/net/health", async (HojoomDb db) =>
{
    var t = System.Diagnostics.Stopwatch.StartNew(); await db.Database.ExecuteSqlRawAsync("SELECT 1");
    return Results.Ok(new { ok = true, engine = ".NET " + Environment.Version, provider, env, legacy = legacy.Url != null, db_ms = t.ElapsedMilliseconds, at = U.Now() });
}).WithTags("التشغيل").WithSummary("فحص صحة خدمة .NET وقاعدة البيانات");
AuthEndpoints.Map(api);
WalletEndpoints.Map(api);
app.MapOpenApi("/api/openapi/{documentName}.json");
app.MapScalarApiReference("/api/docs", o => o.WithTitle("واجهة منصة هجوم").WithOpenApiRoutePattern("/api/openapi/{documentName}.json"));

// ٦) كل ما عدا ذلك (الواجهة وبقية المسارات) يذهب للخادم الحالي
app.Map("/{**rest}", legacy.Forward).ExcludeFromDescription();

if (provider == "Postgres" && cfg.GetValue("Database:MigrateOnStart", false))
    using (var s = app.Services.CreateScope()) await s.ServiceProvider.GetRequiredService<HojoomDb>().Database.MigrateAsync();

app.Run();

public partial class Program;
