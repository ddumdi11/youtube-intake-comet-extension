// Vault-Anbindung ueber die File System Access API.
//
// Der Vault-Ordner wird EINMAL per Picker gewaehlt; das FileSystemDirectoryHandle
// wird in IndexedDB persistiert. Bei spaeteren Sessions muss die Berechtigung
// ggf. erneut bestaetigt werden (verifyPermission, braucht eine User-Geste).

const DB_NAME = "yt-intake";
const STORE = "handles";
const HANDLE_KEY = "vaultDir";

// ---- Minimaler IndexedDB-Wrapper (DirectoryHandle ist strukturklonbar) ----

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function idbSet(key, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDel(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---- Berechtigung ----

/**
 * Prueft/erfragt readwrite-Permission fuer ein Handle.
 * @param {FileSystemHandle} handle
 * @param {boolean} requestIfNeeded bei true wird ggf. der Dialog gezeigt (User-Geste noetig)
 */
export async function verifyPermission(handle, requestIfNeeded = true) {
  const opts = { mode: "readwrite" };
  if ((await handle.queryPermission(opts)) === "granted") return true;
  if (requestIfNeeded && (await handle.requestPermission(opts)) === "granted") return true;
  return false;
}

// ---- Oeffentliche API ----

/** Liefert das gespeicherte Vault-Handle (oder null). Fragt KEINE Permission ab. */
export async function getStoredVaultHandle() {
  try {
    return await idbGet(HANDLE_KEY);
  } catch {
    return null;
  }
}

/** Oeffnet den Ordner-Picker, speichert das gewaehlte Handle. Braucht User-Geste. */
export async function pickVaultDirectory() {
  if (!self.showDirectoryPicker) {
    throw new Error("File System Access API nicht verfuegbar (Browser zu alt?).");
  }
  const handle = await self.showDirectoryPicker({ mode: "readwrite" });
  await verifyPermission(handle, true);
  await idbSet(HANDLE_KEY, handle);
  return handle;
}

/** Loescht die gespeicherte Vault-Auswahl. */
export async function clearVaultDirectory() {
  await idbDel(HANDLE_KEY);
}

/**
 * Schreibt eine Notiz in den Vault.
 * @param {FileSystemDirectoryHandle} dirHandle
 * @param {string} filename inkl. .md
 * @param {string} content
 * @param {boolean} overwrite bei false wird ein " (2)"-Suffix angehaengt, falls vorhanden
 * @returns {Promise<string>} der tatsaechlich geschriebene Dateiname
 */
export async function writeNote(dirHandle, filename, content, overwrite = true) {
  let finalName = filename;
  if (!overwrite) {
    finalName = await uniqueName(dirHandle, filename);
  }
  const fileHandle = await dirHandle.getFileHandle(finalName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(content);
  await writable.close();
  return finalName;
}

async function fileExists(dirHandle, name) {
  try {
    await dirHandle.getFileHandle(name, { create: false });
    return true;
  } catch {
    return false;
  }
}

async function uniqueName(dirHandle, filename) {
  if (!(await fileExists(dirHandle, filename))) return filename;
  const dot = filename.lastIndexOf(".");
  const stem = dot === -1 ? filename : filename.slice(0, dot);
  const ext = dot === -1 ? "" : filename.slice(dot);
  for (let i = 2; i < 1000; i++) {
    const cand = stem + " (" + i + ")" + ext;
    if (!(await fileExists(dirHandle, cand))) return cand;
  }
  return stem + " (" + Date.now() + ")" + ext;
}
