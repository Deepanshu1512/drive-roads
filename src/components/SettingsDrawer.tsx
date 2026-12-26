import React from 'react';
import {
  Camera,
  CarFront,
  CloudRain,
  CloudSnow,
  Gauge,
  Moon,
  RotateCcw,
  Sun,
  Sunrise,
  Trophy,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import { CITY_PRESETS, type CarBrandSpec } from '../data/cars';
import {
  ACHIEVEMENTS,
  type CameraView,
  type GameSettings,
  type PhysicsMode,
  type PlayerProfile,
  type TimeOfDay,
} from '../types/gameState';
import type { WeatherMode } from '../three/weather3D';
import { GRAPHICS_PROFILES, type GraphicsQuality } from '../three/graphicsQuality';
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
  profile: PlayerProfile;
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
  profile,
  onResetDefaults,
}) => {
  if (!open) return null;
  const level = Math.floor(profile.xp / 250) + 1;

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
            <span>LVL {level} · ${profile.credits.toLocaleString()} · {profile.totalDistanceKm.toFixed(1)} KM</span>
          </div>
          <button type="button" className="settings-close" onClick={onClose} aria-label="Close settings">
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
                        style={{
                          color: active ? '#10140d' : v.accentColor,
                          backgroundColor: active ? '#d1fa61' : 'rgba(255,255,255,0.08)',
                        }}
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
              <div><span>Tire Grip</span><strong>{settings.tireGrip.toFixed(2)}x</strong></div>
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
              <div><span>Steering Sensitivity</span><strong>{settings.steerSensitivity.toFixed(2)}x</strong></div>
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
              <div><span>Traffic AI Density</span><strong>{Math.round(settings.trafficDensity * 100)}%</strong></div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={settings.trafficDensity}
                onChange={e => onUpdateSettings({ trafficDensity: parseFloat(e.target.value) })}
              />
            </label>
          </section>

          {/* WEATHER & LIGHTING */}
          <section className="settings-section">
            <div className="section-label">
              <CloudRain size={13} /> GRAPHICS, WEATHER & LIGHTING
            </div>
            <div className="segmented-row" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
              {(['low', 'medium', 'high', 'ultra'] as GraphicsQuality[]).map(q => (
                <button
                  key={q}
                  type="button"
                  className={settings.graphicsQuality === q ? 'active' : ''}
                  onClick={() => onUpdateSettings({ graphicsQuality: q })}
                >
                  {GRAPHICS_PROFILES[q].label}
                </button>
              ))}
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
            <div className="segmented-row" style={{ gridTemplateColumns: 'repeat(4, 1fr)' }}>
              {([
                { id: 'clear', icon: <Sun size={11} />, label: 'CLR' },
                { id: 'rain', icon: <CloudRain size={11} />, label: 'RAIN' },
                { id: 'fog', icon: <Wind size={11} />, label: 'FOG' },
                { id: 'snow', icon: <CloudSnow size={11} />, label: 'SNOW' },
              ] as Array<{ id: WeatherMode; icon: React.ReactNode; label: string }>).map(w => (
                <button
                  key={w.id}
                  type="button"
                  className={settings.weather === w.id ? 'active' : ''}
                  onClick={() => onUpdateSettings({ weather: w.id })}
                >
                  {w.icon} {w.label}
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

          {/* CAMERA & AUDIO */}
          <section className="settings-section">
            <div className="section-label">
              <Camera size={13} /> CAMERA & AUDIO
            </div>
            <div className="segmented-row" style={{ gridTemplateColumns: 'repeat(5, 1fr)' }}>
              {(['chase', 'close', 'hood', 'roof', 'cinematic'] as CameraView[]).map(v => (
                <button
                  key={v}
                  type="button"
                  className={settings.cameraView === v ? 'active' : ''}
                  onClick={() => onUpdateSettings({ cameraView: v })}
                >
                  {v === 'cinematic' ? 'CINE' : v.toUpperCase()}
                </button>
              ))}
            </div>
            <label className="slider-row">
              <div><span>Camera Distance</span><strong>{settings.cameraDistance.toFixed(1)} m</strong></div>
              <input
                type="range"
                min={6.5}
                max={16}
                step={0.5}
                value={settings.cameraDistance}
                onChange={e => onUpdateSettings({ cameraDistance: parseFloat(e.target.value) })}
              />
            </label>
            <div className="toggle-list">
              <label className="toggle-item">
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  {settings.audioEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                  Engine & Drift Audio
                </span>
                <input
                  type="checkbox"
                  checked={settings.audioEnabled}
                  onChange={e => onUpdateSettings({ audioEnabled: e.target.checked })}
                />
              </label>
              <label className="toggle-item">
                <span>Manual Transmission (Q/E)</span>
                <input
                  type="checkbox"
                  checked={settings.manualTransmission}
                  onChange={e => onUpdateSettings({ manualTransmission: e.target.checked })}
                />
              </label>
              <label className="toggle-item">
                <span>ABS Braking Assist</span>
                <input
                  type="checkbox"
                  checked={settings.absEnabled}
                  onChange={e => onUpdateSettings({ absEnabled: e.target.checked })}
                />
              </label>
              <label className="toggle-item">
                <span>Headlights (L)</span>
                <input
                  type="checkbox"
                  checked={settings.headlightsOn}
                  onChange={e => onUpdateSettings({ headlightsOn: e.target.checked })}
                />
              </label>
              <label className="toggle-item">
                <span>Fuel Consumption</span>
                <input
                  type="checkbox"
                  checked={settings.fuelEnabled}
                  onChange={e => onUpdateSettings({ fuelEnabled: e.target.checked })}
                />
              </label>
              <label className="toggle-item">
                <span>Impact Damage</span>
                <input
                  type="checkbox"
                  checked={settings.damageEnabled}
                  onChange={e => onUpdateSettings({ damageEnabled: e.target.checked })}
                />
              </label>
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

          {/* ACHIEVEMENTS */}
          <section className="settings-section">
            <div className="section-label">
              <Trophy size={13} /> ACHIEVEMENTS ({profile.unlockedAchievements.length}/{ACHIEVEMENTS.length})
            </div>
            <div className="vehicle-grid">
              {ACHIEVEMENTS.map(a => {
                const done = profile.unlockedAchievements.includes(a.id);
                return (
                  <div
                    key={a.id}
                    className={`vehicle-card ${done ? 'active' : ''}`}
                    style={{ opacity: done ? 1 : 0.6 }}
                  >
                    <strong>{done ? '✓ ' : ''}{a.title}</strong>
                    <small>{a.desc} · +{a.xp} XP</small>
                  </div>
                );
              })}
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
