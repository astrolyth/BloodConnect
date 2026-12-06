using System.ComponentModel.DataAnnotations;
using System.Security.Claims;
using System.Threading.Channels;
using BloodConnect.Api.Data;
using BloodConnect.Api.Domain;
using Microsoft.AspNetCore.SignalR;
using Microsoft.EntityFrameworkCore;

namespace BloodConnect.Api.Features;

public record CreateBloodRequest(
    [Required, StringLength(200)] string Hospital,
    [Required, AllowedValues("O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+")] string BloodGroup,
    [Range(1, 20)] int Units,
    [EnumDataType(typeof(Urgency))] Urgency Urgency,
    [Range(-90, 90)] double Latitude,
    [Range(-180, 180)] double Longitude,
    [Range(1, 200)] double RadiusKm,
    [Range(1, 168)] int ExpiresInHours,
    [StringLength(1000)] string? Notes);

public record CloseRequest(bool Fulfilled);
public record RespondRequest(bool Accept);

/// <summary>Contact details and the approximate (~1 km) location are null until the donor accepts.</summary>
public record ResponseView(
    int Id, string DonorName, string BloodGroup, ResponseStatus Status, DateTime NotifiedAt, DateTime? RespondedAt,
    string? Phone, string? Email, double? ApproxLatitude, double? ApproxLongitude, DateTime? DonatedAt);

public record RequestDetail(
    int Id, string Hospital, string BloodGroup, int Units, Urgency Urgency, RequestStatus Status,
    double RadiusKm, DateTime CreatedAt, DateTime ExpiresAt, string? Notes, List<ResponseView> Responses,
    double Latitude, double Longitude, int Escalations);

public record InboxItem(
    int RequestId, string Hospital, string BloodGroup, int Units, Urgency Urgency, DateTime ExpiresAt,
    string? Notes, ResponseStatus Status, double Latitude, double Longitude);

public static class RequestEndpoints
{
    public static void MapRequests(this RouteGroupBuilder api)
    {
        var staff = api.MapGroup("/requests").RequireAuthorization(Policies.Coordinator);
        staff.MapPost("/", Create);
        staff.MapGet("/{id:int}", Detail);
        staff.MapPost("/{id:int}/close", Close);
        staff.MapPost("/{id:int}/responses/{responseId:int}/donated", RecordDonation);

        var donor = api.MapGroup("/requests").RequireAuthorization();
        donor.MapGet("/inbox", Inbox);
        donor.MapPost("/{id:int}/respond", Respond);
    }

    static bool CanManage(ClaimsPrincipal user, string coordinatorId) =>
        user.IsInRole(Roles.Admin) || user.UserId() == coordinatorId;

    /// <summary>Accepted, or accepted and then donated: the donor agreed to share their contact.</summary>
    static bool Shared(ResponseStatus s) => s is ResponseStatus.Accepted or ResponseStatus.Donated;

    static async Task<IResult> Create(CreateBloodRequest r, AppDbContext db, ClaimsPrincipal user, Channel<BloodRequestCreated> events)
    {
        var now = DateTime.UtcNow;
        var request = new BloodRequest
        {
            CoordinatorId = user.UserId(), Hospital = r.Hospital.Trim(), BloodGroup = r.BloodGroup, Units = r.Units,
            Urgency = r.Urgency, Latitude = r.Latitude, Longitude = r.Longitude, RadiusKm = r.RadiusKm,
            CreatedAt = now, ExpiresAt = now.AddHours(r.ExpiresInHours), Status = RequestStatus.Open,
            Notes = string.IsNullOrWhiteSpace(r.Notes) ? null : r.Notes.Trim(),
        };
        db.Requests.Add(request);
        await db.SaveChangesAsync();
        await events.Writer.WriteAsync(new(request.Id));
        return Results.Created($"/api/requests/{request.Id}", new { request.Id });
    }

    static async Task<IResult> Detail(int id, AppDbContext db, ClaimsPrincipal user)
    {
        var r = await db.Requests.AsNoTracking().Where(x => x.Id == id).Select(x => new
        {
            x.Id, x.CoordinatorId, x.Hospital, x.BloodGroup, x.Units, x.Urgency, x.Status, x.RadiusKm, x.CreatedAt, x.ExpiresAt, x.Notes,
            x.Latitude, x.Longitude, x.Escalations,
            Responses = x.Responses.Select(y => new
            {
                y.Id, y.DonorId, y.Donor!.Name, y.Donor.BloodGroup, y.Status, y.NotifiedAt, y.RespondedAt, y.DonatedAt,
                y.Donor.PhoneNumber, y.Donor.Email, y.Donor.Latitude, y.Donor.Longitude,
            }).ToList(),
        }).FirstOrDefaultAsync();
        if (r is null || !CanManage(user, r.CoordinatorId)) return Results.NotFound();

        var responses = r.Responses
            .OrderBy(y => !Shared(y.Status)).ThenBy(y => y.RespondedAt is null).ThenBy(y => y.RespondedAt)
            .Select(y => Shared(y.Status)
                ? new ResponseView(y.Id, y.Name, y.BloodGroup, y.Status, y.NotifiedAt, y.RespondedAt, y.PhoneNumber, y.Email,
                    Privacy.Approx(y.Latitude), Privacy.Approx(y.Longitude), y.DonatedAt)
                : new ResponseView(y.Id, Privacy.DisplayName(y.Name), y.BloodGroup, y.Status, y.NotifiedAt, y.RespondedAt, null, null, null, null, null))
            .ToList();

        foreach (var shared in r.Responses.Where(y => Shared(y.Status)))
            db.Audit("donor.contact.view", user.UserId(), shared.DonorId, new { requestId = id });
        await db.SaveChangesAsync();

        return Results.Ok(new RequestDetail(r.Id, r.Hospital, r.BloodGroup, r.Units, r.Urgency, r.Status, r.RadiusKm, r.CreatedAt, r.ExpiresAt, r.Notes, responses,
            r.Latitude, r.Longitude, r.Escalations));
    }

