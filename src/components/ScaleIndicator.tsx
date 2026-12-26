import React from 'react';
import './ScaleIndicator.css';

interface ScaleIndicatorProps {
  zoom: number;
}

export const ScaleIndicator: React.FC<ScaleIndicatorProps> = ({ zoom }) => {
  const distanceMeters = Math.max(50, Math.round(1200 / Math.pow(1.22, zoom - 10)));
  const label =
    distanceMeters >= 1000
      ? `${(distanceMeters / 1000).toFixed(1)} km`
      : `${distanceMeters} m`;

  return (
    <div className="scale-indicator" aria-label={`Map scale ${label}`}>
      <div className="scale-bar">
        <span className="scale-tick" />
        <span className="scale-line" />
        <span className="scale-tick" />
      </div>
      <span className="scale-label">{label}</span>
    </div>
  );
};
