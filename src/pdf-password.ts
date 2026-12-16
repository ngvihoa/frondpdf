import unlockSource from './generated/password-worker.js';
import { inlineWorker } from './inline-worker';
import type { PasswordRequest, PasswordResponse } from './pdf-password-worker';
import { WorkspaceError } from './workspace-error';

export function unlockPdf(file: File, password: string, signal: AbortSignal): Promise<File> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = inlineWorker(unlockSource);
    function cleanup() {
      signal.removeEventListener('abort', abort);
      worker.terminate();
    }
    function abort() {
      cleanup();
      reject(signal.reason);
    }
    function fail() {
      cleanup();
      reject(new WorkspaceError('encrypted'));
    }
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<PasswordResponse>) => {
      cleanup();
      if ('error' in data) reject(new WorkspaceError(data.error));
      else resolve(new File([data.bytes], file.name, { type: 'application/pdf', lastModified: file.lastModified }));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      fail();
    };
    worker.onmessageerror = fail;
    try {
      worker.postMessage({ file, password } satisfies PasswordRequest);
    } catch {
      fail();
    }
  });
}
