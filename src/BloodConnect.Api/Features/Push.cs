using System.ComponentModel.DataAnnotations;
using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using BloodConnect.Api.Data;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;

namespace BloodConnect.Api.Features;

public record PushSubscribeRequest([Required, StringLength(800)] string Endpoint);

/// <summary>
/// Web Push with VAPID (RFC 8292), built on System.Security.Cryptography. Pushes are empty: the service worker
/// fetches the donor's inbox itself when one arrives, so no request details pass through Google/Apple/Mozilla
/// and no payload encryption (RFC 8291) is needed.
/// </summary>
public sealed class WebPush(IServiceScopeFactory scopes, IHttpClientFactory http, IConfiguration config, ILogger<WebPush> log)
{
    // Browser push services. Anything else is refused so a subscription can't make the server call arbitrary URLs (SSRF).
    static readonly string[] Hosts = ["fcm.googleapis.com", ".push.services.mozilla.com", ".notify.windows.com", ".push.apple.com"];

    public static bool IsPushEndpoint(string endpoint) =>
        Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps && uri.IsDefaultPort
        && Hosts.Any(h => h.StartsWith('.') ? uri.Host.EndsWith(h, StringComparison.OrdinalIgnoreCase) : uri.Host.Equals(h, StringComparison.OrdinalIgnoreCase));

    readonly SemaphoreSlim gate = new(1, 1);
    ECDsa? key;
    string publicKey = "";

    /// <summary>The application server key browsers subscribe with (uncompressed P-256 point, base64url).</summary>
    public async Task<string> PublicKeyAsync(CancellationToken ct)
    {
        await EnsureKey(ct);
        return publicKey;
    }

    /// <summary>Generated once and kept in the database, because rotating it would orphan every subscription.</summary>
    async Task EnsureKey(CancellationToken ct)
    {
        if (key is not null) return;
        await gate.WaitAsync(ct);
        try
        {
            if (key is not null) return;
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            const string name = "vapid.pkcs8";
            var stored = await db.Settings.FindAsync([name], ct);
            var ecdsa = ECDsa.Create();
            if (stored is null)
            {
                ecdsa.GenerateKey(ECCurve.NamedCurves.nistP256);
                db.Settings.Add(new AppSetting { Key = name, Value = Convert.ToBase64String(ecdsa.ExportPkcs8PrivateKey()) });
                await db.SaveChangesAsync(ct);
            }
            else ecdsa.ImportPkcs8PrivateKey(Convert.FromBase64String(stored.Value), out _);

            var q = ecdsa.ExportParameters(false).Q;
            publicKey = WebEncoders.Base64UrlEncode([0x04, .. q.X!, .. q.Y!]);
            key = ecdsa;
        }
        finally { gate.Release(); }
    }

