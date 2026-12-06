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

/// <summary>Phone and Email are null until the donor accepts.</summary>
public record ResponseView(string DonorName, string BloodGroup, ResponseStatus Status, DateTime NotifiedAt, DateTime? RespondedAt, string? Phone, string? Email);

public record RequestDetail(
    int Id, string Hospital, string BloodGroup, int Units, Urgency Urgency, RequestStatus Status,
    double RadiusKm, DateTime CreatedAt, DateTime ExpiresAt, string? Notes, List<ResponseView> Responses);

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

        var donor = api.MapGroup("/requests").RequireAuthorization();
        donor.MapGet("/inbox", Inbox);
        donor.MapPost("/{id:int}/respond", Respond);
    }

    static bool CanManage(ClaimsPrincipal user, string coordinatorId) =>
        user.IsInRole(Roles.Admin) || user.UserId() == coordinatorId;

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
            Responses = x.Responses.Select(y => new { y.DonorId, y.Donor!.Name, y.Donor.BloodGroup, y.Status, y.NotifiedAt, y.RespondedAt, y.Donor.PhoneNumber, y.Donor.Email }).ToList(),
        }).FirstOrDefaultAsync();
        if (r is null || !CanManage(user, r.CoordinatorId)) return Results.NotFound();

        var responses = r.Responses
            .OrderBy(y => y.Status != ResponseStatus.Accepted).ThenBy(y => y.RespondedAt is null).ThenBy(y => y.RespondedAt)
            .Select(y => y.Status == ResponseStatus.Accepted
                ? new ResponseView(y.Name, y.BloodGroup, y.Status, y.NotifiedAt, y.RespondedAt, y.PhoneNumber, y.Email)
                : new ResponseView(Privacy.DisplayName(y.Name), y.BloodGroup, y.Status, y.NotifiedAt, y.RespondedAt, null, null))
            .ToList();

        foreach (var accepted in r.Responses.Where(y => y.Status == ResponseStatus.Accepted))
            db.Audit("donor.contact.view", user.UserId(), accepted.DonorId, new { requestId = id });
        await db.SaveChangesAsync();

        return Results.Ok(new RequestDetail(r.Id, r.Hospital, r.BloodGroup, r.Units, r.Urgency, r.Status, r.RadiusKm, r.CreatedAt, r.ExpiresAt, r.Notes, responses));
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

        response.Status = body.Accept ? ResponseStatus.Accepted : ResponseStatus.Declined;
        response.RespondedAt = now;
        if (body.Accept) db.Audit("donor.contact.shared", uid, uid, new { requestId = id });
        await db.SaveChangesAsync();

        await hub.Clients.User(response.Request.CoordinatorId).SendAsync("responseUpdated", new { requestId = id, response.Status });
        return Results.NoContent();
    }
}
