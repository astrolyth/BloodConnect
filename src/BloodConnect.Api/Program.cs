using System.Text.Json.Serialization;
using System.Threading.Channels;
using System.Threading.RateLimiting;
using BloodConnect.Api.Data;
using BloodConnect.Api.Domain;
using BloodConnect.Api.Features;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddDbContext<AppDbContext>(o => o.UseSqlServer(
    builder.Configuration.GetConnectionString("Default"),
    // Azure SQL's free tier auto-pauses; the first queries after a pause fail transiently.
    sql => sql.EnableRetryOnFailure()));

builder.Services.AddIdentity<AppUser, IdentityRole>(o =>
    {
        o.Password.RequiredLength = 8;
        o.Password.RequireNonAlphanumeric = false;
        o.Password.RequireUppercase = false;
        o.User.RequireUniqueEmail = true;
        // With email confirmation on, sign-in waits for it, so register can answer the same for new and taken addresses.
        o.SignIn.RequireConfirmedEmail = builder.Configuration.GetValue("Email:RequireConfirmed", true);
    })
    .AddEntityFrameworkStores<AppDbContext>()
    .AddDefaultTokenProviders(); // email confirmation and password reset tokens

builder.Services.ConfigureApplicationCookie(o =>
{
    o.Cookie.Name = "bc_auth";
    // The SPA and API share one origin, so Strict costs nothing and blocks cross-site requests (CSRF).
    o.Cookie.SameSite = SameSiteMode.Strict;
    o.Events.OnRedirectToLogin = c => { c.Response.StatusCode = StatusCodes.Status401Unauthorized; return Task.CompletedTask; };
    o.Events.OnRedirectToAccessDenied = c => { c.Response.StatusCode = StatusCodes.Status403Forbidden; return Task.CompletedTask; };
});
// Role changes and other security-stamp updates reach live sessions within a minute.
builder.Services.Configure<SecurityStampValidatorOptions>(o => o.ValidationInterval = TimeSpan.FromMinutes(1));

builder.Services.AddAuthorizationBuilder()
    .AddPolicy(Policies.Coordinator, p => p.RequireRole(Roles.Coordinator, Roles.Admin))
    .AddPolicy(Policies.Admin, p => p.RequireRole(Roles.Admin));

builder.Services.AddValidation();
builder.Services.AddProblemDetails();
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.AddSignalR().AddJsonProtocol(o => o.PayloadSerializerOptions.Converters.Add(new JsonStringEnumConverter()));
builder.Services.Configure<DonationOptions>(builder.Configuration.GetSection("Donation"));
builder.Services.Configure<EmailOptions>(builder.Configuration.GetSection("Email"));
builder.Services.Configure<EscalationOptions>(builder.Configuration.GetSection("Escalation"));
if (string.IsNullOrWhiteSpace(builder.Configuration["Email:Smtp:Host"])) builder.Services.AddSingleton<IMailer, LogMailer>();
else builder.Services.AddSingleton<IMailer, SmtpMailer>();

builder.Services.AddHttpClient(nameof(WebPush), c => c.Timeout = TimeSpan.FromSeconds(10));
builder.Services.AddSingleton<WebPush>();
builder.Services.AddSingleton(Channel.CreateUnbounded<BloodRequestCreated>());
builder.Services.AddHostedService<MatchingWorker>();
builder.Services.AddSingleton<EscalationWorker>();
builder.Services.AddHostedService(sp => sp.GetRequiredService<EscalationWorker>());

// App Service terminates TLS in front of the app: take the client IP (for rate limits) and https (for Secure cookies)
// from the one hop it adds. ForwardLimit = 1 ignores anything the client wrote into those headers itself.
// This must be the only forwarded-headers pass: never also set ASPNETCORE_FORWARDEDHEADERS_ENABLED, or a second pass
// would take the client's own X-Forwarded-For entry as its IP.
builder.Services.Configure<ForwardedHeadersOptions>(o =>
{
    o.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    o.ForwardLimit = 1;
    o.KnownIPNetworks.Clear();
    o.KnownProxies.Clear();
});
builder.Services.AddRateLimiter(o =>
{
    o.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    o.AddPolicy(RateLimits.Email, ctx => PerClient(ctx, 5, TimeSpan.FromMinutes(15)));
    // Looser than Email: a blood drive can sign up many donors from one shared (carrier NAT) address.
    o.AddPolicy(RateLimits.SignUp, ctx => PerClient(ctx, 20, TimeSpan.FromHours(1)));
    o.AddPolicy(RateLimits.Search, ctx => PerClient(ctx, 60, TimeSpan.FromMinutes(1)));
    o.AddPolicy(RateLimits.Login, ctx => PerClient(ctx, 10, TimeSpan.FromMinutes(1)));

    // Per signed-in user, else per IP. No IP only happens in-process (integration tests); App Service always sets one.
    static RateLimitPartition<string> PerClient(HttpContext ctx, int permits, TimeSpan window) =>
        (ctx.User.Identity?.IsAuthenticated == true ? ctx.User.UserId() : ctx.Connection.RemoteIpAddress?.ToString()) is { } key
            ? RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions { PermitLimit = permits, Window = window })
            : RateLimitPartition.GetNoLimiter("in-process");
});

var app = builder.Build();

await using (var scope = app.Services.CreateAsyncScope())
{
    await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync();
    await Seed.RunAsync(scope.ServiceProvider, app.Configuration);
}

app.UseForwardedHeaders();
app.UseExceptionHandler();
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();

var api = app.MapGroup("/api");
api.MapAuth();
api.MapDonors();
api.MapRequests();
api.MapDashboard();
api.MapAdmin();
api.MapPush();
app.MapHub<NotificationHub>("/hubs/notifications");

app.MapFallback("/api/{**rest}", () => Results.NotFound());
app.MapFallbackToFile("index.html"); // client-side routes of the React app

app.Run();

public partial class Program;
