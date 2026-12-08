using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using System.Text;
using BloodConnect.Api.Data;
using BloodConnect.Api.Domain;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.EntityFrameworkCore;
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

public record LoginRequest([Required, EmailAddress] string Email, [Required, StringLength(128)] string Password);

public record AvailabilityRequest(bool IsAvailable);

public record ProfileRequest(
    [Required, StringLength(100)] string Name,
    [Required, EmailAddress, StringLength(256)] string Email,
    [Required, Phone, StringLength(30)] string Phone,
    [Required, StringLength(300)] string Address,
    [Range(-90, 90)] double? Latitude,
    [Range(-180, 180)] double? Longitude,
    DateOnly? LastDonationDate);

public record ConfirmEmailRequest([Required] string UserId, [Required] string Token);
public record ForgotPasswordRequest([Required, EmailAddress] string Email);
public record ResetPasswordRequest([Required, EmailAddress] string Email, [Required] string Token, [Required, StringLength(128, MinimumLength = 8)] string Password);

public record MeResponse(
    string Id, string Name, string Email, string? Phone, string BloodGroup, string Address,
    double? Latitude, double? Longitude, bool IsAvailable, DateOnly? LastDonationDate,
    DateOnly? EligibleFrom, IList<string> Roles, bool EmailConfirmed);

public record DonationRow(string Hospital, string BloodGroup, DateTime DonatedAt);

public static class AuthEndpoints
{
    public static void MapAuth(this RouteGroupBuilder api)
    {
        var auth = api.MapGroup("/auth");
        auth.MapPost("/register", Register).RequireRateLimiting(RateLimits.SignUp);
        auth.MapPost("/login", Login).RequireRateLimiting(RateLimits.Login);
        auth.MapPost("/logout", async (SignInManager<AppUser> signIn) =>
        {
            await signIn.SignOutAsync();
            return Results.NoContent();
        });
        auth.MapPost("/confirm", ConfirmEmail).RequireRateLimiting(RateLimits.Login);
        auth.MapPost("/forgot", ForgotPassword).RequireRateLimiting(RateLimits.Email);
        auth.MapPost("/reset", ResetPassword).RequireRateLimiting(RateLimits.Login);

        var me = auth.MapGroup("").RequireAuthorization();
        me.MapGet("/me", GetMe);
        me.MapPut("/availability", SetAvailability);
        me.MapPut("/profile", UpdateProfile).RequireRateLimiting(RateLimits.Email); // an email change sends mail
        me.MapPost("/confirm/resend", ResendConfirmation).RequireRateLimiting(RateLimits.Email);
        me.MapGet("/donations", Donations);
    }

    static string Encode(string token) => WebEncoders.Base64UrlEncode(Encoding.UTF8.GetBytes(token));
    static string? Decode(string token)
    {
        try { return Encoding.UTF8.GetString(WebEncoders.Base64UrlDecode(token)); }
        catch (FormatException) { return null; }
    }

    /// <summary>Best effort: a mail outage must not fail the sign-up or profile save that triggered it.</summary>
    static async Task SendConfirmation(AppUser user, UserManager<AppUser> users, IMailer mailer, HttpContext ctx)
    {
        try
        {
            var token = Encode(await users.GenerateEmailConfirmationTokenAsync(user));
            var link = $"{Links.Base(ctx)}/confirm?userId={Uri.EscapeDataString(user.Id)}&token={token}";
            await mailer.SendAsync(user.Email!, "Confirm your BloodConnect email",
                $"Hello,\n\nConfirm your email so hospitals near you can alert you when they need your blood type:\n\n{link}\n\n" +
                "If you didn't create a BloodConnect account, ignore this email.\n", ctx.RequestAborted);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            ctx.RequestServices.GetRequiredService<ILogger<AppUser>>().LogError(ex, "Confirmation email to user {UserId} failed", user.Id);
        }
    }

    static async Task<IResult> ConfirmEmail(ConfirmEmailRequest r, UserManager<AppUser> users)
    {
        var user = await users.FindByIdAsync(r.UserId);
        var token = Decode(r.Token);
        if (user is null || token is null) return Results.Problem("This confirmation link is invalid or has expired.", statusCode: 400);
        var result = await users.ConfirmEmailAsync(user, token);
        return result.Succeeded ? Results.NoContent() : Results.Problem("This confirmation link is invalid or has expired.", statusCode: 400);
    }

