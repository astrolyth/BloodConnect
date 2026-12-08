namespace BloodConnect.Api.Domain;

public sealed class DonationOptions
{
    /// <summary>Days a donor must wait after donating before they are matched again (whole blood: 56 days).</summary>
    public int WaitingPeriodDays { get; set; } = 56;
}

public static class Eligibility
{
    /// <summary>Donors whose last donation is on or before this date may donate today.</summary>
    public static DateOnly Cutoff(DateOnly today, int waitingPeriodDays) => today.AddDays(-waitingPeriodDays);

    public static DateOnly? EligibleFrom(DateOnly? lastDonation, int waitingPeriodDays) =>
        lastDonation?.AddDays(waitingPeriodDays);

    /// <summary>Today's date in Bangladesh (UTC+6, no daylight saving), where donors and hospitals are.</summary>
    // A fixed offset needs no time zone database on the host; switch to TimeZoneInfo if the app serves other countries.
    public static DateOnly Today => DateOf(DateTime.UtcNow);

    /// <summary>The Bangladesh calendar date of a UTC moment.</summary>
    public static DateOnly DateOf(DateTime utc) => DateOnly.FromDateTime(utc.AddHours(6));
}
