namespace BloodConnect.Api.Domain;

public static class BloodGroups
{
    public static readonly string[] All = ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"];

    public static bool IsValid(string? group) => group is not null && All.Contains(group);

    /// <summary>Red-cell compatibility: the donor groups a recipient of <paramref name="recipient"/> can receive.</summary>
    public static string[] DonorsFor(string recipient) => recipient switch
    {
        "O-" => ["O-"],
        "O+" => ["O-", "O+"],
        "A-" => ["O-", "A-"],
        "A+" => ["O-", "O+", "A-", "A+"],
        "B-" => ["O-", "B-"],
        "B+" => ["O-", "O+", "B-", "B+"],
        "AB-" => ["O-", "A-", "B-", "AB-"],
        "AB+" => All,
        _ => throw new ArgumentException($"Unknown blood group '{recipient}'.", nameof(recipient)),
    };
}
