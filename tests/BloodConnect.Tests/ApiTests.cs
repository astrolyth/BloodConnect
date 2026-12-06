using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using BloodConnect.Api.Data;
using BloodConnect.Api.Features;

namespace BloodConnect.Tests;

[TestClass]
public sealed class ApiTests
{
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    /// <summary>Each test works around its own random point so tests sharing the database don't see each other's donors.</summary>
    static (double Lat, double Lng) RandomPlace() => (Random.Shared.Next(-60, 60) + Random.Shared.NextDouble() / 2, Random.Shared.Next(-170, 170) + Random.Shared.NextDouble() / 2);

    static HttpClient Client() => ApiFactory.App.CreateClient(); // own cookie jar per client

    static async Task<(HttpClient Client, MeResponse Me)> RegisterDonor(string group, double lat, double lng, string? name = null)
    {
        var client = Client();
        var email = $"{Guid.NewGuid():N}@test.local";
        var res = await client.PostAsJsonAsync("/api/auth/register",
            new RegisterRequest(name ?? "Test Donor", email, "+8801712345678", "password123", group, "1 Test Road", lat, lng));
        Assert.AreEqual(HttpStatusCode.OK, res.StatusCode, await res.Content.ReadAsStringAsync());
        return (client, (await res.Content.ReadFromJsonAsync<MeResponse>(Json))!);
    }

