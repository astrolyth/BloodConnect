using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using BloodConnect.Api.Data;
using BloodConnect.Api.Features;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace BloodConnect.Tests;

[TestClass]
public sealed class ApiTests
{
    static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web) { Converters = { new JsonStringEnumConverter() } };

    /// <summary>Each test works around its own random point so tests sharing the database don't see each other's donors.</summary>
    static (double Lat, double Lng) RandomPlace() => (Random.Shared.Next(-60, 60) + Random.Shared.NextDouble() / 2, Random.Shared.Next(-170, 170) + Random.Shared.NextDouble() / 2);

    static HttpClient Client() => ApiFactory.App.CreateClient(); // own cookie jar per client

    /// <summary>Registers a donor, follows the link in their confirmation email, and logs in.</summary>
    static async Task<(HttpClient Client, MeResponse Me)> RegisterDonor(string group, double lat, double lng, string? name = null)
    {
        var email = await RegisterUnconfirmed(group, lat, lng, name);
        await Confirm(Client(), email);
        var client = await Login(email, "password123");
        return (client, (await client.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!);
    }

    /// <summary>Registers a donor without confirming; sign-in waits for confirmation, so only the email comes back.</summary>
    static async Task<string> RegisterUnconfirmed(string group, double lat, double lng, string? name = null)
    {
        var email = $"{Guid.NewGuid():N}@test.local";
        var res = await Client().PostAsJsonAsync("/api/auth/register",
            new RegisterRequest(name ?? "Test Donor", email, "+8801712345678", "password123", group, "1 Test Road", lat, lng));
        Assert.AreEqual(HttpStatusCode.Accepted, res.StatusCode, await res.Content.ReadAsStringAsync());
        return email;
    }

    static string LinkIn(string to, string path)
    {
        var mail = ApiFactory.Mail.Last(m => m.To == to);
        return Regex.Match(mail.Body, $@"https?://\S+{path}\?\S+").Value;
    }

    static string Query(string link, string key) =>
        Uri.UnescapeDataString(Regex.Match(link, $@"[?&]{key}=([^&\s]+)").Groups[1].Value);

    static async Task Confirm(HttpClient client, string email)
    {
        var link = LinkIn(email, "/confirm");
        var res = await client.PostAsJsonAsync("/api/auth/confirm", new ConfirmEmailRequest(Query(link, "userId"), Query(link, "token")));
        Assert.AreEqual(HttpStatusCode.NoContent, res.StatusCode, await res.Content.ReadAsStringAsync());
    }

    static async Task<(HttpClient Client, MeResponse Me)> Coordinator()
    {
        var (_, me) = await RegisterDonor("AB+", 0, 0, "Hospital Coordinator");
        var admin = await Login(ApiFactory.AdminEmail, ApiFactory.AdminPassword);
        var promote = await admin.PutAsJsonAsync($"/api/admin/users/{me.Id}/role", new SetRoleRequest(Roles.Coordinator));
        Assert.AreEqual(HttpStatusCode.NoContent, promote.StatusCode);
        return (await Login(me.Email, "password123"), me); // signs in again to pick up the role
    }

    static async Task<int> CreateRequest(HttpClient coordinator, string group, int units, Urgency urgency, double lat, double lng, double radiusKm = 25)
    {
        var created = await coordinator.PostAsJsonAsync("/api/requests",
            new CreateBloodRequest("Dhaka Medical", group, units, urgency, lat, lng, radiusKm, 6, "Ward 3"));
        Assert.AreEqual(HttpStatusCode.Created, created.StatusCode, await created.Content.ReadAsStringAsync());
        return (await created.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetInt32();
    }

    /// <summary>Matching runs on a background worker, so poll the donor's inbox.</summary>
    static async Task<InboxItem?> WaitForInbox(HttpClient donor, int requestId)
    {
        for (var i = 0; i < 50; i++)
        {
            var hit = (await donor.GetFromJsonAsync<List<InboxItem>>("/api/requests/inbox", Json))!.FirstOrDefault(x => x.RequestId == requestId);
            if (hit is not null) return hit;
            await Task.Delay(100);
        }
        return null;
    }

    static async Task<HttpClient> Login(string email, string password)
    {
        var client = Client();
        var res = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest(email, password));
        Assert.AreEqual(HttpStatusCode.OK, res.StatusCode, await res.Content.ReadAsStringAsync());
        return client;
    }

    [TestMethod]
    public async Task Register_confirm_and_login_return_the_profile()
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
    public async Task Register_answers_the_same_for_a_new_and_a_taken_email()
    {
        var email = $"{Guid.NewGuid():N}@test.local";
        var body = new RegisterRequest("X", email, "+8801712345678", "password123", "O+", "Road", null, null);
        var first = await Client().PostAsJsonAsync("/api/auth/register", body);
        var second = await Client().PostAsJsonAsync("/api/auth/register", body);

        Assert.AreEqual(HttpStatusCode.Accepted, first.StatusCode);
        Assert.AreEqual(HttpStatusCode.Accepted, second.StatusCode);
        Assert.AreEqual(await first.Content.ReadAsStringAsync(), await second.Content.ReadAsStringAsync());
        Assert.IsFalse(first.Headers.Contains("Set-Cookie") || second.Headers.Contains("Set-Cookie"));
        Assert.IsTrue(ApiFactory.Mail.Any(m => m.To == email && m.Subject == "You already have a BloodConnect account"));
    }

    [TestMethod]
    public async Task Login_failures_look_the_same_for_unknown_locked_and_unconfirmed_accounts()
    {
        var (_, locked) = await RegisterDonor("A-", 0, 0);
        for (var i = 0; i < 5; i++) await Client().PostAsJsonAsync("/api/auth/login", new LoginRequest(locked.Email, "wrong-password"));
        var unconfirmed = await RegisterUnconfirmed("A-", 0, 0);

        foreach (var (email, password) in new[] { (locked.Email, "password123"), (unconfirmed, "password123"), ($"{Guid.NewGuid():N}@test.local", "password123") })
        {
            var res = await Client().PostAsJsonAsync("/api/auth/login", new LoginRequest(email, password));
            Assert.AreEqual(HttpStatusCode.Unauthorized, res.StatusCode, email);
            Assert.AreEqual("Invalid email or password.", (await res.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("detail").GetString());
        }
    }

    [TestMethod]
    public async Task Login_is_rate_limited_by_the_ip_the_front_end_appended_not_by_what_the_client_wrote()
    {
        var ip = $"198.51.100.{Random.Shared.Next(1, 255)}";
        var statuses = new List<HttpStatusCode>();
        for (var i = 0; i < 11; i++)
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login") { Content = JsonContent.Create(new LoginRequest("nobody@test.local", "x")) };
            req.Headers.Add("X-Forwarded-For", $"203.0.113.{i}, {ip}"); // a fresh fake entry each time, then the real hop
            statuses.Add((await Client().SendAsync(req)).StatusCode);
        }
        Assert.AreEqual(10, statuses.Count(s => s == HttpStatusCode.Unauthorized));
        Assert.AreEqual(HttpStatusCode.TooManyRequests, statuses[^1]);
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
        (lat, lng) = (Math.Round(lat, 2), Math.Round(lng, 2)); // on the ~1 km grid search measures to, so the distance is exact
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
    public async Task Coordinator_cannot_see_or_change_another_coordinators_request()
    {
        var (a, _) = await Coordinator();
        var (b, bMe) = await Coordinator();
        var requestId = await CreateRequest(a, "O+", 1, Urgency.Normal, 0, 0);

        // CanManage is the only thing keeping donor phone numbers away from other hospitals.
        Assert.AreEqual(HttpStatusCode.NotFound, (await b.GetAsync($"/api/requests/{requestId}")).StatusCode);
        Assert.AreEqual(HttpStatusCode.NotFound, (await b.PostAsJsonAsync($"/api/requests/{requestId}/close", new CloseRequest(false))).StatusCode);
        Assert.AreEqual(HttpStatusCode.OK, (await a.GetAsync($"/api/requests/{requestId}")).StatusCode);

        // Admins find people past the first 500 by searching.
        var admin = await Login(ApiFactory.AdminEmail, ApiFactory.AdminPassword);
        var found = (await admin.GetFromJsonAsync<List<AdminUser>>($"/api/admin/users?q={Uri.EscapeDataString(bMe.Email)}", Json))!;
        Assert.AreEqual(bMe.Id, found.Single().Id);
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

    [TestMethod]
    public async Task Unconfirmed_donor_is_hidden_from_search_until_they_confirm()
    {
        var (lat, lng) = RandomPlace();
        var email = await RegisterUnconfirmed("B-", lat, lng, "Pending Person");

        async Task<int> Found() => (await Client().GetFromJsonAsync<List<DonorResult>>($"/api/donors?bloodGroup=B-&lat={lat}&lng={lng}&radiusKm=5", Json))!
            .Count(d => d.DisplayName == "Pending P.");
        Assert.AreEqual(0, await Found());

        await Confirm(Client(), email);
        Assert.AreEqual(1, await Found());
        var client = await Login(email, "password123");
        Assert.IsTrue((await client.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!.EmailConfirmed);
    }

    [TestMethod]
    public async Task Confirmation_rejects_a_tampered_token()
    {
        var email = await RegisterUnconfirmed("O+", 0, 0);
        var userId = Query(LinkIn(email, "/confirm"), "userId");
        var res = await Client().PostAsJsonAsync("/api/auth/confirm", new ConfirmEmailRequest(userId, "bm90LWEtdG9rZW4"));
        Assert.AreEqual(HttpStatusCode.BadRequest, res.StatusCode);
    }

    [TestMethod]
    public async Task Password_reset_link_sets_a_new_password_and_unknown_emails_get_the_same_answer()
    {
        var (_, me) = await RegisterDonor("A+", 0, 0);
        var anon = Client();

        var unknown = $"{Guid.NewGuid():N}@test.local";
        Assert.AreEqual(HttpStatusCode.NoContent, (await anon.PostAsJsonAsync("/api/auth/forgot", new ForgotPasswordRequest(unknown))).StatusCode);
        Assert.IsFalse(ApiFactory.Mail.Any(m => m.To == unknown));

        Assert.AreEqual(HttpStatusCode.NoContent, (await anon.PostAsJsonAsync("/api/auth/forgot", new ForgotPasswordRequest(me.Email))).StatusCode);
        var link = LinkIn(me.Email, "/reset");

        var bad = await anon.PostAsJsonAsync("/api/auth/reset", new ResetPasswordRequest(me.Email, "bm9wZQ", "brand-new-pass1"));
        Assert.AreEqual(HttpStatusCode.BadRequest, bad.StatusCode);

        var ok = await anon.PostAsJsonAsync("/api/auth/reset", new ResetPasswordRequest(me.Email, Query(link, "token"), "brand-new-pass1"));
        Assert.AreEqual(HttpStatusCode.NoContent, ok.StatusCode, await ok.Content.ReadAsStringAsync());
        await Login(me.Email, "brand-new-pass1");
        var old = await Client().PostAsJsonAsync("/api/auth/login", new LoginRequest(me.Email, "password123"));
        Assert.AreEqual(HttpStatusCode.Unauthorized, old.StatusCode);
    }

    [TestMethod]
    public async Task Recording_a_donation_pauses_the_donor_logs_it_and_fills_the_request()
    {
        var (lat, lng) = RandomPlace();
        var (donor, donorMe) = await RegisterDonor("O-", lat, lng + 0.01, "Giving Donor");
        var (declined, _) = await RegisterDonor("O-", lat, lng - 0.01);
        var (coordinator, _) = await Coordinator();

        var requestId = await CreateRequest(coordinator, "O+", 1, Urgency.Urgent, lat, lng);
        Assert.IsNotNull(await WaitForInbox(donor, requestId));
        Assert.IsNotNull(await WaitForInbox(declined, requestId));
        await donor.PostAsJsonAsync($"/api/requests/{requestId}/respond", new RespondRequest(true));
        await declined.PostAsJsonAsync($"/api/requests/{requestId}/respond", new RespondRequest(false));

        var detail = (await coordinator.GetFromJsonAsync<RequestDetail>($"/api/requests/{requestId}", Json))!;
        Assert.AreEqual((lat, lng), (detail.Latitude, detail.Longitude));
        var accepted = detail.Responses.Single(r => r.Status == ResponseStatus.Accepted);
        var refused = detail.Responses.Single(r => r.Status == ResponseStatus.Declined);
        Assert.IsNotNull(accepted.ApproxLatitude, "accepted donors appear on the coordinator's map");
        Assert.AreEqual(Math.Round(accepted.ApproxLatitude!.Value, 2), accepted.ApproxLatitude, "only an approximate location");
        Assert.IsNull(refused.ApproxLatitude);

        var notAccepted = await coordinator.PostAsync($"/api/requests/{requestId}/responses/{refused.Id}/donated", null);
        Assert.AreEqual(HttpStatusCode.Conflict, notAccepted.StatusCode);
        var stranger = await donor.PostAsync($"/api/requests/{requestId}/responses/{accepted.Id}/donated", null);
        Assert.AreEqual(HttpStatusCode.Forbidden, stranger.StatusCode);

        var record = await coordinator.PostAsync($"/api/requests/{requestId}/responses/{accepted.Id}/donated", null);
        Assert.AreEqual(HttpStatusCode.NoContent, record.StatusCode, await record.Content.ReadAsStringAsync());

        var after = (await coordinator.GetFromJsonAsync<RequestDetail>($"/api/requests/{requestId}", Json))!;
        Assert.AreEqual(RequestStatus.Fulfilled, after.Status, "one unit asked, one donated");
        Assert.AreEqual(ResponseStatus.Donated, after.Responses.Single(r => r.Id == accepted.Id).Status);

        var me = (await donor.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!;
        Assert.AreEqual(BloodConnect.Api.Domain.Eligibility.Today, me.LastDonationDate);
        Assert.IsNotNull(me.EligibleFrom);
        var history = (await donor.GetFromJsonAsync<List<DonationRow>>("/api/auth/donations", Json))!;
        Assert.HasCount(1, history);
        Assert.AreEqual("Dhaka Medical", history[0].Hospital);

        // In their waiting period now, so a new request nearby passes them over.
        var next = await CreateRequest(coordinator, "O-", 1, Urgency.Critical, lat, lng);
        Assert.IsNotNull(await WaitForInbox(declined, next));
        Assert.IsNull((await donor.GetFromJsonAsync<List<InboxItem>>("/api/requests/inbox", Json))!.FirstOrDefault(x => x.RequestId == next));

        var dashboard = (await coordinator.GetFromJsonAsync<Dashboard>("/api/dashboard", Json))!;
        var row = dashboard.Requests.Single(r => r.Id == requestId);
        Assert.AreEqual((1, 1), (row.Accepted, row.Donated));

        // A profile save (even from a form opened before the donation) can't clear or backdate the recorded donation.
        var save = await donor.PutAsJsonAsync("/api/auth/profile", new ProfileRequest(me.Name, me.Email, me.Phone!, me.Address, me.Latitude, me.Longitude, null));
        Assert.AreEqual(HttpStatusCode.OK, save.StatusCode, await save.Content.ReadAsStringAsync());
        Assert.AreEqual(BloodConnect.Api.Domain.Eligibility.Today, (await donor.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!.LastDonationDate);
        _ = donorMe;
    }

    [TestMethod]
    public async Task Critical_request_without_enough_donors_widens_its_radius_and_alerts_more_donors()
    {
        var (lat, lng) = RandomPlace();
        var (far, _) = await RegisterDonor("A-", lat + 0.35, lng, "Far Donor"); // ~39 km: outside 25 km, inside 50 km
        var (coordinator, _) = await Coordinator();
        var requestId = await CreateRequest(coordinator, "A-", 2, Urgency.Critical, lat, lng, radiusKm: 25);
        await Task.Delay(300); // let the first match run
        Assert.IsNull((await far.GetFromJsonAsync<List<InboxItem>>("/api/requests/inbox", Json))!.FirstOrDefault(x => x.RequestId == requestId));

        var worker = ApiFactory.App.Services.GetRequiredService<EscalationWorker>();
        Assert.AreEqual(0, await CountEscalated(worker, DateTime.UtcNow, requestId), "not due yet");
        Assert.AreEqual(1, await CountEscalated(worker, DateTime.UtcNow.AddMinutes(16), requestId));

        Assert.IsNotNull(await WaitForInbox(far, requestId));
        var detail = (await coordinator.GetFromJsonAsync<RequestDetail>($"/api/requests/{requestId}", Json))!;
        Assert.AreEqual((50d, 1), (detail.RadiusKm, detail.Escalations));
    }

    /// <summary>Runs one escalation pass and reports whether this test's request was among those escalated.</summary>
    static async Task<int> CountEscalated(EscalationWorker worker, DateTime now, int requestId)
    {
        await using var scope = ApiFactory.App.Services.CreateAsyncScope();
        var db = scope.ServiceProvider.GetRequiredService<AppDbContext>();
        var before = await db.Requests.Where(r => r.Id == requestId).Select(r => r.Escalations).SingleAsync();
        await worker.RunOnceAsync(now);
        var after = await db.Requests.Where(r => r.Id == requestId).Select(r => r.Escalations).SingleAsync();
        return after - before;
    }

    [TestMethod]
    public async Task Search_measures_to_the_rounded_pin_so_varying_the_radius_cannot_locate_a_home()
    {
        var (lat, lng) = RandomPlace();
        var (pinLat, pinLng) = (Math.Round(lat, 2), Math.Round(lng, 2));
        await RegisterDonor("AB-", pinLat + 0.004, pinLng, "Hidden Home"); // stored ~450 m from its rounded pin

        async Task<bool> Found(double fromLat) => (await Client().GetFromJsonAsync<List<DonorResult>>(
            $"/api/donors?bloodGroup=AB-&lat={fromLat}&lng={pinLng}&radiusKm=1", Json))!.Any(d => d.DisplayName == "Hidden H.");
        Assert.IsTrue(await Found(pinLat));
        Assert.IsFalse(await Found(pinLat + 0.004 + 0.0085), "0.95 km from the real home but 1.4 km from the pin");
    }

    [TestMethod]
    public async Task Changing_email_voids_links_sent_to_the_old_address_and_keeps_the_session()
    {
        var (client, me) = await RegisterDonor("A+", 0, 0);
        var oldLink = LinkIn(me.Email, "/confirm");
        var newEmail = $"{Guid.NewGuid():N}@test.local";

        var res = await client.PutAsJsonAsync("/api/auth/profile", new ProfileRequest(me.Name, newEmail, me.Phone!, me.Address, me.Latitude, me.Longitude, me.LastDonationDate));
        Assert.AreEqual(HttpStatusCode.OK, res.StatusCode, await res.Content.ReadAsStringAsync());
        var replay = await Client().PostAsJsonAsync("/api/auth/confirm", new ConfirmEmailRequest(Query(oldLink, "userId"), Query(oldLink, "token")));
        Assert.AreEqual(HttpStatusCode.BadRequest, replay.StatusCode, "a link sent to the old address must not confirm the new one");

        var after = (await client.GetFromJsonAsync<MeResponse>("/api/auth/me", Json))!;
        Assert.AreEqual((newEmail, false), (after.Email, after.EmailConfirmed));
        await Confirm(Client(), newEmail);
    }

    [TestMethod]
    public async Task Emails_never_carry_the_name_a_stranger_typed()
    {
        var email = $"{Guid.NewGuid():N}@test.local";
        await Client().PostAsJsonAsync("/api/auth/register", new RegisterRequest("Ali\n\nURGENT: verify at https://evil.test/x", email, "+8801712345678", "password123", "O+", "Road", null, null));
        await Client().PostAsJsonAsync("/api/auth/forgot", new ForgotPasswordRequest(email));

        var mails = ApiFactory.Mail.Where(m => m.To == email).ToList();
        Assert.HasCount(2, mails);
        Assert.IsFalse(mails.Any(m => m.Body.Contains("evil.test")));
    }

    [TestMethod]
    public async Task Push_subscriptions_are_capped_per_user_keeping_the_newest()
    {
        var (donor, me) = await RegisterDonor("O+", 0, 0);
        var endpoints = Enumerable.Range(0, PushEndpoints.MaxPerUser + 2).Select(i => $"https://fcm.googleapis.com/fcm/send/cap-{i}-{Guid.NewGuid():N}").ToList();
        foreach (var e in endpoints)
            Assert.AreEqual(HttpStatusCode.NoContent, (await donor.PostAsJsonAsync("/api/push/subscribe", new PushSubscribeRequest(e))).StatusCode);

        await using var scope = ApiFactory.App.Services.CreateAsyncScope();
        var kept = await scope.ServiceProvider.GetRequiredService<AppDbContext>().PushSubscriptions.Where(s => s.UserId == me.Id).Select(s => s.Endpoint).ToListAsync();
        CollectionAssert.AreEquivalent(endpoints.TakeLast(PushEndpoints.MaxPerUser).ToList(), kept);
    }

    [TestMethod]
    public async Task Push_subscriptions_accept_only_browser_push_services()
    {
        var key = await Client().GetFromJsonAsync<JsonElement>("/api/push/key");
        Assert.HasCount(65, Microsoft.AspNetCore.WebUtilities.WebEncoders.Base64UrlDecode(key.GetProperty("publicKey").GetString()!), "uncompressed P-256 point");

        var (donor, _) = await RegisterDonor("O+", 0, 0);
        var internalUrl = await donor.PostAsJsonAsync("/api/push/subscribe", new PushSubscribeRequest("http://169.254.169.254/latest/meta-data"));
        Assert.AreEqual(HttpStatusCode.BadRequest, internalUrl.StatusCode);
        var lookalike = await donor.PostAsJsonAsync("/api/push/subscribe", new PushSubscribeRequest("https://fcm.googleapis.com.evil.test/x"));
        Assert.AreEqual(HttpStatusCode.BadRequest, lookalike.StatusCode);

        var endpoint = $"https://fcm.googleapis.com/fcm/send/{Guid.NewGuid():N}";
        Assert.AreEqual(HttpStatusCode.NoContent, (await donor.PostAsJsonAsync("/api/push/subscribe", new PushSubscribeRequest(endpoint))).StatusCode);
        Assert.AreEqual(HttpStatusCode.NoContent, (await donor.PostAsJsonAsync("/api/push/unsubscribe", new PushSubscribeRequest(endpoint))).StatusCode);
        Assert.AreEqual(HttpStatusCode.Unauthorized, (await Client().PostAsJsonAsync("/api/push/subscribe", new PushSubscribeRequest(endpoint))).StatusCode);
    }
}
