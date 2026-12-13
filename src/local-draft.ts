import type { SourceFile } from './pages';

const databaseName = 'frondpdf-drafts';
const sessionKey = 'frondpdf-draft-key';
const retentionMs = 24 * 60 * 60 * 1000;

export type DraftSource = SourceFile & { hasInteractiveContent?: boolean };
type SourceInfo = Omit<DraftSource, 'file'> & { name: string; type: string; lastModified: number };
type Token = { id: string; key: string };
type Encrypted = { iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer };
type DraftRecord = Encrypted & { id: string; expiresAt: number };
type Snapshot<T> = { workspace: T; sources: SourceInfo[] };

function request<T>(operation: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

function completed(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error('Draft transaction aborted'));
  });
}

function openDatabase() {
  const operation = indexedDB.open(databaseName, 1);
  operation.onupgradeneeded = () => {
    const drafts = operation.result.createObjectStore('drafts', { keyPath: 'id' });
    drafts.createIndex('expiresAt', 'expiresAt');
    operation.result.createObjectStore('files');
  };
  return request(operation);
}

function lockName(id: string) {
  return `${databaseName}:${id}`;
}

function acquire(id: string) {
  return new Promise<(() => void) | undefined>((resolve, reject) => {
    void navigator.locks.request(lockName(id), { ifAvailable: true }, (lock) => {
      if (!lock) {
        resolve(undefined);
        return;
      }
      return new Promise<void>((release) => resolve(release));
    }).catch(reject);
  });
}

function deleteDraft(db: IDBDatabase, id: string) {
  const transaction = db.transaction(['drafts', 'files'], 'readwrite');
  const done = completed(transaction);
  transaction.objectStore('drafts').delete(id);
  transaction.objectStore('files').delete(IDBKeyRange.bound([id, ''], [id, '\uffff']));
  return done;
}

export async function cleanupExpiredDrafts() {
  if (!indexedDB.databases || !navigator.locks) return;
  if (!(await indexedDB.databases()).some(({ name }) => name === databaseName)) return;
  const db = await openDatabase();
  try {
    const cutoff = Date.now();
    const expired = await request(db.transaction('drafts').objectStore('drafts')
      .index('expiresAt').getAllKeys(IDBKeyRange.upperBound(cutoff)));
    for (const id of expired as string[]) {
      await navigator.locks.request(lockName(id), { ifAvailable: true }, async (lock) => {
        if (!lock) return;
        const draft: DraftRecord | undefined = await request(db.transaction('drafts').objectStore('drafts').get(id));
        if (draft && draft.expiresAt <= cutoff) await deleteDraft(db, id);
      });
    }
  } finally {
    db.close();
  }
}

export class LocalDraft<T> {
  private queue: Promise<void> = Promise.resolve();
  private clearing = false;
  private readonly savedFiles = new Set<string>();

  private constructor(
    private readonly id: string,
    private readonly db: IDBDatabase,
    private readonly key: CryptoKey,
    private readonly release: () => void,
  ) {}

  private static async connect<T>(token: Token): Promise<LocalDraft<T> | undefined> {
    const release = await acquire(token.id);
    if (!release) return;
    try {
      const raw = Uint8Array.from(atob(token.key), (char) => char.charCodeAt(0));
      const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
      const db = await openDatabase();
      return new LocalDraft<T>(token.id, db, key, release);
    } catch (error) {
      release();
      throw error;
    }
  }

  static async start<T>() {
    const raw = crypto.getRandomValues(new Uint8Array(32));
    const token = { id: crypto.randomUUID(), key: btoa(String.fromCharCode(...raw)) };
    const draft = await LocalDraft.connect<T>(token);
    if (!draft) throw new Error('Draft session is already in use');
    try {
      sessionStorage.setItem(sessionKey, JSON.stringify(token));
      return draft;
    } catch (error) {
      draft.close();
      throw error;
    }
  }

