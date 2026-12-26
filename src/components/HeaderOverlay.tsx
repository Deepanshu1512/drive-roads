import React from 'react';
import { CarFront, Compass, Map } from 'lucide-react';
import './HeaderOverlay.css';

export type ViewMode = 'map' | 'garage';

interface HeaderOverlayProps {
  viewMode: ViewMode;
  onChangeViewMode: (mode: ViewMode) => void;
}

export const HeaderOverlay: React.FC<HeaderOverlayProps> = ({
  viewMode,
  onChangeViewMode,
}) => (
  <header className="header-overlay">
    <div className="header-brand">
      <Compass size={22} className="logo-icon" />
      <div className="header-brand-text">
        <span className="wordmark">DRIVES ROAD</span>
        <span className="wordmark-sub">3D AUTOMOTIVE CARTOGRAPHY</span>
      </div>
    </div>
    <nav className="header-mode-switch" aria-label="View mode">
      <button
        type="button"
        className={`header-mode-btn ${viewMode === 'map' ? 'active' : ''}`}
        onClick={() => onChangeViewMode('map')}
      >
        <Map size={13} />
        3D MAP
      </button>
      <button
        type="button"
        className={`header-mode-btn ${viewMode === 'garage' ? 'active' : ''}`}
        onClick={() => onChangeViewMode('garage')}
      >
        <CarFront size={13} />
        CAR FOCUS
      </button>
    </nav>
  </header>
);
