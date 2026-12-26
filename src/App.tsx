import React, { useState } from 'react';
import { CAR_BRANDS, type CarBrandSpec } from './data/cars';
import { HeaderOverlay, type ViewMode } from './components/HeaderOverlay';
import { FloatingControls } from './components/FloatingControls';
import { Scene3D } from './components/Scene3D';
import { MapOverlay } from './components/MapOverlay';
import { ScaleIndicator } from './components/ScaleIndicator';
import { Legend } from './components/Legend';
import { BrandDock } from './components/BrandDock';
import './App.css';

const App: React.FC = () => {
  const [selectedBrand, setSelectedBrand] = useState<CarBrandSpec>(CAR_BRANDS[0]);
  const [selectedColor, setSelectedColor] = useState<string>(CAR_BRANDS[0].defaultColor);
  const [viewMode, setViewMode] = useState<ViewMode>('map');
  const [isSunset, setIsSunset] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(13.0);
  const [cameraCommand, setCameraCommand] = useState<{
    type: 'zoomIn' | 'zoomOut' | 'recenter';
    seq: number;
  } | null>(null);

  const handleSelectBrand = (brand: CarBrandSpec) => {
    setSelectedBrand(brand);
    setSelectedColor(brand.defaultColor);
  };

  const triggerCamera = (type: 'zoomIn' | 'zoomOut' | 'recenter') => {
    setCameraCommand(prev => ({ type, seq: (prev?.seq ?? 0) + 1 }));
  };

  return (
    <div className="app-root">
      <HeaderOverlay viewMode={viewMode} onChangeViewMode={setViewMode} />
      <main className="map-area">
        <Scene3D
          brands={CAR_BRANDS}
          selectedBrand={selectedBrand}
          selectedColor={selectedColor}
          viewMode={viewMode}
          isSunset={isSunset}
          isPaused={isPaused}
          cameraCommand={cameraCommand}
          onZoomLevelChange={setZoomLevel}
        />
        <FloatingControls
          onZoomIn={() => triggerCamera('zoomIn')}
          onZoomOut={() => triggerCamera('zoomOut')}
          onRecenter={() => triggerCamera('recenter')}
          isSunset={isSunset}
          onToggleLighting={() => setIsSunset(prev => !prev)}
          isPaused={isPaused}
          onTogglePause={() => setIsPaused(prev => !prev)}
        />
        <Legend />
        <MapOverlay
          locationName={`${selectedBrand.brand} Circuit · ${selectedBrand.country}`}
          lat={51.505}
          lng={-0.09}
          zoom={zoomLevel}
        />
        <ScaleIndicator zoom={zoomLevel} />
        <BrandDock
          brands={CAR_BRANDS}
          selectedId={selectedBrand.id}
          selectedColor={selectedColor}
          onSelectBrand={handleSelectBrand}
          onSelectColor={setSelectedColor}
        />
      </main>
    </div>
  );
};

export default App;
