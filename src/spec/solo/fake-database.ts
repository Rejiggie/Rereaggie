const soon = (act: () => void) => void setTimeout(act);

interface Asked {
  result?: unknown;
  onsuccess?: () => void;
  onerror?: () => void;
}

export class FakeDatabase {
  readonly stores = new Map<string, Map<string, unknown>>();
  readonly asked: string[] = [];
  readonly opened: string[] = [];
  isClosed = false;
  isFull = false;
  onclose?: () => void;

  createObjectStore(name: string) {
    this.stores.set(name, new Map());
  }

  close() {
    this.isClosed = true;
    this.onclose?.();
  }

  transaction() {
    if (this.isClosed) throw new DOMException('The database connection is closing.', 'InvalidStateError');

    const transaction: { oncomplete?: () => void; onabort?: () => void; error?: Error; commit: () => void } =
      {
        commit: () => this.asked.push('commit'),
      };
    let open = 0;
    let isAborted = false;

    const end = () => {
      if (open) return;
      if (isAborted) transaction.onabort?.();
      else transaction.oncomplete?.();
    };
    const answer = (result: () => unknown): Asked => {
      const request: Asked = {};

      open++;
      soon(() => {
        open--;
        request.result = result();
        request.onsuccess?.();
        soon(end);
      });

      return request;
    };

    const objectStore = (name: string) => {
      const held = this.stores.get(name)!;

      return {
        transaction,
        get: (key: string) => answer(() => held.get(key)),
        getKey: (key: string) => answer(() => (held.has(key) ? key : undefined)),
        getAll: () => answer(() => [...held.values()]),
        getAllKeys: () => answer(() => [...held.keys()]),
        delete: (key: string) => answer(() => void held.delete(key)),
        put: (value: { id?: string }, key = value.id!) => {
          this.asked.push(`put ${key}`);

          if (this.isFull) {
            isAborted = true;
            transaction.error = new Error('full');

            return answer(() => undefined);
          }

          const copy = value instanceof Blob ? value : structuredClone(value);

          return answer(() => void held.set(key, copy));
        },
      };
    };

    return Object.assign(transaction, { objectStore });
  }
}

export function fakeIndexedDb(kept?: Readonly<Record<string, Map<string, unknown>>>): FakeDatabase {
  const database = new FakeDatabase();
  let isMade = !!kept;

  for (const [name, held] of Object.entries(kept ?? {})) database.stores.set(name, held);

  (globalThis as Record<string, unknown>)['indexedDB'] = {
    open: (name: string, version: number) => {
      const request: Asked & { onupgradeneeded?: () => void } = { result: database };

      database.opened.push(`${name} ${version}`);
      database.isClosed = false;
      soon(() => {
        if (!isMade) request.onupgradeneeded?.();

        isMade = true;
        request.onsuccess?.();
      });

      return request;
    },
  };

  return database;
}
