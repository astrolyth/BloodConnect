namespace BloodConnect.Api.Domain;

public readonly record struct GeoBox(double MinLat, double MaxLat, double MinLng, double MaxLng);

public static class Geo
{
    const double EarthRadiusKm = 6371;
    const double KmPerDegree = 111.32;

    /// <summary>Great-circle (haversine) distance in kilometres.</summary>
    public static double DistanceKm(double lat1, double lng1, double lat2, double lng2)
    {
        static double Rad(double deg) => deg * Math.PI / 180;
        var dLat = Rad(lat2 - lat1);
        var dLng = Rad(lng2 - lng1);
        var a = Math.Pow(Math.Sin(dLat / 2), 2) + Math.Cos(Rad(lat1)) * Math.Cos(Rad(lat2)) * Math.Pow(Math.Sin(dLng / 2), 2);
        return EarthRadiusKm * 2 * Math.Atan2(Math.Sqrt(a), Math.Sqrt(1 - a));
    }

    /// <summary>A lat/lng rectangle containing the circle, so SQL can prefilter on indexed columns before the exact distance check.</summary>
    // shortcut: ignores the antimeridian (±180° longitude); switch to the SQL geography type if donors span it.
    public static GeoBox Box(double lat, double lng, double radiusKm)
    {
        var dLat = radiusKm / KmPerDegree;
        var dLng = radiusKm / (KmPerDegree * Math.Max(Math.Cos(lat * Math.PI / 180), 0.01));
        return new(lat - dLat, lat + dLat, lng - dLng, lng + dLng);
    }
}
