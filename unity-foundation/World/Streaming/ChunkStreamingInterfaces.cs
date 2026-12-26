using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using DriveRoads.World.GeographicCoordinates;

namespace DriveRoads.World.Streaming
{
    public enum ChunkLodTier
    {
        Unloaded = 0,
        Low = 1,
        Medium = 2,
        High = 3
    }

    [Serializable]
    public readonly struct ChunkId : IEquatable<ChunkId>
    {
        public readonly int X;
        public readonly int Y;
        public readonly int Zoom;

        public ChunkId(int x, int y, int zoom)
        {
            X = x;
            Y = y;
            Zoom = zoom;
        }

        public bool Equals(ChunkId other) => X == other.X && Y == other.Y && Zoom == other.Zoom;
        public override bool Equals(object obj) => obj is ChunkId other && Equals(other);
        public override int GetHashCode() => HashCode.Combine(X, Y, Zoom);
        public override string ToString() => $"z{Zoom}/{X}/{Y}";
    }

    public readonly struct ChunkBounds
    {
        public readonly GeoCoord SouthWest;
        public readonly GeoCoord NorthEast;

        public ChunkBounds(GeoCoord sw, GeoCoord ne)
        {
            SouthWest = sw;
            NorthEast = ne;
        }
    }

    public interface IElevationProvider
    {
        Task<float[,]> LoadHeightmapAsync(ChunkId id, ChunkBounds bounds, int resolution, CancellationToken ct);
    }

    public interface IRoadDataProvider
    {
        Task<IReadOnlyList<Roads.RoadSegmentData>> LoadRoadsAsync(ChunkId id, ChunkBounds bounds, CancellationToken ct);
    }

    public interface IBuildingDataProvider
    {
        Task<IReadOnlyList<BuildingFootprintData>> LoadBuildingsAsync(ChunkId id, ChunkBounds bounds, CancellationToken ct);
    }

    public interface ILandCoverProvider
    {
        Task<byte[,]> LoadLandCoverMaskAsync(ChunkId id, ChunkBounds bounds, int resolution, CancellationToken ct);
    }

    public readonly struct BuildingFootprintData
    {
        public readonly string Id;
        public readonly GeoCoord[] Ring;
        public readonly float HeightMeters;
        public readonly string RegionCode;

        public BuildingFootprintData(string id, GeoCoord[] ring, float heightMeters, string regionCode)
        {
            Id = id;
            Ring = ring;
            HeightMeters = heightMeters;
            RegionCode = regionCode;
        }
    }
}
