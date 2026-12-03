using Hojoom.Data;
using Microsoft.EntityFrameworkCore;
using Yarp.ReverseProxy.Forwarder;

namespace Hojoom.Api.Core;

public static class Guards
{
    public static Ctx Auth(HttpContext h) => Sessions.Of(h) ?? throw new ApiError(401, "يلزم تسجيل الدخول");
    public static Ctx Cap(HttpContext h, params string[] caps)
    {
        var c = Auth(h);
        return caps.Any(c.Can) ? c : throw new ApiError(403, "ليست لديك صلاحية لهذا الإجراء");
    }

    /// <summary>شاشات الشركات العميلة فقط. جلسات دعم الأدمن تُحوَّل للخادم الحالي لأن حارسها لم يُنقل بعد.</summary>
    public class ClientCompany(Legacy legacy) : IEndpointFilter
    {
        public async ValueTask<object?> InvokeAsync(EndpointFilterInvocationContext f, EndpointFilterDelegate next)
        {
            var ctx = Auth(f.HttpContext);
            if (ctx.IsSupport) { await legacy.Forward(f.HttpContext); return Results.Empty; }
            if (ctx.CompanyType != "client") throw new ApiError(403, "هذه الشاشة للشركات العميلة");
            return await next(f);
        }
    }
}

/// <summary>الخادم الحالي (Node) لكل ما لم يُنقل بعد — النقل التدريجي.</summary>
public class Legacy(IHttpForwarder fwd, IConfiguration cfg)
{
    static readonly HttpMessageInvoker Client = new(new SocketsHttpHandler { UseProxy = false, AllowAutoRedirect = false, UseCookies = false, ConnectTimeout = TimeSpan.FromSeconds(10) });
    public string? Url => cfg["Legacy:BaseUrl"];
    public async Task Forward(HttpContext h)
    {
        if (string.IsNullOrEmpty(Url)) { h.Response.StatusCode = 404; await h.Response.WriteAsJsonAsync(new { error = "المسار غير موجود" }); return; }
        if (h.Request.Body.CanSeek) h.Request.Body.Position = 0;
        h.Request.Headers["X-Forwarded-For"] = Auth.ClientInfo.Ip(h);
        var err = await fwd.SendAsync(h, Url, Client, new ForwarderRequestConfig { ActivityTimeout = TimeSpan.FromMinutes(5) });
        if (err != ForwarderError.None && !h.Response.HasStarted) { h.Response.StatusCode = 502; await h.Response.WriteAsJsonAsync(new { error = "الخدمة غير متاحة مؤقتًا" }); }
    }
}
