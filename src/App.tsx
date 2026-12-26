import React, { useEffect, useState } from 'react';
import { CAR_BRANDS, CITY_PRESETS, type CarBrandSpec } from './data/cars';
import {
  DEFAULT_SETTINGS,
  loadSavedState,
  saveGameState,
  type GameSettings,
  type PlayerProfile,
} from './types/gameState';
import { HeaderOverlay, type ViewMode } from './components/HeaderOverlay';
import { DrivingGame, type MapStyle } from './components/DrivingGame';
import { CityDrive3D } from './components/CityDrive3D';
import { SettingsDrawer } from './components/SettingsDrawer';
import './App.css';

const App: React.FC = () => {
  const initial = loadSavedState();
  const [selectedBrand, setSelectedBrand] = useState<CarBrandSpec>(CAR_BRANDS[0]);
  const [selectedColor, setSelectedColor] = useState<string>(CAR_BRANDS[0].defaultColor);
  const [viewMode, setViewMode] = useState<ViewMode>('map');
  const [mapStyle, setMapStyle] = useState<MapStyle>('osm');
  const [activeCityId, setActiveCityId] = useState<string>(CITY_PRESETS[0].id);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<GameSettings>(initial.settings);
  const [profile, setProfile] = useState<PlayerProfile>(initial.profile);

  useEffect(() => {
    saveGameState(profile, settings);
  }, [profile, settings]);

  const handleSelectBrand = (brand: CarBrandSpec) => {
    setSelectedBrand(brand);
    setSelectedColor(brand.defaultColor);
  };

  const handleUpdateSettings = (patch: Partial<GameSettings>) => {
    setSettings(prev => ({ ...prev, ...patch }));
  };

  return (
    <div className="app-root">
      <HeaderOverlay
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      <main className="map-area">
        {viewMode === 'explore' ? (
          <DrivingGame
            selectedBrand={selectedBrand}
            selectedColor={selectedColor}
            viewMode="explore"
            mapStyle={mapStyle}
            onChangeMapStyle={setMapStyle}
          />
        ) : (
          <CityDrive3D
            selectedBrand={selectedBrand}
            selectedColor={selectedColor}
            viewMode={viewMode}
            activeCityId={activeCityId}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            profile={profile}
            onUpdateProfile={setProfile}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        )}
      </main>
      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        brands={CAR_BRANDS}
        selectedBrand={selectedBrand}
        selectedColor={selectedColor}
        onSelectBrand={handleSelectBrand}
        onSelectColor={setSelectedColor}
        activeCityId={activeCityId}
        onSelectCity={setActiveCityId}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        profile={profile}
        onResetDefaults={() => setSettings(DEFAULT_SETTINGS)}
      />
    </div>
  );
};

export default App;
