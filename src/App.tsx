import React, { useState } from 'react';
import { CAR_BRANDS, type CarBrandSpec } from './data/cars';
import { HeaderOverlay, type ViewMode } from './components/HeaderOverlay';
import { DrivingGame, type MapStyle } from './components/DrivingGame';
import { BrandDock } from './components/BrandDock';
import './App.css';

const App: React.FC = () => {
  const [selectedBrand, setSelectedBrand] = useState<CarBrandSpec>(CAR_BRANDS[0]);
  const [selectedColor, setSelectedColor] = useState<string>(CAR_BRANDS[0].defaultColor);
  const [viewMode, setViewMode] = useState<ViewMode>('explore');
  const [mapStyle, setMapStyle] = useState<MapStyle>('osm');

  const handleSelectBrand = (brand: CarBrandSpec) => {
    setSelectedBrand(brand);
    setSelectedColor(brand.defaultColor);
  };

  return (
    <div className="app-root">
      <HeaderOverlay viewMode={viewMode} onChangeViewMode={setViewMode} />
      <main className="map-area">
        <DrivingGame
          selectedBrand={selectedBrand}
          selectedColor={selectedColor}
          viewMode={viewMode}
          mapStyle={mapStyle}
          onChangeMapStyle={setMapStyle}
        />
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
