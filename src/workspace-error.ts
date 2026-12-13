import type { ErrorCode } from './locale';

export class WorkspaceError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}