    static async Task<IResult> Close(int id, CloseRequest body, AppDbContext db, ClaimsPrincipal user)
    {
        var request = await db.Requests.FindAsync(id);
        if (request is null || !CanManage(user, request.CoordinatorId)) return Results.NotFound();
        if (request.Status != RequestStatus.Open) return Results.Problem("This request is already closed.", statusCode: 409);

        request.Status = body.Fulfilled ? RequestStatus.Fulfilled : RequestStatus.Cancelled;
        await db.SaveChangesAsync();
        return Results.NoContent();
    }

    /// <summary>
    /// The coordinator confirms an accepted donor actually gave blood. That starts the donor's waiting period
    /// (they drop out of matching automatically) and closes the request once enough units are donated.
    /// </summary>
    static async Task<IResult> RecordDonation(int id, int responseId, AppDbContext db, ClaimsPrincipal user, IHubContext<NotificationHub> hub)
    {
        var response = await db.Responses.Include(x => x.Request).Include(x => x.Donor)
            .FirstOrDefaultAsync(x => x.Id == responseId && x.RequestId == id);
        if (response is null || !CanManage(user, response.Request!.CoordinatorId)) return Results.NotFound();
        if (response.Request.Status == RequestStatus.Cancelled) return Results.Problem("This request was cancelled.", statusCode: 409);
        if (response.Status != ResponseStatus.Accepted) return Results.Problem("Only donors who accepted can be marked as donated.", statusCode: 409);

        var now = DateTime.UtcNow;
        response.Status = ResponseStatus.Donated;
        response.DonatedAt = now;
        var today = Eligibility.Today;
        if (response.Donor!.LastDonationDate is null || response.Donor.LastDonationDate < today) response.Donor.LastDonationDate = today;
        db.Audit("donation.recorded", user.UserId(), response.DonorId, new { requestId = id });
        await db.SaveChangesAsync();

        var donated = await db.Responses.CountAsync(x => x.RequestId == id && x.Status == ResponseStatus.Donated);
        if (donated >= response.Request.Units && response.Request.Status == RequestStatus.Open)
        {
            response.Request.Status = RequestStatus.Fulfilled;
            await db.SaveChangesAsync();
        }

        await hub.Clients.User(response.DonorId).SendAsync("responseUpdated", new { requestId = id });
        return Results.NoContent();
    }

    static async Task<List<InboxItem>> Inbox(AppDbContext db, ClaimsPrincipal user)
    {
        var uid = user.UserId();
        var now = DateTime.UtcNow;
        var items = await db.Responses.AsNoTracking()
            .Where(x => x.DonorId == uid && x.Request!.Status == RequestStatus.Open && x.Request.ExpiresAt > now)
            .Select(x => new InboxItem(x.RequestId, x.Request!.Hospital, x.Request.BloodGroup, x.Request.Units, x.Request.Urgency,
                x.Request.ExpiresAt, x.Request.Notes, x.Status, x.Request.Latitude, x.Request.Longitude))
            .ToListAsync();
        // Sorted here: enums are stored as strings, so SQL would order them alphabetically.
        return items.OrderByDescending(i => i.Urgency).ThenBy(i => i.ExpiresAt).ToList();
    }

    static async Task<IResult> Respond(int id, RespondRequest body, AppDbContext db, ClaimsPrincipal user, IHubContext<NotificationHub> hub)
    {
        var uid = user.UserId();
        var now = DateTime.UtcNow;
        var response = await db.Responses.Include(x => x.Request).FirstOrDefaultAsync(x => x.RequestId == id && x.DonorId == uid);
        if (response is null) return Results.NotFound();
        if (response.Request!.Status != RequestStatus.Open || response.Request.ExpiresAt <= now)
            return Results.Problem("This request is no longer open.", statusCode: 409);
        if (response.Status == ResponseStatus.Donated)
            return Results.Problem("You've already donated for this request.", statusCode: 409);

        response.Status = body.Accept ? ResponseStatus.Accepted : ResponseStatus.Declined;
        response.RespondedAt = now;
        if (body.Accept) db.Audit("donor.contact.shared", uid, uid, new { requestId = id });
        await db.SaveChangesAsync();

        await hub.Clients.User(response.Request.CoordinatorId).SendAsync("responseUpdated", new { requestId = id, response.Status });
        return Results.NoContent();
    }
}
