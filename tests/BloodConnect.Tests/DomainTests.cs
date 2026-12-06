using BloodConnect.Api.Data;
using BloodConnect.Api.Domain;
using BloodConnect.Api.Features;

namespace BloodConnect.Tests;

[TestClass]
public sealed class BloodGroupTests
{
    [TestMethod]
    [DataRow("O-", "O-")]
    [DataRow("O+", "O-,O+")]
    [DataRow("A-", "O-,A-")]
    [DataRow("A+", "O-,O+,A-,A+")]
    [DataRow("B-", "O-,B-")]
    [DataRow("B+", "O-,O+,B-,B+")]
    [DataRow("AB-", "O-,A-,B-,AB-")]
    [DataRow("AB+", "O-,O+,A-,A+,B-,B+,AB-,AB+")]
    public void Recipient_receives_only_compatible_groups(string recipient, string expected) =>
        CollectionAssert.AreEquivalent(expected.Split(','), BloodGroups.DonorsFor(recipient));

    [TestMethod]
    public void O_negative_can_give_to_every_group() =>
        Assert.IsTrue(BloodGroups.All.All(g => BloodGroups.DonorsFor(g).Contains("O-")));

    [TestMethod]
    public void Unknown_group_throws() =>
        Assert.ThrowsExactly<ArgumentException>(() => BloodGroups.DonorsFor("C+"));
}

[TestClass]
public sealed class GeoTests
{
    [TestMethod]
    public void One_degree_of_longitude_at_the_equator_is_about_111_km() =>
        Assert.AreEqual(111.19, Geo.DistanceKm(0, 0, 0, 1), 0.01);

    [TestMethod]
    public void Dhaka_centre_to_Gulshan_is_about_3_4_km() =>
        Assert.AreEqual(3.35, Geo.DistanceKm(23.8103, 90.4125, 23.7806808, 90.40614), 0.05);

    [TestMethod]
    public void Box_contains_points_on_the_circle()
    {
        var box = Geo.Box(23.81, 90.41, 10);
        foreach (var bearing in Enumerable.Range(0, 36).Select(i => i * 10 * Math.PI / 180))
        {
            // A point ~9.9 km away in each direction must fall inside the prefilter box.
            var lat = 23.81 + 9.9 / 111.32 * Math.Cos(bearing);
            var lng = 90.41 + 9.9 / (111.32 * Math.Cos(23.81 * Math.PI / 180)) * Math.Sin(bearing);
            Assert.IsTrue(lat >= box.MinLat && lat <= box.MaxLat && lng >= box.MinLng && lng <= box.MaxLng, $"bearing {bearing}");
        }
    }
}

[TestClass]
public sealed class EligibilityTests
{
    static readonly DateOnly Today = new(2026, 12, 5);

    [TestMethod]
    public void Never_donated_is_eligible() => Assert.IsTrue(Eligibility.IsEligible(null, Today, 56));

    [TestMethod]
    public void Waiting_period_boundary_is_inclusive()
    {
        Assert.IsTrue(Eligibility.IsEligible(Today.AddDays(-56), Today, 56));
        Assert.IsFalse(Eligibility.IsEligible(Today.AddDays(-55), Today, 56));
    }

    [TestMethod]
    public void Eligible_from_adds_the_waiting_period() =>
        Assert.AreEqual(new DateOnly(2027, 1, 30), Eligibility.EligibleFrom(Today, 56));
}

[TestClass]
public sealed class PrivacyTests
{
    [TestMethod]
    [DataRow("Rahim Ahmed", "Rahim A.")]
    [DataRow("Nusrat  Jahan khan", "Nusrat K.")]
    [DataRow("Madonna", "Madonna")]
    [DataRow("  ", "Donor")]
    public void Display_name_hides_surname(string name, string expected) => Assert.AreEqual(expected, Privacy.DisplayName(name));

    [TestMethod]
    public void Distances_are_whole_km_and_at_least_one()
    {
        Assert.AreEqual(1, Privacy.ApproxKm(0.2));
        Assert.AreEqual(4, Privacy.ApproxKm(3.6));
    }
}

[TestClass]
public sealed class FillRateTests
{
    static RequestRow Row(int units, int accepted) =>
        new(1, "H", "A+", units, Urgency.Normal, RequestStatus.Open, DateTime.UtcNow, DateTime.UtcNow, 5, accepted, 0, 0);

    [TestMethod]
    public void No_requests_is_zero() => Assert.AreEqual(0, DashboardEndpoints.FillRate([]));

    [TestMethod]
    public void Request_is_filled_when_accepted_covers_units() =>
        Assert.AreEqual(0.5, DashboardEndpoints.FillRate([Row(2, 2), Row(3, 2)]));
}
