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

    public static bool IsEligible(DateOnly? lastDonation, DateOnly today, int waitingPeriodDays) =>
        lastDonation is null || lastDonation <= Cutoff(today, waitingPeriodDays);

    public static DateOnly? EligibleFrom(DateOnly? lastDonation, int waitingPeriodDays) =>
        lastDonation?.AddDays(waitingPeriodDays);

    public static DateOnly Today => DateOnly.FromDateTime(DateTime.UtcNow);
}