    static async Task<IResult> ResendConfirmation(ClaimsPrincipal principal, UserManager<AppUser> users, IMailer mailer, HttpContext ctx)
    {
        if (await users.GetUserAsync(principal) is not { } user) return Results.Unauthorized();
        if (user.EmailConfirmed) return Results.NoContent();
        await SendConfirmation(user, users, mailer, ctx);
        return Results.NoContent();
    }

    /// <summary>Always 204, so the response never reveals whether an email is registered.</summary>
    static async Task<IResult> ForgotPassword(ForgotPasswordRequest r, UserManager<AppUser> users, IMailer mailer, HttpContext ctx)
    {
        if (await users.FindByEmailAsync(r.Email) is not { } user) return Results.NoContent();
        try
        {
            var token = Encode(await users.GeneratePasswordResetTokenAsync(user));
            var link = $"{Links.Base(ctx)}/reset?email={Uri.EscapeDataString(user.Email!)}&token={token}";
            await mailer.SendAsync(user.Email!, "Reset your BloodConnect password",
                $"Hello,\n\nChoose a new password here (the link works for 24 hours):\n\n{link}\n\n" +
                "If you didn't ask for this, ignore this email. Your password stays the same.\n", ctx.RequestAborted);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            ctx.RequestServices.GetRequiredService<ILogger<AppUser>>().LogError(ex, "Password reset email to user {UserId} failed", user.Id);
        }
        return Results.NoContent();
    }

    static async Task<IResult> ResetPassword(ResetPasswordRequest r, UserManager<AppUser> users)
    {
        var user = await users.FindByEmailAsync(r.Email);
        var token = Decode(r.Token);
        if (user is null || token is null) return Results.Problem("This reset link is invalid or has expired.", statusCode: 400);
        var result = await users.ResetPasswordAsync(user, token, r.Password);
        if (!result.Succeeded)
            return result.Errors.Any(e => e.Code == "InvalidToken")
                ? Results.Problem("This reset link is invalid or has expired.", statusCode: 400)
                : result.ToProblem();
        // The link proved they own the inbox: confirm it, and lift any lockout from earlier failed logins.
        if (!user.EmailConfirmed) { user.EmailConfirmed = true; await users.UpdateAsync(user); }
        await users.SetLockoutEndDateAsync(user, null);
        return Results.NoContent();
    }

    static async Task<List<DonationRow>> Donations(ClaimsPrincipal principal, AppDbContext db)
    {
        var uid = principal.UserId();
        return await db.Responses.AsNoTracking()
            .Where(x => x.DonorId == uid && x.Status == ResponseStatus.Donated)
            .OrderByDescending(x => x.DonatedAt)
            .Select(x => new DonationRow(x.Request!.Hospital, x.Request.BloodGroup, x.DonatedAt!.Value))
            .ToListAsync();
    }

    /// <summary>
    /// With email confirmation on (production), always 202 "check your inbox", whether the address is new or taken,
    /// so sign-up can't be used to find out who is registered. Without it (no SMTP), signs the new donor in straight away.
    /// </summary>
    static async Task<IResult> Register(RegisterRequest r, UserManager<AppUser> users, SignInManager<AppUser> signIn, IOptions<DonationOptions> opts, IOptions<EmailOptions> email, IMailer mailer, HttpContext ctx)
    {
        if ((r.Latitude is null) != (r.Longitude is null))
            return Common.Invalid("location", "Latitude and longitude must be given together.");

        var user = new AppUser
        {
            UserName = r.Email, Email = r.Email, PhoneNumber = r.Phone.Trim(),
            Name = r.Name.Trim(), BloodGroup = r.BloodGroup, Address = r.Address.Trim(),
            Latitude = r.Latitude, Longitude = r.Longitude,
        };
        var confirmFirst = email.Value.RequireConfirmed;
        var created = await users.CreateAsync(user, r.Password);
        if (!created.Succeeded)
        {
            if (confirmFirst && created.Errors.All(e => e.Code is nameof(IdentityErrorDescriber.DuplicateEmail) or nameof(IdentityErrorDescriber.DuplicateUserName)))
            {
                await SendAlreadyRegistered(r.Email, mailer, ctx);
                return Results.Accepted();
            }
            return created.ToProblem();
        }

        await users.AddToRoleAsync(user, Roles.Donor);
        await SendConfirmation(user, users, mailer, ctx);
        if (confirmFirst) return Results.Accepted(); // they log in after following the link
        await signIn.SignInAsync(user, isPersistent: true);
        return Results.Ok(await ToMe(user, users, opts.Value));
    }

