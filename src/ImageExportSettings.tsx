import { ChevronDown } from 'lucide-react';
import { imageLayoutError, type ImageLayoutOptions, type ImageQuality, type Paper } from './image-layout';
import type { Copy } from './locale';

interface Props {
  text: Copy;
  layout: ImageLayoutOptions;
  quality: ImageQuality;
  showQuality: boolean;
  onLayoutChange: (options: ImageLayoutOptions) => void;
  onQualityChange: (quality: ImageQuality) => void;
}

export function ImageExportSettings({ text, layout, quality, showQuality, onLayoutChange, onQualityChange }: Props) {
  const error = imageLayoutError(layout);
  return (
    <div className="image-export-settings">
      {showQuality && <label className="field">{text.imageQuality}
        <span className="select-field">
          <select value={quality} onChange={(event) => onQualityChange(event.target.value as ImageQuality)}>
            <option value="full">{text.fullResolution}</option>
            <option value="balanced">{text.balancedQuality}</option>
            <option value="small">{text.smallQuality}</option>
          </select>
          <ChevronDown size={16} />
        </span>
      </label>}
      <label className="field">{text.paper}
        <span className="select-field">
          <select value={layout.paper} onChange={(event) => onLayoutChange({ ...layout, paper: event.target.value as Paper })}>
            <option value="original">{text.originalSize}</option>
            <option value="a4">A4</option>
            <option value="a3">A3</option>
            <option value="letter">Letter</option>
            <option value="legal">Legal</option>
            <option value="custom">{text.customPaper}</option>
          </select>
          <ChevronDown size={16} />
        </span>
      </label>
      {layout.paper !== 'original' && (
        <>
          {layout.paper === 'custom' && (
            <div className="image-settings-row">
              <label className="field">{text.paperWidth}
                <input type="number" min={25} max={1000} step="any" value={layout.widthMm}
                  onChange={(event) => onLayoutChange({ ...layout, widthMm: event.target.value === '' ? '' : event.target.valueAsNumber })} />
              </label>
              <label className="field">{text.paperHeight}
                <input type="number" min={25} max={1000} step="any" value={layout.heightMm}
                  onChange={(event) => onLayoutChange({ ...layout, heightMm: event.target.value === '' ? '' : event.target.valueAsNumber })} />
              </label>
            </div>
          )}
          <div className="image-settings-row">
            <label className="field">{text.pageOrientation}
              <span className="select-field">
                <select value={layout.orientation} onChange={(event) => onLayoutChange({ ...layout, orientation: event.target.value as ImageLayoutOptions['orientation'] })}>
                  <option value="portrait">{text.portrait}</option>
                  <option value="landscape">{text.landscape}</option>
                </select>
                <ChevronDown size={16} />
              </span>
            </label>
            <label className="field">{text.paperMargin}
              <input type="number" min={0} step="any" value={layout.marginMm}
                onChange={(event) => onLayoutChange({ ...layout, marginMm: event.target.value === '' ? '' : event.target.valueAsNumber })} />
            </label>
          </div>
          <label className="field">{text.imageFit}
            <span className="select-field">
              <select value={layout.fit} onChange={(event) => onLayoutChange({ ...layout, fit: event.target.value as ImageLayoutOptions['fit'] })}>
                <option value="contain">{text.fitInside}</option>
                <option value="cover">{text.fillArea}</option>
              </select>
              <ChevronDown size={16} />
            </span>
          </label>
        </>
      )}
      <p className="image-settings-hint">{error ? text.errors[error] : text.layoutHint}</p>
    </div>
  );
}
