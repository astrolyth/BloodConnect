using System.Text.Json;
using Microsoft.AspNetCore.Identity.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace BloodConnect.Api.Data;

public class AppDbContext(DbContextOptions<AppDbContext> options) : IdentityDbContext<AppUser>(options)
{
    public DbSet<BloodRequest> Requests => Set<BloodRequest>();
    public DbSet<RequestResponse> Responses => Set<RequestResponse>();
    public DbSet<AuditEvent> AuditEvents => Set<AuditEvent>();
    public DbSet<PushSubscription> PushSubscriptions => Set<PushSubscription>();
    public DbSet<AppSetting> Settings => Set<AppSetting>();

    /// <summary>Queues an audit row; it is written by the caller's next SaveChanges.</summary>
    public void Audit(string action, string? actorId, string? subjectId = null, object? details = null) =>
        AuditEvents.Add(new AuditEvent
        {
            At = DateTime.UtcNow,
            Action = action,
            ActorId = actorId,
            SubjectId = subjectId,
            Details = details is null ? null : JsonSerializer.Serialize(details, JsonSerializerOptions.Web),
        });

    protected override void ConfigureConventions(ModelConfigurationBuilder builder)
    {
        builder.Properties<Enum>().HaveConversion<string>().HaveMaxLength(16);
        // SQL Server drops DateTimeKind; mark values read back as UTC so JSON carries the "Z".
        builder.Properties<DateTime>().HaveConversion<UtcConverter>();
    }

    sealed class UtcConverter() : ValueConverter<DateTime, DateTime>(v => v, v => DateTime.SpecifyKind(v, DateTimeKind.Utc));

    protected override void OnModelCreating(ModelBuilder b)
    {
        base.OnModelCreating(b);

        b.Entity<AppUser>(u =>
        {
            u.Property(x => x.Name).HasMaxLength(100);
            u.Property(x => x.BloodGroup).HasMaxLength(3);
            u.Property(x => x.Address).HasMaxLength(300);
            u.HasIndex(x => new { x.BloodGroup, x.Latitude, x.Longitude });
        });

        b.Entity<BloodRequest>(r =>
        {
            r.Property(x => x.Hospital).HasMaxLength(200);
            r.Property(x => x.BloodGroup).HasMaxLength(3);
            r.Property(x => x.Notes).HasMaxLength(1000);
            r.HasIndex(x => new { x.Status, x.ExpiresAt });
            // Restrict: SQL Server rejects two cascade paths from AspNetUsers to Responses.
            r.HasOne(x => x.Coordinator).WithMany().HasForeignKey(x => x.CoordinatorId).OnDelete(DeleteBehavior.Restrict);
        });

        b.Entity<RequestResponse>(r =>
        {
            r.HasIndex(x => new { x.RequestId, x.DonorId }).IsUnique();
            r.HasOne(x => x.Donor).WithMany().HasForeignKey(x => x.DonorId).OnDelete(DeleteBehavior.Restrict);
        });

        b.Entity<PushSubscription>(p =>
        {
            p.Property(x => x.Endpoint).HasMaxLength(800); // 1600 bytes: under SQL Server's 1700-byte index key limit
            p.HasIndex(x => x.Endpoint).IsUnique();
            p.HasIndex(x => x.UserId);
            p.HasOne<AppUser>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });

        b.Entity<AppSetting>(s =>
        {
            s.HasKey(x => x.Key);
            s.Property(x => x.Key).HasMaxLength(64);
        });

        b.Entity<AuditEvent>(a =>
        {
            a.Property(x => x.Action).HasMaxLength(64);
            a.HasIndex(x => x.At);
        });
    }
}
