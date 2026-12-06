using Microsoft.AspNetCore.Identity;

namespace BloodConnect.Api.Data;

public static class Roles
{
    public const string Donor = "Donor";
    public const string Coordinator = "Coordinator";
    public const string Admin = "Admin";
    public static readonly string[] All = [Donor, Coordinator, Admin];
}

/// <summary>Email, phone and password hash live on <see cref="IdentityUser"/>.</summary>
public class AppUser : IdentityUser
{
    public string Name { get; set; } = "";
    /// <summary>Empty for staff accounts that are not donors.</summary>
    public string BloodGroup { get; set; } = "";
    public string Address { get; set; } = "";
    public double? Latitude { get; set; }
    public double? Longitude { get; set; }
    public bool IsAvailable { get; set; } = true;
    public DateOnly? LastDonationDate { get; set; }
    public DateTime CreatedAt { get; set; } = DateTime.UtcNow;
}

public enum Urgency { Normal, Urgent, Critical }
public enum RequestStatus { Open, Fulfilled, Cancelled }
/// <summary>Donated is set by the coordinator once an accepted donor has actually given blood.</summary>
public enum ResponseStatus { Notified, Accepted, Declined, Donated }

public class BloodRequest
{
    public int Id { get; set; }
    public string CoordinatorId { get; set; } = "";
    public AppUser? Coordinator { get; set; }
    public string Hospital { get; set; } = "";
    public string BloodGroup { get; set; } = "";
    public int Units { get; set; }
    public Urgency Urgency { get; set; }
    public double Latitude { get; set; }
    public double Longitude { get; set; }
    public double RadiusKm { get; set; }
    public DateTime CreatedAt { get; set; }
    public DateTime ExpiresAt { get; set; }
    public RequestStatus Status { get; set; }
    public string? Notes { get; set; }
    /// <summary>How many times the radius was widened automatically because too few donors accepted.</summary>
    public int Escalations { get; set; }
    public DateTime? LastEscalatedAt { get; set; }
    public List<RequestResponse> Responses { get; set; } = [];
}

/// <summary>One matched donor for one request: created as Notified, then Accepted or Declined by the donor.</summary>
public class RequestResponse
{
    public int Id { get; set; }
    public int RequestId { get; set; }
    public BloodRequest? Request { get; set; }
    public string DonorId { get; set; } = "";
    public AppUser? Donor { get; set; }
    public ResponseStatus Status { get; set; }
    public DateTime NotifiedAt { get; set; }
    public DateTime? RespondedAt { get; set; }
    public DateTime? DonatedAt { get; set; }
}

/// <summary>A browser's Web Push endpoint. Pushes carry no payload, so no encryption keys are stored.</summary>
public class PushSubscription
{
    public int Id { get; set; }
    public string UserId { get; set; } = "";
    public string Endpoint { get; set; } = "";
    public DateTime CreatedAt { get; set; }
}

/// <summary>Small key/value store for values the app generates once, such as the Web Push (VAPID) key pair.</summary>
public class AppSetting
{
    public string Key { get; set; } = "";
    public string Value { get; set; } = "";
}

/// <summary>Append-only record of every access to donor data. Details is free-form JSON.</summary>
public class AuditEvent
{
    public long Id { get; set; }
    public DateTime At { get; set; }
    public string? ActorId { get; set; }
    public string Action { get; set; } = "";
    public string? SubjectId { get; set; }
    public string? Details { get; set; }
}
