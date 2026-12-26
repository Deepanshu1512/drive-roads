import React from 'react';
import { CarFront, Gauge, Moon, RotateCcw, Sun, Sunrise, X } from 'lucide-react';
import { CITY_PRESETS, type CarBrandSpec } from '../data/cars';
import type { GameSettings, PhysicsMode, TimeOfDay } from '../types/settings';
import './SettingsDrawer.css';

interface SettingsDrawerProps {
  open: boolean;
  onClose: () => void;
  brands: CarBrandSpec[];
  selectedBrand: CarBrandSpec;
  selectedColor: string;
  onSelectBrand: (brand: CarBrandSpec) => void;
  onSelectColor: (hex: string) => void;
  activeCityId: string;
  onSelectCity: (cityId: string) => void;
  settings: GameSettings;
  onUpdateSettings: (patch: Partial<GameSettings>) => void;
  onResetDefaults: () => void;
}

export const SettingsDrawer: React.FC<SettingsDrawerProps> = ({
  open,
  onClose,
  brands,
  selectedBrand,
  selectedColor,
  onSelectBrand,
  onSelectColor,
  activeCityId,
  onSelectCity,
  settings,
  onUpdateSettings,
  onResetDefaults,
}) => {
  if (!open) return null;

  return (
    <div className="settings-backdrop" onClick={onClose}>
      <aside
        className="settings-drawer"
        onClick={e => e.stopPropagation()}
        aria-label="Vehicle and Game Settings"
      >
        <div className="settings-header">
          <div>
            <h2>SETTINGS</h2>
            <span>VEHICLE · PHYSICS · WORLD</span>
          </div>
          <button
            type="button"
            className="settings-close"
            onClick={onClose}
            aria-label="Close settings"
          >
            <X size={18} />
          </button>
        </div>

        <div className="settings-scroll">
          {/* VEHICLE SELECTION */}
          <section className="settings-section">
            <div className="section-label">
              <CarFront size={13} /> VEHICLE ({brands.length} TYPES)
            </div>
            <div className="vehicle-grid">
              {brands.map(v => {
                const active = v.id === selectedBrand.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    className={`vehicle-card ${active ? 'active' : ''}`}
                    onClick={() => onSelectBrand(v)}
                  >
                    <div className="vehicle-card-top">
                      <span
                        className="vehicle-type-tag"
                        style={{ color: active ? '#10140d' : v.accentColor, backgroundColor: active ? '#d1fa61' : 'rgba(255,255,255,0.08)' }}
                      >
                        {v.vehicleType.toUpperCase()}
                      </span>
                      <span className="vehicle-mass">{v.massKg} kg</span>
                    </div>
                    <strong>{v.brand} {v.model}</strong>
                    <small>{v.horsepower} HP · {v.topSpeed} · {v.drivetrain}</small>
                  </button>
                );
              })}
            </div>

            {selectedBrand.paintable && (
              <div className="paint-row">
                <span>Exterior Paint</span>
                <div className="swatch-row">
                  {selectedBrand.swatches.map(sw => (
                    <button
                      key={sw.hex}
                      type="button"
                      className={`swatch-btn ${selectedColor === sw.hex ? 'active' : ''}`}
                      style={{ backgroundColor: sw.hex }}
                      title={sw.name}
                      onClick={() => onSelectColor(sw.hex)}
                    />
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* DRIVING PHYSICS */}
          <section className="settings-section">
            <div className="section-label">
              <Gauge size={13} /> DRIVING PHYSICS
            </div>
            <div className="segmented-row">
              {(['arcade', 'drift', 'realistic'] as PhysicsMode[]).map(mode => (
                <button
                  key={mode}
                  type="button"
                  className={settings.physicsMode === mode ? 'active' : ''}
                  onClick={() => onUpdateSettings({ physicsMode: mode })}
                >
                  {mode.toUpperCase()}
                </button>
              ))}
            </div>

            <label className="slider-row">
              <div>
                <span>Tire Grip</span>
                <strong>{settings.tireGrip.toFixed(2)}x</strong>
              </div>
              <input
                type="range"
                min={0.4}
                max={1.6}
                step={0.05}
                value={settings.tireGrip}
                onChange={e => onUpdateSettings({ tireGrip: parseFloat(e.target.value) })}
              />
            </label>

            <label className="slider-row">
              <div>
                <span>Steering Sensitivity</span>
                <strong>{settings.steerSensitivity.toFixed(2)}x</strong>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.5}
                step={0.05}
                value={settings.steerSensitivity}
                onChange={e => onUpdateSettings({ steerSensitivity: parseFloat(e.target.value) })}
              />
            </label>

            <label className="slider-row">
              <div>
                <span>Camera Distance</span>
                <strong>{settings.cameraDistance.toFixed(1)} m</strong>
              </div>
              <input
                type="range"
                min={6.5}
                max={16}
                step={0.5}
                value={settings.cameraDistance}
                onChange={e => onUpdateSettings({ cameraDistance: parseFloat(e.target.value) })}
              />
            </label>
          </section>

          {/* WORLD & ATMOSPHERE */}
          <section className="settings-section">
            <div className="section-label">
              <Sun size={13} /> LIGHTING & CITY
            </div>
            <div className="segmented-row">
              {([
                { id: 'day', icon: <Sun size={12} />, label: 'DAY' },
                { id: 'sunset', icon: <Sunrise size={12} />, label: 'SUNSET' },
                { id: 'night', icon: <Moon size={12} />, label: 'NIGHT' },
              ] as Array<{ id: TimeOfDay; icon: React.ReactNode; label: string }>).map(t => (
                <button
                  key={t.id}
                  type="button"
                  className={settings.timeOfDay === t.id ? 'active' : ''}
                  onClick={() => onUpdateSettings({ timeOfDay: t.id })}
                >
                  {t.icon} {t.label}
                </button>
              ))}
            </div>

            <div className="city-pills">
              {CITY_PRESETS.map(c => (
                <button
                  key={c.id}
                  type="button"
                  className={activeCityId === c.id ? 'active' : ''}
                  onClick={() => onSelectCity(c.id)}
                >
                  {c.country}
                </button>
              ))}
            </div>
          </section>

          {/* HUD & TOGGLES */}
          <section className="settings-section">
            <div className="section-label">HUD & EFFECTS</div>
            <div className="toggle-list">
              <label className="toggle-item">
                <span>Impact Camera Shake</span>
                <input
                  type="checkbox"
                  checked={settings.cameraShake}
                  onChange={e => onUpdateSettings({ cameraShake: e.target.checked })}
                />
              </label>
              <label className="toggle-item">
                <span>Show Minimap</span>
                <input
                  type="checkbox"
                  checked={settings.showMinimap}
                  onChange={e => onUpdateSettings({ showMinimap: e.target.checked })}
                />
              </label>
              <label className="toggle-item">
                <span>Show Speedometer</span>
                <input
                  type="checkbox"
                  checked={settings.showSpeedometer}
                  onChange={e => onUpdateSettings({ showSpeedometer: e.target.checked })}
                />
              </label>
            </div>
          </section>
        </div>

        <div className="settings-footer">
          <button type="button" className="reset-btn" onClick={onResetDefaults}>
            <RotateCcw size={13} /> Reset Defaults
          </button>
          <button type="button" className="done-btn" onClick={onClose}>
            Done
          </button>
        </div>
      </aside>
    </div>
  );
};
