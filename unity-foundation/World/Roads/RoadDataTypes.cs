using System;
using DriveRoads.World.GeographicCoordinates;

namespace DriveRoads.World.Roads
{
    public enum RoadClass
    {
        Motorway,
        Expressway,
        Primary,
        Secondary,
        Residential,
        Rural,
        DirtTrack,
        MountainPass,
        Bridge,
        Tunnel
    }

    public enum RoadRegionStyle
    {
        Default,
        India,
        Europe,
        NorthAmerica,
        EastAsia,
        Africa,
        Alpine
    }

    [Serializable]
    public sealed class RoadSegmentData
    {
        public string OsmId;
        public RoadClass Class;
        public RoadRegionStyle RegionStyle;
        public GeoCoord[] Points;
        public int LaneCount = 2;
        public float WidthMeters = 7.0f;
        public float ShoulderMeters = 1.2f;
        public bool HasSidewalk;
        public bool HasGuardrail;
        public bool IsOneWay;
        public bool IsBridge;
        public bool IsTunnel;
        public int SpeedLimitKmh = 60;
        public string Surface = "asphalt";
    }
}
