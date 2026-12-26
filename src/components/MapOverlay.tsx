import React from 'react';
import './MapOverlay.css';

interface MapOverlayProps {
  locationName: string;
  lat: number;
  lng: number;
  zoom: number;
}

export const MapOverlay: React.FC<MapOverlayProps> = ({
  locationName,
  lat,
  lng,
  zoom,
}) => (
  <div className="map-overlay-hud">
    <div className="coord-strip">
      <span className="coord-location">{locationName}</span>
      <div className="coord-values">
        <span>{lat.toFixed(4)}° N</span>
        <span className="coord-sep">/</span>
        <span>{Math.abs(lng).toFixed(4)}° {lng >= 0 ? 'E' : 'W'}</span>
        <span className="coord-sep">·</span>
        <span>Z{zoom.toFixed(1)}</span>
      </div>
    </div>
  </div>
);
