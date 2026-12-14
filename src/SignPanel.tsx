import { useState, type FormEvent } from 'react';
import { ChevronDown } from 'lucide-react';
import type { Copy, ErrorCode } from './locale';
import type { SourceFile } from './pages';
import type { SignRequest } from './pdf-sign-worker';

type Outcome = 'signed' | ErrorCode;
interface Props {
  text: Copy;
  sources: SourceFile[];
  disabled: boolean;
  signing: boolean;
  onSign: (request: SignRequest) => Promise<Outcome | undefined>;
  onCancel: () => void;
}

export function SignPanel({ text, sources, disabled, signing, onSign, onCancel }: Props) {
  const [open, setOpen] = useState(false);
  const [sourceId, setSourceId] = useState('');
  const [outcome, setOutcome] = useState<{ sourceId: string; result: Outcome }>();
  const source = sources.find(({ id }) => id === sourceId) ?? sources[0];
  if (!source) return null;
  const result = outcome?.sourceId === source.id ? outcome.result : undefined;

  async function submit(event: FormEvent<HTMLFormElement>, entry: SourceFile) {
    event.preventDefault();
    const fields = event.currentTarget.elements;
    const certificateInput = fields.namedItem('certificate') as HTMLInputElement;
    const passwordInput = fields.namedItem('certificate-password') as HTMLInputElement;
    const certificate = certificateInput.files?.[0];
    const password = passwordInput.value;
    passwordInput.value = '';
    if (!certificate) {
      setOutcome({ sourceId: entry.id, result: 'signCertificateFile' });
      return;
    }
    setOutcome(undefined);
    const next = await onSign({ pdf: entry.file, certificate, password });
    if (!next || next === 'signed') certificateInput.value = '';
    if (next) setOutcome({ sourceId: entry.id, result: next });
  }

  return (
    <details className="sign-panel" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{text.signTitle}</summary>
      {open && <form onSubmit={(event) => void submit(event, source)}>
        <fieldset disabled={disabled}>
          <p className="image-settings-hint">{text.signHint}</p>
          <label className="field">{text.signSource}
            <span className="select-field">
              <select value={source.id} onChange={(event) => setSourceId(event.target.value)}>
                {sources.map(({ id, file }) => <option key={id} value={id}>{file.name}</option>)}
              </select>
              <ChevronDown size={16} />
            </span>
          </label>
          <label className="field">{text.signCertificate}
            <input name="certificate" type="file" accept=".p12,.pfx,application/x-pkcs12" />
          </label>
          <label className="field">{text.signPassword}
            <input name="certificate-password" type="password" autoComplete="off" />
          </label>
          <button className="button secondary" type="submit">{text.signDownload}</button>
        </fieldset>
      </form>}
      {signing && <div className="compression-result">
        <p role="status">{text.signWorking}</p>
        <button type="button" className="text-button" onClick={onCancel}>{text.signCancel}</button>
      </div>}
      {result === 'signed' && <p className="compression-result" role="status">{text.signSuccess}</p>}
      {result && result !== 'signed' && <p className="compression-result" role="alert">{text.errors[result]}</p>}
    </details>
  );
}
