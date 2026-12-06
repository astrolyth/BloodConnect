using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using BloodConnect.Api.Data;
using BloodConnect.Api.Domain;
using Microsoft.AspNetCore.Identity;
using Microsoft.Extensions.Options;

namespace BloodConnect.Api.Features;

public record RegisterRequest(
    [Required, StringLength(100)] string Name,
    [Required, EmailAddress, StringLength(256)] string Email,
    [Required, Phone, StringLength(30)] string Phone,
    [Required, StringLength(128, MinimumLength = 8)] string Password,
    [Required, AllowedValues("O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+")] string BloodGroup,
    [Required, StringLength(300)] string Address,
    [Range(-90, 90)] double? Latitude,
    [Range(-180, 180)] double? Longitude);

public record LoginRequest([Required, EmailAddress] string Email, [Required] string Password);

public record AvailabilityRequest(bool IsAvailable);

public record ProfileRequest(
    [Required, StringLength(100)] string Name,
    [Required, EmailAddress, StringLength(256)] string Email,
    [Required, Phone, StringLength(30)] string Phone,
    [Required, StringLength(300)] string Address,
    [Range(-90, 90)] double? Latitude,
    [Range(-180, 180)] double? Longitude,
    DateOnly? LastDonationDate);

public record MeResponse(
    string Id, string Name, string Email, string? Phone, string BloodGroup, string Address,
    double? Latitude, double? Longitude, bool IsAvailable, DateOnly? LastDonationDate,
    DateOnly? EligibleFrom, IList<string> Roles);

public static class AuthEndpoints
{
    public static void MapAuth(this RouteGroupBuilder api)
    {
        var auth = api.MapGroup("/auth");
        auth.MapPost("/register", Register);
        auth.MapPost("/login", Login);
        auth.MapPost("/logout", async (SignInManager<AppUser> signIn) =>
        {
            await signIn.SignOutAsync();
            return Results.NoContent();
        });

        var me = auth.MapGroup("").RequireAuthorization();
        me.MapGet("/me", GetMe);
        me.MapPut("/availability", SetAvailability);
        me.MapPut("/profile", UpdateProfile);
    }

    static async Task<IResult> Register(RegisterRequest r, UserManager<AppUser> users, SignInManager<AppUser> signIn, IOptions<DonationOptions> opts)
    {
        if ((r.Latitude is null) != (r.Longitude is null))
            return Common.Invalid("location", "Latitude and longitude must be given together.");

        var user = new AppUser
        {
            UserName = r.Email, Email = r.Email, PhoneNumber = r.Phone.Trim(),
            Name = r.Name.Trim(), BloodGroup = r.BloodGroup, Address = r.Address.Trim(),
            Latitude = r.Latitude, Longitude = r.Longitude,
        };
        var created = await users.CreateAsync(user, r.Password);
        if (!created.Succeeded) return created.ToProblem();

        await users.AddToRoleAsync(user, Roles.Donor);
        await signIn.SignInAsync(user, isPersistent: true);
        return Results.Ok(await ToMe(user, users, opts.Value));
    }

    static async Task<IResult> Login(LoginRequest r, UserManager<AppUser> users, SignInManager<AppUser> signIn, IOptions<DonationOptions> opts)
    {
        var user = await users.FindByEmailAsync(r.Email);
        if (user is null) return Results.Problem("Invalid email or password.", statusCode: 401);

        var result = await signIn.PasswordSignInAsync(user, r.Password, isPersistent: true, lockoutOnFailure: true);
        if (result.IsLockedOut) return Results.Problem("Too many failed attempts. Try again in a few minutes.", statusCode: 429);
        if (!result.Succeeded) return Results.Problem("Invalid email or password.", statusCode: 401);

        return Results.Ok(await ToMe(user, users, opts.Value));
    }

    static async Task<IResult> GetMe(ClaimsPrincipal principal, UserManager<AppUser> users, IOptions<DonationOptions> opts) =>
        await users.GetUserAsync(principal) is { } user ? Results.Ok(await ToMe(user, users, opts.Value)) : Results.Unauthorized();

    static async Task<IResult> SetAvailability(AvailabilityRequest r, ClaimsPrincipal principal, UserManager<AppUser> users, IOptions<DonationOptions> opts)
    {
        if (await users.GetUserAsync(principal) is not { } user) return Results.Unauthorized();
        user.IsAvailable = r.IsAvailable;
        var updated = await users.UpdateAsync(user);
        return updated.Succeeded ? Results.Ok(await ToMe(user, users, opts.Value)) : updated.ToProblem();
    }

    static async Task<IResult> UpdateProfile(ProfileRequest r, ClaimsPrincipal principal, UserManager<AppUser> users, IOptions<DonationOptions> opts)
    {
        if ((r.Latitude is null) != (r.Longitude is null))
            return Common.Invalid("location", "Latitude and longitude must be given together.");
        if (r.LastDonationDate > Eligibility.Today)
            return Common.Invalid("lastDonationDate", "Last donation date cannot be in the future.");
        if (await users.GetUserAsync(principal) is not { } user) return Results.Unauthorized();

        user.Name = r.Name.Trim();
        user.Email = user.UserName = r.Email;
        user.PhoneNumber = r.Phone.Trim();
        user.Address = r.Address.Trim();
        user.Latitude = r.Latitude;
        user.Longitude = r.Longitude;
        user.LastDonationDate = r.LastDonationDate;

        // UpdateAsync re-normalises email/user name and enforces their uniqueness.
        var updated = await users.UpdateAsync(user);
        return updated.Succeeded ? Results.Ok(await ToMe(user, users, opts.Value)) : updated.ToProblem();
    }

    static async Task<MeResponse> ToMe(AppUser u, UserManager<AppUser> users, DonationOptions o) => new(
        u.Id, u.Name, u.Email!, u.PhoneNumber, u.BloodGroup, u.Address, u.Latitude, u.Longitude,
        u.IsAvailable, u.LastDonationDate, Eligibility.EligibleFrom(u.LastDonationDate, o.WaitingPeriodDays),
        await users.GetRolesAsync(u));
}
