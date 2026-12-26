import React from 'react';
import './Legend.css';

const LEGEND_ITEMS = [
  { label: 'Expressway Ring', color: '#f59e0b', kind: 'line' },
  { label: 'City Boulevard', color: '#e2e8f0', kind: 'line' },
  { label: 'Scenic Avenue', color: '#d97757', kind: 'line' },
  { label: 'Parkland & Hills', color: '#3b8c52', kind: 'swatch' },
  { label: 'Coastal Bay', color: '#22a6b3', kind: 'swatch' },
  { label: 'District Blocks', color: '#c8a27a', kind: 'swatch' },
];

export const Legend: React.FC = () => (
  <aside className="legend" aria-label="Map legend">
    <h4 className="legend-title">CARTOGRAPHY</h4>
    <ul className="legend-list">
      {LEGEND_ITEMS.map(item => (
        <li key={item.label}>
          <span
            className={`legend-mark ${item.kind}`}
            style={{ backgroundColor: item.color }}
          />
          <span>{item.label}</span>
        </li>
      ))}
    </ul>
  </aside>
);
