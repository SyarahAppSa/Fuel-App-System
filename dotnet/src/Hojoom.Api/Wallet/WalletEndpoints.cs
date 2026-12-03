using Hojoom.Api.Core;
using Microsoft.AspNetCore.Mvc;

namespace Hojoom.Api.Wallet;

public static class WalletEndpoints
{
    public static void Map(RouteGroupBuilder api)
    {
        var g = api.MapGroup("/wallet").WithTags("المحفظة والأرصدة").AddEndpointFilter<Guards.ClientCompany>();
        g.MapGet("", async (HttpContext h, WalletService w) =>
        {
            var ctx = Guards.Cap(h, "wallet.manage", "finance.view", "order.create");
            return Results.Json(new { wallet = await w.View(ctx), credit = await w.Credit(ctx), authorizations = await w.Authorizations(ctx.CompanyId) }, Json.Opts);
        }).WithSummary("المحفظة الرئيسية والفروع والحركات والدفع الآجل");
        g.MapPost("/allocate", (HttpContext h, WalletService w, AllocateBody b, [FromHeader(Name = "Idempotency-Key")] string? key) => w.Allocate(Guards.Cap(h, "wallet.manage"), b, key))
            .WithSummary("توزيع رصيد لفرع أو استرجاعه (يدعم Idempotency-Key)");
        g.MapPost("/withdraw", (HttpContext h, WalletService w, WithdrawBody b, [FromHeader(Name = "Idempotency-Key")] string? key) => w.Withdraw(Guards.Cap(h, "wallet.manage"), b, key))
            .WithSummary("طلب سحب من المحفظة الرئيسية لآيبان (يدعم Idempotency-Key)");
    }
}
