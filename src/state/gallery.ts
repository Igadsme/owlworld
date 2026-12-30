/**
 * Pictures taken with the phone. They stay in this browser: nothing here is ever uploaded, and
 * clearing the site's data removes them.
 */
export interface Picture {
  id: string;
  /** When it was taken, in real time. */
  at: number;
  place: string;
  image: Blob;
}

/** As kept in the database. Private windows in Safari refuse to store a Blob, but take its bytes. */
interface Row extends Omit<Picture, 'image'> {
  type: string;
  bytes: ArrayBuffer;
}

export const GALLERY_LIMIT = 60;
const DATABASE = 'owlworld.gallery';
const STORE = 'pictures';

/** Used when the browser keeps no database, such as in some private windows. */
let shelf: Picture[] = [];

const settled = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((done, fail) => {
    request.onsuccess = () => done(request.result);
    request.onerror = () => fail(request.error ?? new Error('The gallery could not be opened'));
  });

/** Resolves once a change is really on disk, not just accepted. */
const written = (store: IDBObjectStore): Promise<void> =>
  new Promise((done, fail) => {
    const { transaction } = store;
    transaction.oncomplete = () => done();
    transaction.onerror = transaction.onabort = () =>
      fail(transaction.error ?? new Error('The gallery could not be changed'));
  });

let opened: Promise<IDBDatabase | null> | null = null;
function open(): Promise<IDBDatabase | null> {
  opened ??= (async () => {
    try {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
      return await settled(request);
    } catch {
      return null;
    }
  })();
  return opened;
}

async function pictures(mode: IDBTransactionMode): Promise<IDBObjectStore | null> {
  return (await open())?.transaction(STORE, mode).objectStore(STORE) ?? null;
}

/** Newest first. */
export async function listPictures(): Promise<Picture[]> {
  const store = await pictures('readonly');
  const all = store
    ? (await settled(store.getAll() as IDBRequest<Row[]>)).map(
        ({ type, bytes, ...rest }): Picture => ({ ...rest, image: new Blob([bytes], { type }) }),
      )
    : shelf;
  return [...all].sort((a, b) => b.at - a.at);
}

/** Keeps a picture, and lets the oldest go once the gallery is full. */
export async function keepPicture(image: Blob, place: string): Promise<Picture> {
  const picture = { id: crypto.randomUUID(), at: Date.now(), place, image };
  const row: Row = {
    id: picture.id,
    at: picture.at,
    place,
    type: image.type,
    bytes: await image.arrayBuffer(),
  };
  const store = await pictures('readwrite');
  if (store) {
    store.put(row);
    await written(store);
  } else shelf = [picture, ...shelf];
  const spare = (await listPictures()).slice(GALLERY_LIMIT);
  for (const { id } of spare) await removePicture(id);
  return picture;
}

export async function removePicture(id: string): Promise<void> {
  const store = await pictures('readwrite');
  if (store) {
    store.delete(id);
    await written(store);
  } else shelf = shelf.filter((picture) => picture.id !== id);
}

/** Hands a picture to the browser's downloads. */
export function downloadPicture({ image, at }: Pick<Picture, 'image' | 'at'>): void {
  const url = URL.createObjectURL(image);
  const link = document.createElement('a');
  link.href = url;
  link.download = `owlworld-${new Date(at).toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