    /// <summary>The owner of a taken address hears about the attempt; the caller sees the same 202 as a new sign-up.</summary>
    static async Task SendAlreadyRegistered(string to, IMailer mailer, HttpContext ctx)
    {
        try
        {
            var site = Links.Base(ctx);
            await mailer.SendAsync(to, "You already have a BloodConnect account",
                "Someone, probably you, tried to sign up to BloodConnect with this email, but it already has an account.\n\n" +
                $"Log in at {site}/login, or choose a new password here:\n\n{site}/forgot?email={Uri.EscapeDataString(to)}\n\n" +
                "If this wasn't you, ignore this email.\n", ctx.RequestAborted);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            ctx.RequestServices.GetRequiredService<ILogger<AppUser>>().LogError(ex, "Already-registered notice failed");
        }
    }

    static string? dummyHash;

    /// <summary>
    /// One answer for every failure (unknown email, wrong password, locked out, unconfirmed), each after one password
    /// hash, so neither the response nor its timing tells a stranger whether an account exists.
    /// </summary>
    static async Task<IResult> Login(LoginRequest r, UserManager<AppUser> users, SignInManager<AppUser> signIn, IOptions<DonationOptions> opts)
    {
        var failed = Results.Problem("Invalid email or password.", statusCode: 401);
        dummyHash ??= users.PasswordHasher.HashPassword(new AppUser(), Guid.NewGuid().ToString());

        var user = await users.FindByEmailAsync(r.Email);
        if (user is null)
        {
            users.PasswordHasher.VerifyHashedPassword(new AppUser(), dummyHash, r.Password);
            return failed;
        }

        var result = await signIn.PasswordSignInAsync(user, r.Password, isPersistent: true, lockoutOnFailure: true);
        // Lockout and unconfirmed checks run before the password check, so spend that hash here instead.
        if (result.IsLockedOut || result.IsNotAllowed) users.PasswordHasher.VerifyHashedPassword(user, dummyHash, r.Password);
        if (!result.Succeeded) return failed;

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

    static async Task<IResult> UpdateProfile(ProfileRequest r, ClaimsPrincipal principal, UserManager<AppUser> users, SignInManager<AppUser> signIn, AppDbContext db, IOptions<DonationOptions> opts, IMailer mailer, HttpContext ctx)
    {
        if ((r.Latitude is null) != (r.Longitude is null))
            return Common.Invalid("location", "Latitude and longitude must be given together.");
        if (r.LastDonationDate > Eligibility.Today)
            return Common.Invalid("lastDonationDate", "Last donation date cannot be in the future.");
        if (await users.GetUserAsync(principal) is not { } user) return Results.Unauthorized();

        var emailChanged = !string.Equals(user.Email, r.Email, StringComparison.OrdinalIgnoreCase);
        user.Name = r.Name.Trim();
        user.Email = user.UserName = r.Email;
        if (emailChanged) user.EmailConfirmed = false;
        user.PhoneNumber = r.Phone.Trim();
        user.Address = r.Address.Trim();
        user.Latitude = r.Latitude;
        user.Longitude = r.Longitude;
        // A donation a hospital recorded can't be cleared or moved earlier here, so a donor (or a stale form) can't
        // end their own waiting period early.
        var recorded = await db.Responses.Where(x => x.DonorId == user.Id && x.Status == ResponseStatus.Donated).MaxAsync(x => x.DonatedAt);
        var floor = recorded is { } at ? Eligibility.DateOf(at) : (DateOnly?)null;
        user.LastDonationDate = r.LastDonationDate is { } d && (floor is null || d >= floor) ? d : floor;

        // UpdateAsync re-normalises email/user name and enforces their uniqueness.
        var updated = await users.UpdateAsync(user);
        if (!updated.Succeeded) return updated.ToProblem();
        if (emailChanged)
        {
            // New stamp: confirmation and reset links sent to the old address stop working. Then re-issue this session's cookie.
            await users.UpdateSecurityStampAsync(user);
            await signIn.RefreshSignInAsync(user);
            await SendConfirmation(user, users, mailer, ctx);
        }
        return Results.Ok(await ToMe(user, users, opts.Value));
    }

    static async Task<MeResponse> ToMe(AppUser u, UserManager<AppUser> users, DonationOptions o) => new(
        u.Id, u.Name, u.Email!, u.PhoneNumber, u.BloodGroup, u.Address, u.Latitude, u.Longitude,
        u.IsAvailable, u.LastDonationDate, Eligibility.EligibleFrom(u.LastDonationDate, o.WaitingPeriodDays),
        await users.GetRolesAsync(u), u.EmailConfirmed);
}
