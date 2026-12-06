using System.Text.Json.Serialization;
using System.Threading.Channels;
using BloodConnect.Api.Data;
using BloodConnect.Api.Domain;
using BloodConnect.Api.Features;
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
    })
    .AddEntityFrameworkStores<AppDbContext>();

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
builder.Services.AddSingleton(Channel.CreateUnbounded<BloodRequestCreated>());
builder.Services.AddHostedService<MatchingWorker>();

var app = builder.Build();

await using (var scope = app.Services.CreateAsyncScope())
{
    await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.MigrateAsync();
    await Seed.RunAsync(scope.ServiceProvider, app.Configuration);
}

app.UseExceptionHandler();
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseAuthentication();
app.UseAuthorization();

var api = app.MapGroup("/api");
api.MapAuth();
api.MapDonors();
api.MapRequests();
api.MapDashboard();
api.MapAdmin();
app.MapHub<NotificationHub>("/hubs/notifications");

app.MapFallback("/api/{**rest}", () => Results.NotFound());
app.MapFallbackToFile("index.html"); // client-side routes of the React app

app.Run();

public partial class Program;
