using System;
using UnityEngine;

namespace DriveRoads.World.GeographicCoordinates
{
    /// <summary>
    /// Double-precision WGS84 geographic coordinate.
    /// Single source of truth for Earth-scale positioning (never store global positions in float).
    /// </summary>
    [Serializable]
    public readonly struct GeoCoord : IEquatable<GeoCoord>
    {
        public const double EarthRadiusMeters = 6378137.0;
        public const double MetersPerDegLat = 111319.49079327357;

        public readonly double Latitude;
        public readonly double Longitude;
        public readonly double Elevation;

        public GeoCoord(double latitude, double longitude, double elevation = 0.0)
        {
            Latitude = Math.Max(-89.999999, Math.Min(89.999999, latitude));
            Longitude = ((longitude + 180.0) % 360.0 + 360.0) % 360.0 - 180.0;
            Elevation = elevation;
        }

        public static double MetersPerDegLon(double latitudeDeg)
        {
            return MetersPerDegLat * Math.Max(0.01, Math.Cos(latitudeDeg * Math.PI / 180.0));
        }

        /// <summary>
        /// Converts this GeoCoord into Unity local meters relative to a Floating Origin anchor.
        /// Unity +X = East, +Y = Up, +Z = North.
        /// </summary>
        public Vector3 ToLocalPosition(in GeoCoord origin)
        {
            double dLat = Latitude - origin.Latitude;
            double dLon = Longitude - origin.Longitude;
            double dAlt = Elevation - origin.Elevation;

            float x = (float)(dLon * MetersPerDegLon(origin.Latitude));
            float y = (float)dAlt;
            float z = (float)(dLat * MetersPerDegLat);
            return new Vector3(x, y, z);
        }

        /// <summary>
        /// Converts a Unity local offset back into double-precision WGS84 coordinates.
        /// </summary>
        public static GeoCoord FromLocalPosition(in GeoCoord origin, Vector3 localPos)
        {
            double lat = origin.Latitude + (localPos.z / MetersPerDegLat);
            double lon = origin.Longitude + (localPos.x / MetersPerDegLon(origin.Latitude));
            double alt = origin.Elevation + localPos.y;
            return new GeoCoord(lat, lon, alt);
        }

        public bool Equals(GeoCoord other) =>
            Latitude.Equals(other.Latitude) &&
            Longitude.Equals(other.Longitude) &&
            Elevation.Equals(other.Elevation);

        public override bool Equals(object obj) => obj is GeoCoord other && Equals(other);
        public override int GetHashCode() => HashCode.Combine(Latitude, Longitude, Elevation);
        public override string ToString() => $"{Latitude:F6}, {Longitude:F6} ({Elevation:F1}m)";
    }

    /// <summary>
    /// Re-centers the Unity scene origin whenever the player moves beyond ThresholdMeters,
    /// eliminating single-precision floating-point jitter across the entire Earth.
    /// </summary>
    public sealed class FloatingOrigin : MonoBehaviour
    {
        [SerializeField] private float thresholdMeters = 1000f;
        [SerializeField] private Transform trackedTarget;

        public GeoCoord CurrentOrigin { get; private set; }
        public event Action<Vector3> OnOriginShifted;

        public void Initialize(GeoCoord startOrigin, Transform target)
        {
            CurrentOrigin = startOrigin;
            trackedTarget = target;
        }

        private void LateUpdate()
        {
            if (trackedTarget == null) return;

            Vector3 p = trackedTarget.position;
            if ((p.x * p.x + p.z * p.z) < (thresholdMeters * thresholdMeters))
                return;

            Vector3 shift = new Vector3(p.x, 0f, p.z);
            CurrentOrigin = GeoCoord.FromLocalPosition(CurrentOrigin, shift);
            OnOriginShifted?.Invoke(shift);
        }
    }
}
