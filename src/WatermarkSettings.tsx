import { ChevronDown } from 'lucide-react';
import type { Copy } from './locale';
import { watermarkPositions, type WatermarkOptions, type WatermarkPosition } from './watermark';

interface Props {
  text: Copy;
  options: WatermarkOptions;
  imageName?: string;
  onChange: (options: WatermarkOptions) => void;
  onImage: (file: File) => void;
  onRemoveImage: () => void;
}

export function WatermarkSettings({ text, options, imageName, onChange, onImage, onRemoveImage }: Props) {
  return (
    <div className="image-export-settings">
      <label className="check-label">
        <input type="checkbox" checked={options.enabled}
          onChange={(event) => onChange({ ...options, enabled: event.target.checked })} />
        {text.addWatermark}
      </label>
      {options.enabled && <>
        <label className="field">{text.watermarkType}
          <span className="select-field">
            <select value={options.kind} onChange={(event) => onChange({ ...options, kind: event.target.value as WatermarkOptions['kind'] })}>
              <option value="text">{text.watermarkTextOption}</option>
              <option value="image">{text.watermarkImageOption}</option>
            </select>
            <ChevronDown size={16} />
          </span>
        </label>
        {options.kind === 'text' ? (
          <label className="field">{text.watermarkText}
            <span className="filename-field">
              <input value={options.text} maxLength={120} onChange={(event) => onChange({ ...options, text: event.target.value })} />
            </span>
          </label>
        ) : (
          <>
            <label className="field">{text.watermarkImage}
              <input type="file" className="watermark-file" accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file) onImage(file);
                }} />
              <small>{text.watermarkImageHint}</small>
            </label>
            {imageName && <div className="watermark-image-name">
              <span>{imageName}</span>
              <button type="button" className="text-button" onClick={onRemoveImage}>{text.removeWatermarkImage}</button>
            </div>}
          </>
        )}
        <label className="field">{text.watermarkPosition}
          <span className="select-field">
            <select value={options.position} onChange={(event) => onChange({ ...options, position: event.target.value as WatermarkPosition })}>
              {watermarkPositions.map((position) => <option key={position} value={position}>
                {position === 'center' ? text.watermarkCenter : text.numberPositions[position]}
              </option>)}
            </select>
            <ChevronDown size={16} />
          </span>
        </label>
        <label className="field">{text.watermarkRanges}
          <textarea rows={2} value={options.ranges} placeholder="1–3, 7" onChange={(event) => onChange({ ...options, ranges: event.target.value })} />
          <small>{text.watermarkRangesHint}</small>
        </label>
        <label className="field">{text.watermarkOpacity}
          <input type="range" min={5} max={100} step={1} value={options.opacity} aria-valuetext={`${options.opacity}%`}
            onChange={(event) => onChange({ ...options, opacity: event.target.valueAsNumber })} />
          <small>{options.opacity}%</small>
        </label>
      </>}
    </div>
  );
}
