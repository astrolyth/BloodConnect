using System.Security.Claims;
using BloodConnect.Api.Data;
using BloodConnect.Api.Domain;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Options;

namespace BloodConnect.Api.Features;

/// <summary>Public search result: no contact details, no exact location.</summary>
public record DonorResult(string DisplayName, string BloodGroup, double? ApproxLatitude, double? ApproxLongitude, double? DistanceKm, bool Available);

public record PublicStats(int RegisteredDonors, int AvailableNow, int RequestsFulfilled);

public static class DonorEndpoints
{
    public static void MapDonors(this RouteGroupBuilder api)
    {
        api.MapGet("/donors", Search).RequireRateLimiting(RateLimits.Search);
        api.MapGet("/stats", async (AppDbContext db, IOptions<DonationOptions> opts, IOptions<EmailOptions> email) => new PublicStats(
            await db.Users.Confirmed(email.Value).CountAsync(u => u.BloodGroup != ""),
            await db.Users.Confirmed(email.Value).Where(u => u.BloodGroup != "").CanDonate(Eligibility.Cutoff(Eligibility.Today, opts.Value.WaitingPeriodDays)).CountAsync(),
            await db.Requests.CountAsync(r => r.Status == RequestStatus.Fulfilled))).RequireRateLimiting(RateLimits.Search);
    }

    /// <summary>Donors who can give to <paramref name="bloodGroup"/> (by compatibility, not exact match), nearest first.</summary>
    static async Task<IResult> Search(
        string? bloodGroup, double? lat, double? lng, double? radiusKm, string? availability,
        AppDbContext db, ClaimsPrincipal user, IOptions<DonationOptions> opts, IOptions<EmailOptions> email)
    {
        if (bloodGroup is { Length: > 0 } && !BloodGroups.IsValid(bloodGroup)) return Common.Invalid("bloodGroup", "Unknown blood group.");
        if ((lat is null) != (lng is null)) return Common.Invalid("location", "lat and lng must be given together.");
        if (lat is < -90 or > 90 || lng is < -180 or > 180) return Common.Invalid("location", "Coordinates are out of range.");

        var radius = Math.Clamp(radiusKm ?? 50, 1, 200);
        var cutoff = Eligibility.Cutoff(Eligibility.Today, opts.Value.WaitingPeriodDays);

        var query = db.Users.AsNoTracking().Confirmed(email.Value).Compatible(bloodGroup is { Length: > 0 } ? BloodGroups.DonorsFor(bloodGroup) : BloodGroups.All);
        if (lat is not null) query = query.Near(lat.Value, lng!.Value, radius + 1.5); // + the ~1.1 km a rounded pin can move

        // Same rule as Common.CanDonate, projected once so the filter and the flag can't disagree.
        var projected = query.Select(u => new { u.Name, u.BloodGroup, u.Latitude, u.Longitude, Available = u.IsAvailable && (u.LastDonationDate == null || u.LastDonationDate <= cutoff) });
        projected = availability switch
        {
            "available" => projected.Where(u => u.Available),
            "unavailable" => projected.Where(u => !u.Available),
            _ => projected,
        };

        // shortcut: caps the bounding-box candidates at 500 before sorting by distance in memory; move to the SQL geography type if one area outgrows that.
        var rows = await projected
            .Take(500)
            .ToListAsync();

        // Measured to the rounded (~1 km) pin, never the stored point: with the exact point, whether a donor is in or out
        // of a finely varied radius would pin down their home however much the shown distance is rounded.
        var results = rows
            .Select(u => (u, km: lat is null || u.Latitude is null ? (double?)null : Geo.DistanceKm(lat.Value, lng!.Value, Privacy.Approx(u.Latitude)!.Value, Privacy.Approx(u.Longitude)!.Value)))
            .Where(x => lat is null || x.km <= radius)
            .OrderBy(x => x.km ?? double.MaxValue)
            .Take(100)
            .Select(x => new DonorResult(
                Privacy.DisplayName(x.u.Name), x.u.BloodGroup,
                Privacy.Approx(x.u.Latitude), Privacy.Approx(x.u.Longitude),
                x.km is null ? null : Privacy.ApproxKm(x.km.Value), x.u.Available))
            .ToList();

        db.Audit("donor.search", user.UserIdOrNull(), details: new { bloodGroup, radius, hasLocation = lat is not null, availability, results = results.Count });
        await db.SaveChangesAsync();
        return Results.Ok(results);
    }
}
