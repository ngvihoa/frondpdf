import signSource from './generated/sign-worker.js';
import { inlineWorker } from './inline-worker';
import type { SignRequest, SignResponse } from './pdf-sign-worker';
import { WorkspaceError } from './workspace-error';

export function signPdf(request: SignRequest, signal: AbortSignal): Promise<Blob> {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const worker = inlineWorker(signSource);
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
      reject(new WorkspaceError('signFailed'));
    }
    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<SignResponse>) => {
      cleanup();
      if ('error' in data) reject(new WorkspaceError(data.error));
      else resolve(new Blob([data.bytes], { type: 'application/pdf' }));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      fail();
    };
    worker.onmessageerror = fail;
    try {
      worker.postMessage(request);
    } catch {
      fail();
    }
  });
}
