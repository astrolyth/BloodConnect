using System.Threading.Channels;
using BloodConnect.Api.Data;
using BloodConnect.Api.Domain;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace BloodConnect.Api.Features;

/// <summary>Clients only listen; the server pushes to users by their Identity user id.</summary>
[Authorize]
public sealed class NotificationHub : Hub;

public record BloodRequestCreated(int RequestId);

/// <summary>
/// Consumes BloodRequestCreated events: finds compatible, available, eligible donors within the radius,
/// records them as Notified, and pushes the request to them over SignalR.
/// </summary>
// shortcut: in-process Channel, so events live in memory. Unmatched open requests are re-queued on startup;
// move to Azure Storage Queues/Service Bus when running more than one instance.
public sealed class MatchingWorker(
    Channel<BloodRequestCreated> events,
    IServiceScopeFactory scopes,
    IHubContext<NotificationHub> hub,
    IOptions<DonationOptions> opts,
    ILogger<MatchingWorker> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken ct)
    {
        await RequeueUnmatched(ct);
        await foreach (var e in events.Reader.ReadAllAsync(ct))
        {
            try { await Match(e.RequestId, ct); }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                log.LogError(ex, "Matching failed for request {RequestId}", e.RequestId);
            }
        }
    }

    async Task RequeueUnmatched(CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTime.UtcNow;
        var ids = await db.Requests
            .Where(r => r.Status == RequestStatus.Open && r.ExpiresAt > now && !r.Responses.Any())
            .Select(r => r.Id).ToListAsync(ct);
        foreach (var id in ids) await events.Writer.WriteAsync(new(id), ct);
    }

    async Task Match(int requestId, CancellationToken ct)
    {
        await using var scope = scopes.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var now = DateTime.UtcNow;

        var request = await db.Requests.FirstOrDefaultAsync(r => r.Id == requestId, ct);
        if (request is null || request.Status != RequestStatus.Open || request.ExpiresAt <= now) return;

        var cutoff = Eligibility.Cutoff(Eligibility.Today, opts.Value.WaitingPeriodDays);
        var candidates = await db.Users
            .Compatible(BloodGroups.DonorsFor(request.BloodGroup))
            .CanDonate(cutoff)
            .Near(request.Latitude, request.Longitude, request.RadiusKm)
            .Where(u => u.Id != request.CoordinatorId && !db.Responses.Any(x => x.RequestId == requestId && x.DonorId == u.Id))
            .Select(u => new { u.Id, u.Latitude, u.Longitude })
            .ToListAsync(ct);

        var donorIds = candidates
            .Where(c => Geo.DistanceKm(request.Latitude, request.Longitude, c.Latitude!.Value, c.Longitude!.Value) <= request.RadiusKm)
            .Select(c => c.Id)
            .ToList();

        db.Responses.AddRange(donorIds.Select(id => new RequestResponse
        {
            RequestId = requestId, DonorId = id, Status = ResponseStatus.Notified, NotifiedAt = now,
        }));
        db.Audit("request.matched", actorId: null, subjectId: requestId.ToString(), new { donors = donorIds.Count });
        await db.SaveChangesAsync(ct);

        await hub.Clients.Users(donorIds).SendAsync("requestCreated",
            new { requestId, request.Hospital, request.BloodGroup, request.Urgency }, ct);
        await hub.Clients.User(request.CoordinatorId).SendAsync("responseUpdated", new { requestId }, ct);
        log.LogInformation("Request {RequestId} matched {Count} donors", requestId, donorIds.Count);
    }
}