  static async resume<T>() {
    let stored: string | null;
    try {
      stored = sessionStorage.getItem(sessionKey);
    } catch {
      return; // A browser that blocks storage can still use the in-memory workspace.
    }
    if (!stored) return;
    const draft = await LocalDraft.connect<T>(JSON.parse(stored) as Token);
    if (!draft) {
      // Browsers can copy sessionStorage into a tab opened from another tab.
      sessionStorage.removeItem(sessionKey);
      return;
    }
    try {
      const snapshot = await draft.read();
      if (!snapshot) {
        await draft.clear();
        return;
      }
      return { draft, ...snapshot };
    } catch (error) {
      draft.close();
      throw error;
    }
  }

  static async discardStored() {
    const stored = sessionStorage.getItem(sessionKey);
    if (!stored) return;
    const { id } = JSON.parse(stored) as Token;
    const release = await acquire(id);
    if (!release) throw new Error('Draft session is already in use');
    try {
      const db = await openDatabase();
      try {
        await deleteDraft(db, id);
        sessionStorage.removeItem(sessionKey);
      } finally {
        db.close();
      }
    } finally {
      release();
    }
  }

  private async encrypt(data: ArrayBuffer, purpose: string): Promise<Encrypted> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const additionalData = new TextEncoder().encode(`${this.id}:${purpose}`);
    const bytes = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, this.key, data);
    return { iv, bytes };
  }

  private decrypt({ iv, bytes }: Encrypted, purpose: string) {
    const additionalData = new TextEncoder().encode(`${this.id}:${purpose}`);
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData }, this.key, bytes);
  }

  private async read() {
    const record: DraftRecord | undefined = await request(this.db.transaction('drafts').objectStore('drafts').get(this.id));
    if (!record || record.expiresAt <= Date.now()) return;
    const { workspace, sources } = JSON.parse(new TextDecoder().decode(await this.decrypt(record, 'workspace'))) as Snapshot<T>;
    const restored: DraftSource[] = [];
    for (const { name, type, lastModified, ...source } of sources) {
      const stored: Encrypted | undefined = await request(this.db.transaction('files').objectStore('files').get([this.id, source.id]));
      if (!stored) throw new Error('A saved file is missing');
      const bytes = await this.decrypt(stored, source.id);
      restored.push({ ...source, file: new File([bytes], name, { type, lastModified }) });
      this.savedFiles.add(source.id);
    }
    return { workspace, sources: restored };
  }

  save(workspace: T, sources: DraftSource[]) {
    if (this.clearing) return Promise.reject(new Error('Draft is being removed'));
    const write = this.queue.then(async () => {
      const snapshot: Snapshot<T> = {
        workspace,
        sources: sources.map(({ file, ...source }) => ({
          ...source, name: file.name, type: file.type, lastModified: file.lastModified,
        })),
      };
      const files = new Map<string, Encrypted>();
      for (const source of sources) {
        if (!this.savedFiles.has(source.id)) {
          files.set(source.id, await this.encrypt(await source.file.arrayBuffer(), source.id));
        }
      }
      const state = await this.encrypt(new TextEncoder().encode(JSON.stringify(snapshot)).buffer, 'workspace');
      const transaction = this.db.transaction(['drafts', 'files'], 'readwrite');
      const done = completed(transaction);
      const fileStore = transaction.objectStore('files');
      for (const [id, file] of files) fileStore.put(file, [this.id, id]);
      const currentFiles = new Set(sources.map(({ id }) => id));
      for (const id of this.savedFiles) {
        if (!currentFiles.has(id)) fileStore.delete([this.id, id]);
      }
      transaction.objectStore('drafts').put({ ...state, id: this.id, expiresAt: Date.now() + retentionMs } satisfies DraftRecord);
      await done;
      this.savedFiles.clear();
      for (const id of currentFiles) this.savedFiles.add(id);
    });
    this.queue = write.catch(() => undefined);
    return write;
  }

  async clear() {
    this.clearing = true;
    try {
      await this.queue;
      await deleteDraft(this.db, this.id);
    } catch (error) {
      this.clearing = false;
      throw error;
    }
    this.close();
    try {
      sessionStorage.removeItem(sessionKey);
    } catch {
      // The key cannot open anything once the encrypted records are gone.
    }
  }

  close() {
    this.db.close();
    this.release();
  }
}
