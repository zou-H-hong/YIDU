// 保留旧版 kv 仓库中的目录授权。画布索引、正文和附件分键，修改文字无需重写大文件。
const STORE = 'kv';
let connection: IDBDatabase | undefined;
let opening: Promise<IDBDatabase> | undefined;

export async function openDb() {
  if (connection) return connection;
  if (!opening) opening = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('text-canvas', 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => {
      connection = req.result;
      connection.onversionchange = () => { req.result.close(); connection = undefined; };
      connection.onclose = () => { connection = undefined; };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
  try { return await opening; } finally { opening = undefined; }
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = connection ?? await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbList<T>(prefix: string): Promise<T[]> {
  const db = connection ?? await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).getAll(IDBKeyRange.bound(prefix,prefix+'\uffff'));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// 同一事务提交目录、快照、附件。多窗口编辑时拒绝用过期版本覆盖已保存的内容。
export async function idbWrite(entries: [string,unknown][], remove: string[] = [],
  expected?: {key:string; revision?:string}) {
  const db = connection ?? await openDb();
  return new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE,'readwrite');
    const store = tx.objectStore(STORE);
    let failure: unknown;
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('本地写入中断'));
    const write = () => {
      try {
        for (const [key,value] of entries) store.put(value,key);
        for (const key of remove) store.delete(key);
      } catch (err) { failure = err; tx.abort(); }
    };
    if (!expected) { write(); return; }
    const req = store.get(expected.key);
    req.onsuccess = () => {
      if (req.result?.revision !== expected.revision) {
        failure = new Error('这张画布在其他窗口中已更新，请先导出当前副本。');
        tx.abort();
      } else write();
    };
  });
}

export const idbSet = (key: string, value: unknown) => idbWrite([[key,value]]);
export const idbDel = (key: string) => idbWrite([], [key]);
