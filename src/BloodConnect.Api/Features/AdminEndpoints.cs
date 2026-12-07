using System.Security.Claims;
using BloodConnect.Api.Data;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace BloodConnect.Api.Features;

public record AdminUser(string Id, string Name, string Email, string BloodGroup, List<string> Roles);
public record SetRoleRequest(string Role);
public record AuditRow(long Id, DateTime At, string? Actor, string Action, string? SubjectId, string? Details);

public static class AdminEndpoints
{
    public static void MapAdmin(this RouteGroupBuilder api)
    {
        var admin = api.MapGroup("/admin").RequireAuthorization(Policies.Admin);
        admin.MapGet("/users", Users);
        admin.MapPut("/users/{id}/role", SetRole);
        admin.MapGet("/audit", Audit);
    }

    /// <summary>First 500 by name; <paramref name="q"/> finds anyone past that by name or email.</summary>
    static async Task<List<AdminUser>> Users(AppDbContext db, ClaimsPrincipal user, string? q)
    {
        q = q?.Trim();
        var users = await db.Users.AsNoTracking()
            .Where(u => string.IsNullOrEmpty(q) || u.Name.Contains(q) || u.Email!.Contains(q))
            .OrderBy(u => u.Name).Take(500)
            .Select(u => new AdminUser(u.Id, u.Name, u.Email!, u.BloodGroup,
                db.UserRoles.Where(ur => ur.UserId == u.Id).Join(db.Roles, ur => ur.RoleId, r => r.Id, (ur, r) => r.Name!).ToList()))
            .ToListAsync();
        db.Audit("admin.users.view", user.UserId(), details: new { count = users.Count, q });
        await db.SaveChangesAsync();
        return users;
    }

    /// <summary>Replaces the user's role. The change reaches their session at the next security-stamp check (1 min).</summary>
    static async Task<IResult> SetRole(string id, SetRoleRequest r, UserManager<AppUser> users, AppDbContext db, ClaimsPrincipal user)
    {
        if (!Roles.All.Contains(r.Role)) return Common.Invalid("role", $"Role must be one of: {string.Join(", ", Roles.All)}.");
        if (id == user.UserId() && r.Role != Roles.Admin) return Common.Invalid("role", "You cannot remove your own admin role.");
        if (await users.FindByIdAsync(id) is not { } target) return Results.NotFound();

        var removed = await users.RemoveFromRolesAsync(target, await users.GetRolesAsync(target));
        if (!removed.Succeeded) return removed.ToProblem();
        var added = await users.AddToRoleAsync(target, r.Role);
        if (!added.Succeeded) return added.ToProblem();
        await users.UpdateSecurityStampAsync(target);

        db.Audit("admin.role.set", user.UserId(), id, new { role = r.Role });
        await db.SaveChangesAsync();
        return Results.NoContent();
    }

    static Task<List<AuditRow>> Audit(AppDbContext db, int? take) =>
        db.AuditEvents.AsNoTracking().OrderByDescending(a => a.Id).Take(Math.Clamp(take ?? 100, 1, 500))
            .Select(a => new AuditRow(a.Id, a.At, db.Users.Where(u => u.Id == a.ActorId).Select(u => u.Name).FirstOrDefault(), a.Action, a.SubjectId, a.Details))
            .ToListAsync();
}
