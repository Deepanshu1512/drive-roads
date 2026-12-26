import React from 'react';
import { Moon, Pause, Play, Sun, Target, ZoomIn, ZoomOut } from 'lucide-react';
import './FloatingControls.css';

interface FloatingControlsProps {
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRecenter: () => void;
  isSunset: boolean;
  onToggleLighting: () => void;
  isPaused: boolean;
  onTogglePause: () => void;
}

export const FloatingControls: React.FC<FloatingControlsProps> = ({
  onZoomIn,
  onZoomOut,
  onRecenter,
  isSunset,
  onToggleLighting,
  isPaused,
  onTogglePause,
}) => (
  <div className="floating-controls" aria-label="Map controls">
    <button type="button" className="control-btn" onClick={onZoomIn} title="Zoom in" aria-label="Zoom in">
      <ZoomIn size={16} />
    </button>
    <button type="button" className="control-btn" onClick={onZoomOut} title="Zoom out" aria-label="Zoom out">
      <ZoomOut size={16} />
    </button>
    <button type="button" className="control-btn" onClick={onRecenter} title="Reset camera" aria-label="Reset camera">
      <Target size={16} />
    </button>
    <div className="control-divider" />
    <button
      type="button"
      className="control-btn"
      onClick={onToggleLighting}
      title={isSunset ? 'Switch to daylight' : 'Switch to sunset'}
      aria-label={isSunset ? 'Switch to daylight' : 'Switch to sunset'}
    >
      {isSunset ? <Sun size={16} /> : <Moon size={16} />}
    </button>
    <button
      type="button"
      className="control-btn"
      onClick={onTogglePause}
      title={isPaused ? 'Resume traffic' : 'Pause traffic'}
      aria-label={isPaused ? 'Resume traffic' : 'Pause traffic'}
    >
      {isPaused ? <Play size={16} /> : <Pause size={16} />}
    </button>
  </div>
);
