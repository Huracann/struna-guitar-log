/**
 * Локальна база даних IndexedDB для додатку «Струна».
 * Дані зберігаються виключно на пристрої користувача.
 * При оновленні схеми підвищуйте DB_VERSION та додавайте міграцію в onupgradeneeded,
 * щоб існуючі пісні й аудіозаписи ніколи не втрачались.
 */
const DB_NAME = 'struna_guitar_log_db';
const DB_VERSION = 1;

export const DEFAULT_STATUSES = [
  { id: 'learned', label: 'Вивчив', color: 'green' },
  { id: 'learning', label: 'Хочу вивчити', color: 'amber' },
  { id: 'review', label: 'Інше', color: 'coral' },
];

export const STATUS_COLORS = ['green', 'amber', 'coral', 'sky', 'sand', 'rose'];

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains('songs')) {
        const songStore = db.createObjectStore('songs', { keyPath: 'id' });
        songStore.createIndex('updatedAt', 'updatedAt', { unique: false });
        songStore.createIndex('status', 'status', { unique: false });
      }

      if (!db.objectStoreNames.contains('audio')) {
        const audioStore = db.createObjectStore('audio', { keyPath: 'id' });
        audioStore.createIndex('songId', 'songId', { unique: false });
        audioStore.createIndex('createdAt', 'createdAt', { unique: false });
      }

      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

async function tx(storeNames, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeNames, mode);
    let result;
    try {
      result = fn(transaction);
    } catch (err) {
      reject(err);
      return;
    }
    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error('Transaction aborted'));
  });
}

function reqToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export const GuitarDB = {
  DB_VERSION,

  async requestPersistentStorage() {
    try {
      if (navigator.storage && navigator.storage.persist) {
        const already = await navigator.storage.persisted();
        if (already) return true;
        return await navigator.storage.persist();
      }
    } catch {
      // Ignore unsupported browser errors
    }
    return false;
  },

  async isStoragePersisted() {
    try {
      if (navigator.storage && navigator.storage.persisted) {
        return await navigator.storage.persisted();
      }
    } catch {
      return false;
    }
    return false;
  },

  async getStorageEstimate() {
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        return {
          usage: est.usage || 0,
          quota: est.quota || 0,
        };
      }
    } catch {
      // Ignore
    }
    return { usage: 0, quota: 0 };
  },

  async getMeta(key) {
    const db = await openDB();
    const store = db.transaction('meta', 'readonly').objectStore('meta');
    const rec = await reqToPromise(store.get(key));
    return rec ? rec.value : undefined;
  },

  async setMeta(key, value) {
    const db = await openDB();
    const store = db.transaction('meta', 'readwrite').objectStore('meta');
    await reqToPromise(store.put({ key, value }));
  },

  async getStatuses() {
    const saved = await this.getMeta('statuses');
    if (Array.isArray(saved) && saved.length > 0) {
      return saved
        .filter((s) => s && s.id && s.label)
        .map((s) => ({
          id: String(s.id),
          label: String(s.label).trim(),
          color: STATUS_COLORS.includes(s.color) ? s.color : 'amber',
        }));
    }
    return DEFAULT_STATUSES.map((s) => ({ ...s }));
  },

  async saveStatuses(statuses) {
    const clean = (Array.isArray(statuses) ? statuses : [])
      .filter((s) => s && s.id && String(s.label || '').trim())
      .map((s) => ({
        id: String(s.id),
        label: String(s.label).trim(),
        color: STATUS_COLORS.includes(s.color) ? s.color : 'amber',
      }));
    if (clean.length === 0) {
      throw new Error('Потрібно залишити хоча б один статус.');
    }
    await this.setMeta('statuses', clean);
    return clean;
  },

  async reassignSongsStatus(fromStatusId, toStatusId) {
    const songs = await this.getAllSongs();
    const affected = songs.filter((s) => s.status === fromStatusId);
    if (affected.length === 0) return 0;
    await tx(['songs'], 'readwrite', (t) => {
      const store = t.objectStore('songs');
      affected.forEach((song) => {
        store.put({ ...song, status: toStatusId, updatedAt: Date.now() });
      });
    });
    return affected.length;
  },

  async getAllSongs() {
    const db = await openDB();
    const store = db.transaction('songs', 'readonly').objectStore('songs');
    const songs = await reqToPromise(store.getAll());
    return (songs || []).sort((a, b) => {
      if (Boolean(b.favorite) !== Boolean(a.favorite)) {
        return b.favorite ? 1 : -1;
      }
      return (b.updatedAt || 0) - (a.updatedAt || 0);
    });
  },

  async getSong(id) {
    const db = await openDB();
    const store = db.transaction('songs', 'readonly').objectStore('songs');
    return reqToPromise(store.get(id));
  },

  async saveSong(songData) {
    const now = Date.now();
    const song = {
      id: songData.id || generateId('song'),
      title: (songData.title || '').trim(),
      artist: (songData.artist || '').trim(),
      status: songData.status || 'learned',
      tuning: (songData.tuning || 'Standard').trim(),
      tuningUnknown: Boolean(songData.tuningUnknown),
      isOriginal: Boolean(songData.isOriginal),
      capo: songData.capo === '' || songData.capo == null ? '' : String(songData.capo).trim(),
      bpm: songData.bpm === '' || songData.bpm == null ? '' : String(songData.bpm).trim(),
      notes: songData.notes || '',
      links: Array.isArray(songData.links) ? songData.links : [],
      favorite: Boolean(songData.favorite),
      isDemo: Boolean(songData.isDemo),
      createdAt: songData.createdAt || now,
      updatedAt: now,
    };
    await tx(['songs'], 'readwrite', (t) => {
      t.objectStore('songs').put(song);
    });
    return song;
  },

  async deleteSong(songId) {
    const audioItems = await this.getAudioForSong(songId);
    await tx(['songs', 'audio'], 'readwrite', (t) => {
      t.objectStore('songs').delete(songId);
      const audioStore = t.objectStore('audio');
      audioItems.forEach((a) => audioStore.delete(a.id));
    });
  },

  async getAllAudioMeta() {
    const db = await openDB();
    const store = db.transaction('audio', 'readonly').objectStore('audio');
    const items = await reqToPromise(store.getAll());
    return (items || []).sort((a, b) => {
      if (Boolean(b.isPrimary) !== Boolean(a.isPrimary)) return b.isPrimary ? 1 : -1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  },

  async getAudioForSong(songId) {
    const db = await openDB();
    const store = db.transaction('audio', 'readonly').objectStore('audio');
    const index = store.index('songId');
    const items = await reqToPromise(index.getAll(songId));
    return (items || []).sort((a, b) => {
      if (Boolean(b.isPrimary) !== Boolean(a.isPrimary)) return b.isPrimary ? 1 : -1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
  },

  async getAudioById(id) {
    const db = await openDB();
    const store = db.transaction('audio', 'readonly').objectStore('audio');
    return reqToPromise(store.get(id));
  },

  async saveAudio({ id, songId, label, mimeType, duration, blob, originalName, ext, size, isPrimary, detectedBpm }) {
    const record = {
      id: id || generateId('aud'),
      songId,
      label: (label || 'Аудіонотатка').trim(),
      mimeType: mimeType || blob?.type || 'audio/webm',
      duration: Number.isFinite(duration) ? Math.round(duration) : 0,
      blob,
      originalName: originalName || '',
      ext: ext ? String(ext).toUpperCase() : '',
      size: Number.isFinite(size) ? size : (blob?.size || 0),
      isPrimary: Boolean(isPrimary),
      detectedBpm: Number.isFinite(detectedBpm) && detectedBpm > 0 ? Math.round(detectedBpm) : null,
      createdAt: Date.now(),
    };
    await tx(['audio', 'songs'], 'readwrite', (t) => {
      t.objectStore('audio').put(record);
      const songStore = t.objectStore('songs');
      const getReq = songStore.get(songId);
      getReq.onsuccess = () => {
        if (getReq.result) {
          getReq.result.updatedAt = Date.now();
          songStore.put(getReq.result);
        }
      };
    });
    return record;
  },

  async setPrimaryAudio(songId, audioId) {
    const items = await this.getAudioForSong(songId);
    await tx(['audio'], 'readwrite', (t) => {
      const store = t.objectStore('audio');
      items.forEach((item) => {
        const shouldBePrimary = item.id === audioId;
        if (Boolean(item.isPrimary) !== shouldBePrimary) {
          store.put({ ...item, isPrimary: shouldBePrimary });
        }
      });
    });
  },

  async updateAudioBpm(id, bpm) {
    const existing = await this.getAudioById(id);
    if (!existing) return null;
    existing.detectedBpm = Number.isFinite(bpm) && bpm > 0 ? Math.round(bpm) : null;
    await tx(['audio'], 'readwrite', (t) => {
      t.objectStore('audio').put(existing);
    });
    return existing;
  },

  async renameAudio(id, label) {
    const existing = await this.getAudioById(id);
    if (!existing) return null;
    existing.label = (label || 'Аудіонотатка').trim();
    await tx(['audio'], 'readwrite', (t) => {
      t.objectStore('audio').put(existing);
    });
    return existing;
  },

  async deleteAudio(id) {
    await tx(['audio'], 'readwrite', (t) => {
      t.objectStore('audio').delete(id);
    });
  },

  async seedDemoIfFirstLaunch() {
    const seeded = await this.getMeta('seeded_v1');
    if (seeded) return false;
    const songs = await this.getAllSongs();
    if (songs.length === 0) {
      await this.saveSong({
        id: 'song_demo_welcome',
        title: 'Приклад: Ой у лузі червона калина',
        artist: 'Народна (акустика)',
        status: 'learned',
        tuning: 'Standard',
        capo: '2',
        bpm: '92',
        notes:
          'Приклад картки пісні — можна видалити або відредагувати.\n\nАкорди: Am — Dm — E — Am\nБій: ↓ ↓ ↑ ↑ ↓ ↑ (спокійно на вступі, потім голосніше).',
        links: [
          {
            id: 'lnk_demo_1',
            label: 'Пошук розбору на YouTube',
            url: 'https://www.youtube.com/results?search_query=guitar+tutorial+acoustic',
          },
        ],
        favorite: true,
        isDemo: true,
      });
    }
    await this.setMeta('seeded_v1', true);
    return true;
  },

  /**
   * Експорт усіх пісень і аудіозаписів у єдиний JSON-файл бекапу.
   */
  async exportBackup() {
    const songs = await this.getAllSongs();
    const audioRecords = await this.getAllAudioMeta();

    const encodedAudio = [];
    for (const item of audioRecords) {
      const dataUrl = await blobToDataUrl(item.blob);
      encodedAudio.push({
        id: item.id,
        songId: item.songId,
        label: item.label,
        mimeType: item.mimeType,
        duration: item.duration || 0,
        originalName: item.originalName || '',
        ext: item.ext || '',
        size: item.size || item.blob?.size || 0,
        isPrimary: Boolean(item.isPrimary),
        detectedBpm: item.detectedBpm || null,
        createdAt: item.createdAt || Date.now(),
        dataUrl,
      });
    }

    const statuses = await this.getStatuses();

    return {
      app: 'struna-guitar-log',
      schemaVersion: DB_VERSION,
      exportedAt: new Date().toISOString(),
      statuses,
      songs,
      audio: encodedAudio,
    };
  },

  /**
   * Імпорт бекапу. mode = 'merge' (додає/оновлює, не видаляє існуючі) або 'replace' (повна заміна).
   */
  async importBackup(payload, mode = 'merge') {
    if (!payload || payload.app !== 'struna-guitar-log' || !Array.isArray(payload.songs)) {
      throw new Error('Невірний формат файлу резервної копії.');
    }

    const audioList = Array.isArray(payload.audio) ? payload.audio : [];
    const decodedAudio = [];
    for (const item of audioList) {
      if (!item.dataUrl || !item.songId) continue;
      const blob = dataUrlToBlob(item.dataUrl, item.mimeType);
      decodedAudio.push({
        id: item.id || generateId('aud'),
        songId: item.songId,
        label: item.label || 'Аудіонотатка',
        mimeType: item.mimeType || blob.type || 'audio/webm',
        duration: item.duration || 0,
        originalName: item.originalName || '',
        ext: item.ext || '',
        size: item.size || blob.size || 0,
        isPrimary: Boolean(item.isPrimary),
        detectedBpm: item.detectedBpm || null,
        createdAt: item.createdAt || Date.now(),
        blob,
      });
    }

    if (Array.isArray(payload.statuses) && payload.statuses.length > 0) {
      if (mode === 'replace') {
        await this.saveStatuses(payload.statuses);
      } else {
        const current = await this.getStatuses();
        const byId = new Map(current.map((s) => [s.id, s]));
        payload.statuses.forEach((s) => {
          if (s && s.id && s.label && !byId.has(s.id)) {
            byId.set(s.id, {
              id: String(s.id),
              label: String(s.label).trim(),
              color: STATUS_COLORS.includes(s.color) ? s.color : 'amber',
            });
          }
        });
        await this.saveStatuses(Array.from(byId.values()));
      }
    }

    await tx(['songs', 'audio'], 'readwrite', (t) => {
      const songStore = t.objectStore('songs');
      const audioStore = t.objectStore('audio');

      if (mode === 'replace') {
        songStore.clear();
        audioStore.clear();
      }

      payload.songs.forEach((song) => {
        if (song && song.id && song.title) {
          songStore.put(song);
        }
      });

      decodedAudio.forEach((aud) => {
        audioStore.put(aud);
      });
    });

    return {
      songsCount: payload.songs.length,
      audioCount: decodedAudio.length,
    };
  },

  generateId,
};

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl, fallbackMime) {
  const parts = dataUrl.split(',');
  const header = parts[0] || '';
  const base64 = parts[1] || '';
  const match = header.match(/data:([^;]+);base64/);
  const mime = match ? match[1] : fallbackMime || 'audio/webm';
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}
