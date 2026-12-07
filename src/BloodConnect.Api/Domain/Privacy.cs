namespace BloodConnect.Api.Domain;

/// <summary>What strangers may see about a donor before the donor has accepted a request.</summary>
public static class Privacy
{
    /// <summary>"Rahim Ahmed" → "Rahim A."</summary>
    public static string DisplayName(string name)
    {
        var parts = name.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        return parts.Length switch
        {
            0 => "Donor",
            1 => parts[0],
            _ => $"{parts[0]} {char.ToUpperInvariant(parts[^1][0])}.",
        };
    }

    /// <summary>Two decimals ≈ 1 km, enough for a map pin but not a front door.</summary>
    public static double? Approx(double? coordinate) => coordinate is null ? null : Math.Round(coordinate.Value, 2);

    /// <summary>Whole kilometres (minimum 1) so repeated searches can't trilaterate a home address.</summary>
    public static double ApproxKm(double km) => Math.Max(1, Math.Round(km));
}
