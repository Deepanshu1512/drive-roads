import React from 'react';
import type { CarBrandSpec } from '../data/cars';
import './BrandDock.css';

interface BrandDockProps {
  brands: CarBrandSpec[];
  selectedId: string;
  selectedColor: string;
  onSelectBrand: (brand: CarBrandSpec) => void;
  onSelectColor: (hex: string) => void;
}

export const BrandDock: React.FC<BrandDockProps> = ({
  brands,
  selectedId,
  selectedColor,
  onSelectBrand,
  onSelectColor,
}) => {
  const active = brands.find(b => b.id === selectedId) ?? brands[0];

  return (
    <section className="brand-dock" aria-label="3D Car Brand Selector">
      <div className="brand-dock-meta">
        <div className="brand-active-info">
          <span
            className="brand-dot"
            style={{ backgroundColor: selectedColor }}
          />
          <strong>{active.brand}</strong>
          <span className="brand-model">{active.model}</span>
          <span className="brand-specs">
            {active.horsepower} HP · {active.zeroToHundred} · {active.drivetrain} · {active.topSpeed}
          </span>
        </div>
        {active.paintable && (
          <div className="swatch-row" aria-label="Paint colors">
            {active.swatches.map(sw => (
              <button
                key={sw.hex}
                type="button"
                className={`swatch-btn ${selectedColor === sw.hex ? 'active' : ''}`}
                style={{ backgroundColor: sw.hex }}
                title={sw.name}
                aria-label={`Paint color ${sw.name}`}
                onClick={() => onSelectColor(sw.hex)}
              />
            ))}
          </div>
        )}
      </div>

      <div className="brand-strip" role="tablist" aria-label="Car brands">
        {brands.map(car => {
          const isActive = car.id === selectedId;
          return (
            <button
              key={car.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`brand-chip ${isActive ? 'active' : ''}`}
              onClick={() => onSelectBrand(car)}
            >
              <span
                className="chip-accent"
                style={{ backgroundColor: car.accentColor }}
              />
              <span className="chip-name">{car.brand}</span>
              <span className="chip-model">{car.model}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