    static async Task<HttpClient> Login(string email, string password)
    {
        var client = Client();
        var res = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest(email, password));
        Assert.AreEqual(HttpStatusCode.OK, res.StatusCode, await res.Content.ReadAsStringAsync());
        return client;
    }

    [TestMethod]
    public async Task Register_signs_in_and_me_returns_the_profile()
    {
        var (client, me) = await RegisterDonor("A+", 23.8, 90.4, "Jane Doe");
        Assert.Contains(Roles.Donor, me.Roles);

        var fetched = await client.GetFromJsonAsync<MeResponse>("/api/auth/me", Json);
        Assert.AreEqual("Jane Doe", fetched!.Name);
        Assert.IsTrue(fetched.IsAvailable);
    }

    [TestMethod]
    public async Task Register_rejects_an_unknown_blood_group()
    {
        var res = await Client().PostAsJsonAsync("/api/auth/register",
            new RegisterRequest("X", $"{Guid.NewGuid():N}@test.local", "+8801712345678", "password123", "C+", "Road", null, null));
        Assert.AreEqual(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [TestMethod]
    public async Task Register_rejects_a_duplicate_email()
    {
        var email = $"{Guid.NewGuid():N}@test.local";
        var body = new RegisterRequest("X", email, "+8801712345678", "password123", "O+", "Road", null, null);
        Assert.AreEqual(HttpStatusCode.OK, (await Client().PostAsJsonAsync("/api/auth/register", body)).StatusCode);
        Assert.AreEqual(HttpStatusCode.BadRequest, (await Client().PostAsJsonAsync("/api/auth/register", body)).StatusCode);
    }

    [TestMethod]
    public async Task Wrong_password_is_401_and_anonymous_me_is_401_not_a_redirect()
    {
        var res = await Client().PostAsJsonAsync("/api/auth/login", new LoginRequest(ApiFactory.AdminEmail, "wrong-password"));
        Assert.AreEqual(HttpStatusCode.Unauthorized, res.StatusCode);
        Assert.AreEqual(HttpStatusCode.Unauthorized, (await Client().GetAsync("/api/auth/me")).StatusCode);
    }

    [TestMethod]
    public async Task Search_returns_compatible_nearby_donors_without_contact_details()
    {
        var (lat, lng) = RandomPlace();
        await RegisterDonor("O-", lat + 0.01, lng, "Rahim Ahmed");
        await RegisterDonor("A+", lat + 0.01, lng);   // can't give to O-
        await RegisterDonor("O-", lat + 1.5, lng);    // ~165 km away

        var res = await Client().GetAsync($"/api/donors?bloodGroup=O-&lat={lat}&lng={lng}&radiusKm=25");
        var body = await res.Content.ReadAsStringAsync();
        var donors = JsonSerializer.Deserialize<List<DonorResult>>(body, Json)!;

        Assert.HasCount(1, donors);
        Assert.AreEqual("Rahim A.", donors[0].DisplayName);
        Assert.AreEqual(1, donors[0].DistanceKm);
        Assert.DoesNotContain("+880", body);
        Assert.DoesNotContain("@test.local", body);
    }

    [TestMethod]
    public async Task Donor_in_waiting_period_is_not_available()
    {
        var (lat, lng) = RandomPlace();
        var (client, me) = await RegisterDonor("B+", lat, lng);
        var update = await client.PutAsJsonAsync("/api/auth/profile",
            new ProfileRequest(me.Name, me.Email, me.Phone!, me.Address, lat, lng, DateOnly.FromDateTime(DateTime.UtcNow.AddDays(-10))));
        Assert.AreEqual(HttpStatusCode.OK, update.StatusCode);

        var available = await Client().GetFromJsonAsync<List<DonorResult>>($"/api/donors?bloodGroup=B%2B&lat={lat}&lng={lng}&availability=available", Json);
        Assert.IsEmpty(available!);
        var unavailable = await Client().GetFromJsonAsync<List<DonorResult>>($"/api/donors?bloodGroup=B%2B&lat={lat}&lng={lng}&availability=unavailable", Json);
        Assert.HasCount(1, unavailable!);
    }

    [TestMethod]
    public async Task Donor_cannot_create_requests_or_open_admin()
    {
        var (client, _) = await RegisterDonor("A+", 0, 0);
        var res = await client.PostAsJsonAsync("/api/requests",
            new CreateBloodRequest("H", "A+", 1, Urgency.Normal, 0, 0, 10, 2, null));
        Assert.AreEqual(HttpStatusCode.Forbidden, res.StatusCode);
        Assert.AreEqual(HttpStatusCode.Forbidden, (await client.GetAsync("/api/admin/users")).StatusCode);
    }

    [TestMethod]
    public async Task Emergency_request_matches_notifies_and_shares_contact_only_after_accept()
    {
        var (lat, lng) = RandomPlace();
        var (accepter, accepterMe) = await RegisterDonor("O-", lat + 0.02, lng, "Accepting Donor");
        var (decliner, _) = await RegisterDonor("A-", lat - 0.02, lng, "Declining Donor");
        await RegisterDonor("B+", lat, lng);        // incompatible with A-
        await RegisterDonor("A-", lat + 2, lng);    // out of radius

        // Admin promotes a fresh account to coordinator; the coordinator signs in again to pick up the role.
        var (_, coordinatorMe) = await RegisterDonor("AB+", 0, 0, "Hospital Coordinator");
        var admin = await Login(ApiFactory.AdminEmail, ApiFactory.AdminPassword);
        var promote = await admin.PutAsJsonAsync($"/api/admin/users/{coordinatorMe.Id}/role", new SetRoleRequest(Roles.Coordinator));
        Assert.AreEqual(HttpStatusCode.NoContent, promote.StatusCode);
        var coordinator = await Login(coordinatorMe.Email, "password123");

        var created = await coordinator.PostAsJsonAsync("/api/requests",
            new CreateBloodRequest("Dhaka Medical", "A-", 1, Urgency.Critical, lat, lng, 25, 6, "Ward 3"));
        Assert.AreEqual(HttpStatusCode.Created, created.StatusCode);
        var requestId = (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();

        // Matching runs on the background worker; poll the donor's inbox.
        List<InboxItem>? inbox = null;
        for (var i = 0; i < 50 && inbox is not { Count: > 0 }; i++)
        {
            await Task.Delay(100);
            inbox = (await accepter.GetFromJsonAsync<List<InboxItem>>("/api/requests/inbox", Json))!.Where(x => x.RequestId == requestId).ToList();
        }
        Assert.HasCount(1, inbox!);
        Assert.AreEqual(Urgency.Critical, inbox![0].Urgency);
        Assert.AreEqual(DateTimeKind.Utc, inbox[0].ExpiresAt.Kind, "times must be serialized as UTC");

        var before = await coordinator.GetFromJsonAsync<RequestDetail>($"/api/requests/{requestId}", Json);
        Assert.HasCount(2, before!.Responses);
        Assert.IsTrue(before.Responses.All(r => r.Phone is null && r.Email is null));

        Assert.AreEqual(HttpStatusCode.NoContent, (await accepter.PostAsJsonAsync($"/api/requests/{requestId}/respond", new RespondRequest(true))).StatusCode);
        Assert.AreEqual(HttpStatusCode.NoContent, (await decliner.PostAsJsonAsync($"/api/requests/{requestId}/respond", new RespondRequest(false))).StatusCode);

        var after = await coordinator.GetFromJsonAsync<RequestDetail>($"/api/requests/{requestId}", Json);
        var accepted = after!.Responses.Single(r => r.Status == ResponseStatus.Accepted);
        Assert.AreEqual(accepterMe.Email, accepted.Email);
        Assert.AreEqual("Accepting Donor", accepted.DonorName);
        Assert.IsNull(after.Responses.Single(r => r.Status == ResponseStatus.Declined).Phone);

        var dashboard = await coordinator.GetFromJsonAsync<Dashboard>("/api/dashboard", Json);
        var row = dashboard!.Requests.Single(r => r.Id == requestId);
        Assert.AreEqual((2, 1, 1), (row.Notified, row.Accepted, row.Declined));
        Assert.AreEqual(1, dashboard.FillRate);

        Assert.AreEqual(HttpStatusCode.NoContent, (await coordinator.PostAsJsonAsync($"/api/requests/{requestId}/close", new CloseRequest(true))).StatusCode);
        Assert.AreEqual(HttpStatusCode.Conflict, (await accepter.PostAsJsonAsync($"/api/requests/{requestId}/respond", new RespondRequest(true))).StatusCode);

        var audit = await admin.GetFromJsonAsync<List<AuditRow>>("/api/admin/audit?take=500", Json);
        Assert.IsTrue(audit!.Any(a => a.Action == "donor.contact.view" && a.SubjectId == accepterMe.Id));
    }
}
