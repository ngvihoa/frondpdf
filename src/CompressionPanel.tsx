import { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { compressionPresets, type CompressionPreset, type CompressionResult } from './compression-options';
import type { Copy, ErrorCode } from './locale';
import type { SourceFile } from './pages';

interface Props {
  text: Copy;
  sources: SourceFile[];
  disabled: boolean;
  progress?: string;
  onCompress: (file: File, preset: CompressionPreset) => Promise<CompressionResult | ErrorCode | undefined>;
  onCancel: () => void;
}

export function CompressionPanel({ text, sources, disabled, progress, onCompress, onCancel }: Props) {
  const [sourceId, setSourceId] = useState('');
  const [preset, setPreset] = useState<CompressionPreset>('balanced');
  const [outcome, setOutcome] = useState<{ id: string; preset: CompressionPreset; result: CompressionResult | ErrorCode }>();
  const source = sources.find((entry) => entry.id === sourceId) ?? sources[0];
  if (!source) return null;
  const result = outcome?.id === source.id && outcome.preset === preset ? outcome.result : undefined;

  return (
    <details className="compression-panel">
      <summary>{text.compressTitle}</summary>
      <fieldset disabled={disabled}>
        <p className="image-settings-hint">{text.compressHint}</p>
        <label className="field">{text.compressSource}
          <span className="select-field">
            <select value={source.id} onChange={(event) => setSourceId(event.target.value)}>
              {sources.map(({ id, file }) => <option key={id} value={id}>{file.name}</option>)}
            </select>
            <ChevronDown size={16} />
          </span>
        </label>
        <label className="field">{text.compressPreset}
          <span className="select-field">
            <select value={preset} onChange={(event) => setPreset(event.target.value as CompressionPreset)}>
              {(Object.keys(compressionPresets) as CompressionPreset[]).map((key) => (
                <option key={key} value={key}>{text.compressPresets[key]}</option>
              ))}
            </select>
            <ChevronDown size={16} />
          </span>
        </label>
        <button type="button" className="button secondary" disabled={disabled} onClick={async () => {
          setOutcome(undefined);
          const result = await onCompress(source.file, preset);
          if (result) setOutcome({ id: source.id, preset, result });
        }}>{text.compressAction}</button>
      </fieldset>
      {progress && <div className="compression-result">
        <p role="status">{progress}</p>
        <button type="button" className="text-button" onClick={onCancel}>{text.cancelExport}</button>
      </div>}
      {typeof result === 'string' && <p className="compression-result" role="alert">{text.errors[result]}</p>}
      {result && typeof result !== 'string' && <div className="compression-result" role="status">
        <p>{text.compressSizes(result.inputBytes, result.outputBytes)}</p>
        <p>{text.compressStatus[result.status]}</p>
      </div>}
    </details>
  );
}
