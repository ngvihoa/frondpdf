import { ChevronDown } from 'lucide-react';
import type { Copy } from './locale';
import { numberPositions, type NumberingOptions, type NumberPosition } from './page-numbering';

interface Props {
  text: Copy;
  options: NumberingOptions;
  canPreview: boolean;
  onChange: (options: NumberingOptions) => void;
  onPreview: () => void;
}

export function PageNumberSettings({ text, options, canPreview, onChange, onPreview }: Props) {
  return (
    <div className="image-export-settings">
      <label className="check-label">
        <input type="checkbox" checked={options.enabled}
          onChange={(event) => onChange({ ...options, enabled: event.target.checked })} />
        {text.numberPages}
      </label>
      {options.enabled && <>
        <div className="image-settings-row">
          <label className="field">{text.numberPosition}
            <span className="select-field">
              <select value={options.position} onChange={(event) => onChange({ ...options, position: event.target.value as NumberPosition })}>
                {numberPositions.map((position) => <option key={position} value={position}>{text.numberPositions[position]}</option>)}
              </select>
              <ChevronDown size={16} />
            </span>
          </label>
          <label className="field">{text.numberStart}
            <input type="number" min={1} max={999999} step={1} value={options.start}
              onChange={(event) => onChange({ ...options, start: event.target.value === '' ? '' : event.target.valueAsNumber })} />
          </label>
        </div>
        <label className="field">{text.numberRanges}
          <textarea rows={2} value={options.ranges} placeholder="1–3, 7"
            onChange={(event) => onChange({ ...options, ranges: event.target.value })} />
          <small>{text.numberRangesHint}</small>
        </label>
        <button type="button" className="button secondary" disabled={!canPreview} onClick={onPreview}>{text.previewNumbers}</button>
      </>}
    </div>
  );
}
