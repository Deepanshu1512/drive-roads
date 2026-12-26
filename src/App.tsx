import React, { useState } from 'react';
import { CAR_BRANDS, CITY_PRESETS, type CarBrandSpec } from './data/cars';
import { HeaderOverlay, type ViewMode } from './components/HeaderOverlay';
import { DrivingGame, type MapStyle } from './components/DrivingGame';
import { CityDrive3D } from './components/CityDrive3D';
import { BrandDock } from './components/BrandDock';
import './App.css';

const App: React.FC = () => {
  const [selectedBrand, setSelectedBrand] = useState<CarBrandSpec>(CAR_BRANDS[0]);
  const [selectedColor, setSelectedColor] = useState<string>(CAR_BRANDS[0].defaultColor);
  const [viewMode, setViewMode] = useState<ViewMode>('map');
  const [mapStyle, setMapStyle] = useState<MapStyle>('osm');
  const [activeCityId, setActiveCityId] = useState<string>(CITY_PRESETS[0].id);

  const handleSelectBrand = (brand: CarBrandSpec) => {
    setSelectedBrand(brand);
    setSelectedColor(brand.defaultColor);
  };

  return (
    <div className="app-root">
      <HeaderOverlay viewMode={viewMode} onChangeViewMode={setViewMode} />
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
            onSelectCity={setActiveCityId}
          />
        )}
        {viewMode !== 'explore' && (
          <BrandDock
            brands={CAR_BRANDS}
            selectedId={selectedBrand.id}
            selectedColor={selectedColor}
            onSelectBrand={handleSelectBrand}
            onSelectColor={setSelectedColor}
          />
        )}
      </main>
    </div>
  );
};

export default App;
