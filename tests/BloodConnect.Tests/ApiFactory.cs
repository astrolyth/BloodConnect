using System.Collections.Concurrent;
using BloodConnect.Api.Data;
using BloodConnect.Api.Features;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BloodConnect.Tests;

/// <summary>
/// Runs the real app against a real SQL Server, in a database created for this test run and dropped after it.
/// Server comes from BLOODCONNECT_TEST_SQL (defaults to the local docker container from the README).
/// </summary>
[TestClass]
public static class ApiFactory
{
    public const string AdminEmail = "admin@test.local";
    public const string AdminPassword = "admin-password-1";

    public static WebApplicationFactory<Program> App { get; private set; } = null!;

    /// <summary>Every email the app "sent" during the run.</summary>
    public static readonly ConcurrentQueue<(string To, string Subject, string Body)> Mail = new();

    sealed class CapturingMailer : IMailer
    {
        public Task SendAsync(string to, string subject, string body, CancellationToken ct = default)
        {
            Mail.Enqueue((to, subject, body));
            return Task.CompletedTask;
        }
    }

    [AssemblyInitialize]
    public static void Start(TestContext _)
    {
        var server = Environment.GetEnvironmentVariable("BLOODCONNECT_TEST_SQL")
            ?? "Server=localhost,1433;User Id=sa;Password=Local_dev_Pass1!;TrustServerCertificate=True";
        var connection = new SqlConnectionStringBuilder(server) { InitialCatalog = $"BloodConnect_Test_{Guid.NewGuid():N}" }.ConnectionString;

        App = new WebApplicationFactory<Program>().WithWebHostBuilder(b => b
            .UseEnvironment("Testing")
            .UseSetting("ConnectionStrings:Default", connection)
            .UseSetting("Admin:Email", AdminEmail)
            .UseSetting("Admin:Password", AdminPassword)
            .ConfigureTestServices(s => s.AddSingleton<IMailer, CapturingMailer>()));
        App.CreateClient().Dispose(); // boots the app: migrations + seed
    }

    [AssemblyCleanup]
    public static async Task Stop()
    {
        await using (var scope = App.Services.CreateAsyncScope())
            await scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.EnsureDeletedAsync();
        await App.DisposeAsync();
    }
}
