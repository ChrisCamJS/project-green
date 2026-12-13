// src/components/RecipeDashboard/ImageStyleOptions.jsx

import React, { useState, useId, useRef, useEffect } from 'react';
import { DEFAULT_IMAGE_STYLE_OPTIONS } from '../../services/geminiApi';
import ThemedSelect from '../ThemedSelect';

const KITCHEN_COLOR_PRESETS = [
  { label: 'Default Neutral', value: '' },
  { label: 'Sage Green & Cream', value: 'Sage Green & Warm Cream' },
  { label: 'White & Marble', value: 'Crisp White & Carrera Marble' },
  { label: 'Navy & Brass', value: 'Navy Blue & Brushed Brass' },
  { label: 'Rustic Terracotta', value: 'Rustic Terracotta & Earth Tones' },
  { label: 'Moody Charcoal', value: 'Moody Charcoal & Matte Black' },
  { label: 'Farmhouse Yellow', value: 'Sunlit Farmhouse Yellow & White' },
  { label: 'Coastal Sky & Oak', value: 'Coastal Sky Blue & Light Oak' },
];

const SERVING_VESSEL_OPTIONS = [
  { label: 'Auto (Match Dish)', value: '' },
  { label: 'Wooden Plate / Board', value: 'a rustic wooden plate or serving board' },
  { label: 'Clear Glass Bowl', value: 'a clear glass bowl' },
  { label: 'Speckled Ceramic Bowl', value: 'a handmade speckled ceramic bowl' },
  { label: 'Matte Stoneware Plate', value: 'a matte stoneware dinner plate' },
  { label: 'White Porcelain Platter', value: 'a crisp white porcelain platter' },
  { label: 'Cast Iron Skillet / Dutch Oven', value: 'an enameled cast iron skillet or Dutch oven' },
  { label: 'Woven Basket / Parchment', value: 'a parchment-lined woven serving basket' },
  { label: 'Mason Jar / Tall Glass', value: 'a clear mason jar or tall serving glass' },
];

const SURFACE_OPTIONS = [
  { label: 'Rustic Butcher Block Counter (Default)', value: '' },
  { label: 'Polished White Marble Countertop', value: 'a polished white marble countertop' },
  { label: 'Weathered Farmhouse Wood Table', value: 'a weathered farmhouse wood table' },
  { label: 'Dark Slate Stone Surface', value: 'a textured dark slate stone counter' },
  { label: 'Linen-Draped Bistro Table', value: 'a natural linen-draped bistro table' },
  { label: 'Outdoor Garden Patio Table', value: 'an outdoor sunlit garden patio table' },
];

const LIGHTING_OPTIONS = [
  { label: 'Natural Morning Window Light (Default)', value: '' },
  { label: 'Warm Golden Hour Sunlight', value: 'Warm golden hour sunlight streaming across the kitchen' },
  { label: 'Bright & Airy Studio Lighting', value: 'Bright, crisp, airy editorial studio lighting' },
  { label: 'Cozy Moody Evening Lighting', value: 'Cozy, warm, moody evening kitchen lighting with gentle shadows' },
];

const CAMERA_ANGLE_OPTIONS = [
  { label: '45° Hero Dining Angle (Default)', value: '' },
  { label: 'Overhead Flat-Lay Shot', value: 'Overhead flat-lay top-down food photography view' },
  { label: 'Close-Up Macro Restaurant Plating', value: 'Tight close-up macro shot with shallow depth of field showing restaurant-style plating' },
];

