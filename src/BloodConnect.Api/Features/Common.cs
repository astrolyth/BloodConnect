using System.Security.Claims;
using BloodConnect.Api.Data;
using BloodConnect.Api.Domain;
using Microsoft.AspNetCore.Identity;

namespace BloodConnect.Api.Features;

public static class Policies
{
    public const string Coordinator = nameof(Coordinator);
    public const string Admin = nameof(Admin);
}

public static class RateLimits
{
    /// <summary>Endpoints that send email: capped per client so nobody can flood an inbox through us.</summary>
    public const string Email = nameof(Email);
    /// <summary>Sign-up: sends a confirmation email, so it is capped too.</summary>
    public const string SignUp = nameof(SignUp);
    /// <summary>Anonymous donor search and stats: stops scraping and runaway use of the free database allowance.</summary>
    public const string Search = nameof(Search);
    /// <summary>Login, confirm and reset: every password check is a deliberately slow hash.</summary>
    public const string Login = nameof(Login);
}

public static class Common
{
    public static string UserId(this ClaimsPrincipal user) => user.FindFirstValue(ClaimTypes.NameIdentifier)!;
    public static string? UserIdOrNull(this ClaimsPrincipal user) => user.FindFirstValue(ClaimTypes.NameIdentifier);

    public static IResult ToProblem(this IdentityResult result) => Results.ValidationProblem(
        result.Errors.GroupBy(e => e.Code).ToDictionary(g => g.Key, g => g.Select(e => e.Description).ToArray()));

    public static IResult Invalid(string field, string message) =>
        Results.ValidationProblem(new Dictionary<string, string[]> { [field] = [message] });

    public static IQueryable<AppUser> Compatible(this IQueryable<AppUser> users, string[] groups) =>
        users.Where(u => groups.Contains(u.BloodGroup));

    public static IQueryable<AppUser> Near(this IQueryable<AppUser> users, double lat, double lng, double radiusKm)
    {
        var box = Geo.Box(lat, lng, radiusKm);
        return users.Where(u => u.Latitude >= box.MinLat && u.Latitude <= box.MaxLat
                             && u.Longitude >= box.MinLng && u.Longitude <= box.MaxLng);
    }

    /// <summary>Unconfirmed accounts are hidden from search and matching while Email:RequireConfirmed is on.</summary>
    public static IQueryable<AppUser> Confirmed(this IQueryable<AppUser> users, EmailOptions email) =>
        email.RequireConfirmed ? users.Where(u => u.EmailConfirmed) : users;

    /// <summary>The one "can give blood now" rule, written so EF can translate it to SQL.</summary>
    public static IQueryable<AppUser> CanDonate(this IQueryable<AppUser> users, DateOnly cutoff) =>
        users.Where(u => u.IsAvailable && (u.LastDonationDate == null || u.LastDonationDate <= cutoff));
}
