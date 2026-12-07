using System.Security.Claims;
using BloodConnect.Api.Data;
using Microsoft.EntityFrameworkCore;

namespace BloodConnect.Api.Features;

public record RequestRow(
    int Id, string Hospital, string BloodGroup, int Units, Urgency Urgency, RequestStatus Status,
    DateTime CreatedAt, DateTime ExpiresAt, int Notified, int Accepted, int Declined, int Donated);

public record Dashboard(int OpenRequests, double FillRate, double? AvgResponseMinutes, List<RequestRow> Requests);

public static class DashboardEndpoints
{
    public const int WindowDays = 30;

    public static void MapDashboard(this RouteGroupBuilder api) =>
        api.MapGet("/dashboard", Get).RequireAuthorization(Policies.Coordinator);

    /// <summary>Last 30 days. Coordinators see their own requests; admins see all.</summary>
    static async Task<Dashboard> Get(AppDbContext db, ClaimsPrincipal user)
    {
        var uid = user.UserId();
        var all = user.IsInRole(Roles.Admin);
        var now = DateTime.UtcNow;
        var since = now.AddDays(-WindowDays);

        var requests = db.Requests.AsNoTracking().Where(r => r.CreatedAt >= since && (all || r.CoordinatorId == uid));
        var rows = await requests
            .OrderByDescending(r => r.CreatedAt)
            .Select(r => new RequestRow(r.Id, r.Hospital, r.BloodGroup, r.Units, r.Urgency, r.Status, r.CreatedAt, r.ExpiresAt,
                r.Responses.Count(),
                r.Responses.Count(x => x.Status == ResponseStatus.Accepted || x.Status == ResponseStatus.Donated), // donated donors had accepted
                r.Responses.Count(x => x.Status == ResponseStatus.Declined),
                r.Responses.Count(x => x.Status == ResponseStatus.Donated)))
            .ToListAsync();

        var responseTimes = await requests.SelectMany(r => r.Responses)
            .Where(x => x.RespondedAt != null)
            .Select(x => new { x.NotifiedAt, RespondedAt = x.RespondedAt!.Value })
            .ToListAsync();

        return new Dashboard(
            OpenRequests: rows.Count(r => r.Status == RequestStatus.Open && r.ExpiresAt > now),
            FillRate: FillRate(rows),
            AvgResponseMinutes: responseTimes.Count == 0 ? null : Math.Round(responseTimes.Average(t => (t.RespondedAt - t.NotifiedAt).TotalMinutes), 1),
            Requests: rows);
    }

    /// <summary>Share of requests where accepted donors covered the units asked for.</summary>
    public static double FillRate(IReadOnlyCollection<RequestRow> rows) =>
        rows.Count == 0 ? 0 : Math.Round((double)rows.Count(r => r.Accepted >= r.Units) / rows.Count, 3);
}