const ImageStyleOptions = ({
  value = DEFAULT_IMAGE_STYLE_OPTIONS,
  onChange,
  disabled = false,
  defaultExpanded = false,
  compact = false,
}) => {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded);
  const [useCustomColor, setUseCustomColor] = useState(false);
  const uid = useId();
  const colorInputRef = useRef(null);
  const detailsTextareaRef = useRef(null);

  const current = {
    ...DEFAULT_IMAGE_STYLE_OPTIONS,
    ...(value || {}),
  };

  useEffect(() => {
    [colorInputRef.current, detailsTextareaRef.current].forEach((el) => {
      if (!el) return;
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    });
  }, [current.kitchenColorScheme, current.customDetails, isExpanded]);

  const activeCount = Object.values(current).filter((v) => Boolean(v && String(v).trim())).length;

  const updateField = (field, nextVal) => {
    if (typeof onChange === 'function') {
      onChange({
        ...current,
        [field]: nextVal,
      });
    }
  };

  const handleReset = () => {
    setUseCustomColor(false);
    if (typeof onChange === 'function') {
      onChange({ ...DEFAULT_IMAGE_STYLE_OPTIONS });
    }
  };

  const isPresetColor = KITCHEN_COLOR_PRESETS.some((p) => p.value === current.kitchenColorScheme);
  const showCustomColorInput = useCustomColor || (current.kitchenColorScheme !== '' && !isPresetColor);
  const selectedColorDropdownValue = showCustomColorInput ? '__custom__' : current.kitchenColorScheme;

  return (
    <div className={`image-style-studio ${compact ? 'compact' : ''} ${isExpanded ? 'expanded' : ''}`}>
      <div className="style-studio-bar">
        <button
          type="button"
          className="style-studio-toggle"
          onClick={() => setIsExpanded((prev) => !prev)}
          disabled={disabled}
          aria-expanded={isExpanded}
        >
          <span>Customize Photo (Optional)</span>
          {activeCount > 0 && (
            <span className="style-active-badge">
              {activeCount} {activeCount === 1 ? 'custom setting' : 'custom settings'}
            </span>
          )}
          <span className="style-toggle-chevron" aria-hidden="true">
            {isExpanded ? '▲' : '▼'}
          </span>
        </button>

        {activeCount > 0 && (
          <button
            type="button"
            className="style-reset-btn"
            onClick={handleReset}
            disabled={disabled}
          >
            Reset to Defaults
          </button>
        )}
      </div>

      <div
        className={`collapsible-drawer-shell ${isExpanded ? 'is-open' : ''}`}
        aria-hidden={!isExpanded}
      >
        <div className="collapsible-drawer-inner">
          <div className="style-studio-body">
          <div className="style-pair-grid">
            <div className="style-field-block">
              <label htmlFor={`${uid}-color-select`}>Kitchen Color</label>
              <ThemedSelect
                id={`${uid}-color-select`}
                className="style-select"
                value={selectedColorDropdownValue}
                aria-label="Kitchen Color"
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === '__custom__') {
                    setUseCustomColor(true);
                    if (isPresetColor) {
                      updateField('kitchenColorScheme', '');
                    }
                  } else {
                    setUseCustomColor(false);
                    updateField('kitchenColorScheme', val);
                  }
                }}
                disabled={disabled}
              >
                {KITCHEN_COLOR_PRESETS.map((preset) => (
                  <option key={preset.label} value={preset.value}>
                    {preset.label}
                  </option>
                ))}
                <option value="__custom__">Custom Palette...</option>
              </ThemedSelect>
            </div>

            <div className="style-field-block">
              <label htmlFor={`${uid}-vessel`}>Serving Dish</label>
              <ThemedSelect
                id={`${uid}-vessel`}
                className="style-select"
                value={current.servingVessel}
                aria-label="Serving Dish"
                onChange={(e) => updateField('servingVessel', e.target.value)}
                disabled={disabled}
              >
                {SERVING_VESSEL_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </ThemedSelect>
            </div>
          </div>

          {showCustomColorInput && (
            <div className="style-field-block">
              <label htmlFor={`${uid}-color`}>Custom Kitchen Palette</label>
              <textarea
                ref={colorInputRef}
                id={`${uid}-color`}
                rows={1}
                className="style-text-input"
                value={current.kitchenColorScheme}
                onChange={(e) => updateField('kitchenColorScheme', e.target.value)}
                placeholder="E.g., Emerald green cabinets with copper tiles..."
                disabled={disabled}
              />
            </div>
          )}

          <div className="style-grid">
            <div className="style-field-block">
              <label htmlFor={`${uid}-surface`}>Countertop / Surface</label>
              <ThemedSelect
                id={`${uid}-surface`}
                className="style-select"
                value={current.surfaceStyle}
                aria-label="Countertop / Surface"
                onChange={(e) => updateField('surfaceStyle', e.target.value)}
                disabled={disabled}
              >
                {SURFACE_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </ThemedSelect>
            </div>

            <div className="style-field-block">
              <label htmlFor={`${uid}-lighting`}>Lighting &amp; Atmosphere</label>
              <ThemedSelect
                id={`${uid}-lighting`}
                className="style-select"
                value={current.lightingStyle}
                aria-label="Lighting & Atmosphere"
                onChange={(e) => updateField('lightingStyle', e.target.value)}
                disabled={disabled}
              >
                {LIGHTING_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </ThemedSelect>
            </div>

            <div className="style-field-block">
              <label htmlFor={`${uid}-angle`}>Camera Angle</label>
              <ThemedSelect
                id={`${uid}-angle`}
                className="style-select"
                value={current.cameraAngle}
                aria-label="Camera Angle"
                onChange={(e) => updateField('cameraAngle', e.target.value)}
                disabled={disabled}
              >
                {CAMERA_ANGLE_OPTIONS.map((opt) => (
                  <option key={opt.label} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </ThemedSelect>
            </div>
          </div>

          <div className="style-field-block">
            <label htmlFor={`${uid}-details`}>Additional Photo Details (Optional)</label>
            <textarea
              ref={detailsTextareaRef}
              id={`${uid}-details`}
              className="style-textarea"
              rows={2}
              value={current.customDetails}
              onChange={(e) => updateField('customDetails', e.target.value)}
              placeholder="E.g., Fresh basil garnish, brushed brass silverware, folded linen napkin, steam rising, warm ceramic mugs in background..."
              disabled={disabled}
            />
          </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ImageStyleOptions;