    /// <summary>Wakes every subscribed device of these users. Never throws: push is a best-effort extra on top of SignalR.</summary>
    public async Task NotifyAsync(IReadOnlyCollection<string> userIds, CancellationToken ct)
    {
        if (userIds.Count == 0) return;
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
            var subscriptions = await db.PushSubscriptions.Where(s => userIds.Contains(s.UserId)).ToListAsync(ct);
            if (subscriptions.Count == 0) return;
            await EnsureKey(ct);

            var client = http.CreateClient(nameof(WebPush));
            var gone = new System.Collections.Concurrent.ConcurrentBag<PushSubscription>();
            // In parallel: this runs on the single matching worker, so sending one at a time would hold up the next request.
            await Parallel.ForEachAsync(subscriptions, new ParallelOptions { MaxDegreeOfParallelism = 16, CancellationToken = ct }, async (s, ct) =>
            {
                try
                {
                    using var request = new HttpRequestMessage(HttpMethod.Post, s.Endpoint) { Content = new ByteArrayContent([]) };
                    request.Headers.TryAddWithoutValidation("Authorization", $"vapid t={Jwt(new Uri(s.Endpoint))}, k={publicKey}");
                    request.Headers.Add("TTL", "3600");
                    request.Headers.Add("Urgency", "high");
                    using var response = await client.SendAsync(request, ct);
                    if (response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Gone) gone.Add(s); // browser unsubscribed
                    else if (!response.IsSuccessStatusCode) log.LogWarning("Push to {Host} failed: {Status}", request.RequestUri!.Host, (int)response.StatusCode);
                }
                catch (HttpRequestException ex) { log.LogWarning(ex, "Push delivery failed"); }
                catch (TaskCanceledException ex) when (!ct.IsCancellationRequested) { log.LogWarning(ex, "Push delivery timed out"); }
            });
            if (!gone.IsEmpty)
            {
                db.PushSubscriptions.RemoveRange(gone);
                await db.SaveChangesAsync(ct);
            }
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            log.LogError(ex, "Push notification failed");
        }
    }

    string Jwt(Uri endpoint)
    {
        var subject = config["Push:Subject"] is { Length: > 0 } s ? s
            : config["Admin:Email"] is { Length: > 0 } e ? $"mailto:{e}"
            : config["App:BaseUrl"] is { Length: > 0 } b ? b
            : "mailto:admin@bloodconnect.local";
        static string Part(object o) => WebEncoders.Base64UrlEncode(JsonSerializer.SerializeToUtf8Bytes(o));
        var unsigned = Part(new { typ = "JWT", alg = "ES256" }) + "." + Part(new
        {
            aud = endpoint.GetLeftPart(UriPartial.Authority),
            exp = DateTimeOffset.UtcNow.AddHours(12).ToUnixTimeSeconds(),
            sub = subject,
        });
        // .NET signs in IEEE P1363 (r||s) form, which is what JWS ES256 expects.
        return unsigned + "." + WebEncoders.Base64UrlEncode(key!.SignData(Encoding.ASCII.GetBytes(unsigned), HashAlgorithmName.SHA256));
    }
}

public static class PushEndpoints
{
    /// <summary>Each stored endpoint is one outbound send per match, so a user's devices are capped (oldest dropped).</summary>
    public const int MaxPerUser = 10;

    public static void MapPush(this RouteGroupBuilder api)
    {
        var push = api.MapGroup("/push");
        push.MapGet("/key", async (WebPush p, CancellationToken ct) => Results.Ok(new { publicKey = await p.PublicKeyAsync(ct) }));

        var me = push.MapGroup("").RequireAuthorization();
        me.MapPost("/subscribe", async (PushSubscribeRequest r, AppDbContext db, ClaimsPrincipal user) =>
        {
            if (!WebPush.IsPushEndpoint(r.Endpoint)) return Common.Invalid("endpoint", "Not a browser push service address.");
            var existing = await db.PushSubscriptions.FirstOrDefaultAsync(s => s.Endpoint == r.Endpoint);
            var uid = user.UserId();
            if (existing is null) db.PushSubscriptions.Add(new PushSubscription { UserId = uid, Endpoint = r.Endpoint, CreatedAt = DateTime.UtcNow });
            else { existing.UserId = uid; existing.CreatedAt = DateTime.UtcNow; } // shared device: alerts follow whoever turned them on last
            await db.SaveChangesAsync();
            await db.PushSubscriptions.Where(s => s.UserId == uid).OrderByDescending(s => s.CreatedAt).ThenByDescending(s => s.Id)
                .Skip(MaxPerUser).ExecuteDeleteAsync();
            return Results.NoContent();
        }).RequireRateLimiting(RateLimits.SignUp); // 20 an hour per user: plenty for a few devices
        me.MapPost("/unsubscribe", async (PushSubscribeRequest r, AppDbContext db, ClaimsPrincipal user) =>
        {
            var uid = user.UserId();
            await db.PushSubscriptions.Where(s => s.Endpoint == r.Endpoint && s.UserId == uid).ExecuteDeleteAsync();
            return Results.NoContent();
        });
    }
}
