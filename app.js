import { GuitarDB } from './db.js';

const STATUS_LABELS = {
  learned: 'Вивчив',
  learning: 'Хочу вивчити',
  review: 'Інше',
};

const state = {
  songs: [],
  audioBySong: new Map(), // songId -> audio[]
  filter: 'all',
  search: '',

  // Editing song modal
  editingSongId: null,
  draftLinks: [],
  draftAudio: [], // existing + newly recorded items not yet removed

  // Player state
  playingAudioId: null,
  playingSongId: null,
  currentObjectUrl: null,

  // Recorder state
  mediaRecorder: null,
  recordingStream: null,
  recordingChunks: [],
  recordingStartedAt: 0,
  recordingTimerId: null,
  isRecording: false,
};

const els = {
  songCountLabel: document.getElementById('songCountLabel'),
  searchInput: document.getElementById('searchInput'),
  clearSearchBtn: document.getElementById('clearSearchBtn'),
  filterChips: Array.from(document.querySelectorAll('.filter-chip')),
  countAll: document.getElementById('countAll'),
  countLearned: document.getElementById('countLearned'),
  countLearning: document.getElementById('countLearning'),
  countReview: document.getElementById('countReview'),

  songList: document.getElementById('songList'),
  emptyState: document.getElementById('emptyState'),
  emptyTitle: document.getElementById('emptyTitle'),
  emptyDesc: document.getElementById('emptyDesc'),
  emptyAddBtn: document.getElementById('emptyAddBtn'),
  addSongFab: document.getElementById('addSongFab'),

  // Song modal
  songModal: document.getElementById('songModal'),
  songModalHeading: document.getElementById('songModalHeading'),
  closeSongModalBtn: document.getElementById('closeSongModalBtn'),
  saveSongBtn: document.getElementById('saveSongBtn'),
  deleteSongBtn: document.getElementById('deleteSongBtn'),
  songTitleInput: document.getElementById('songTitleInput'),
  songArtistInput: document.getElementById('songArtistInput'),
  songStatusSelect: document.getElementById('songStatusSelect'),
  songTuningInput: document.getElementById('songTuningInput'),
  songCapoInput: document.getElementById('songCapoInput'),
  songBpmInput: document.getElementById('songBpmInput'),
  songNotesInput: document.getElementById('songNotesInput'),
  songFavInput: document.getElementById('songFavInput'),

  // Audio recorder
  recordBtn: document.getElementById('recordBtn'),
  recordBtnText: document.getElementById('recordBtnText'),
  uploadAudioInput: document.getElementById('uploadAudioInput'),
  recorderLive: document.getElementById('recorderLive'),
  recordTimer: document.getElementById('recordTimer'),
  recorderError: document.getElementById('recorderError'),
  audioCountBadge: document.getElementById('audioCountBadge'),
  audioList: document.getElementById('audioList'),

  // Links
  linksList: document.getElementById('linksList'),
  newLinkLabelInput: document.getElementById('newLinkLabelInput'),
  newLinkUrlInput: document.getElementById('newLinkUrlInput'),
  addLinkBtn: document.getElementById('addLinkBtn'),

  // Mini player
  miniPlayer: document.getElementById('miniPlayer'),
  miniPlayBtn: document.getElementById('miniPlayBtn'),
  miniPlayIcon: document.getElementById('miniPlayIcon'),
  miniTitle: document.getElementById('miniTitle'),
  miniSub: document.getElementById('miniSub'),
  miniTime: document.getElementById('miniTime'),
  miniSeek: document.getElementById('miniSeek'),
  miniCloseBtn: document.getElementById('miniCloseBtn'),
  audioEngine: document.getElementById('audioEngine'),

  // Backup modal
  openBackupBtn: document.getElementById('openBackupBtn'),
  backupModal: document.getElementById('backupModal'),
  closeBackupModalBtn: document.getElementById('closeBackupModalBtn'),
  statSongs: document.getElementById('statSongs'),
  statAudio: document.getElementById('statAudio'),
  statStorage: document.getElementById('statStorage'),
  storageStatusText: document.getElementById('storageStatusText'),
  exportBackupBtn: document.getElementById('exportBackupBtn'),
  importBackupInput: document.getElementById('importBackupInput'),

  toast: document.getElementById('toast'),
};

let toastTimer = null;

function showToast(message, duration = 2600) {
  els.toast.textContent = message;
  els.toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, duration);
}

function formatDuration(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 МБ';
  const mb = bytes / (1024 * 1024);
  if (mb < 0.1) return '<0.1 МБ';
  return `${mb.toFixed(1)} МБ`;
}

function normalizeUrl(raw) {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `https://${trimmed}`;
}

function extractDomain(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function pluralizeSongs(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} пісня`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${count} пісні`;
  return `${count} пісень`;
}

function pluralizeAudio(count) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return `${count} запис`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${count} записи`;
  return `${count} записів`;
}

// Icons
const ICON_PLAY = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M8 5.14v14l11-7-11-7Z"/></svg>';
const ICON_PAUSE = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><path d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>';
const ICON_MIC = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/></svg>';

// Data Loading
async function reloadData() {
  const [songs, allAudio] = await Promise.all([
    GuitarDB.getAllSongs(),
    GuitarDB.getAllAudioMeta(),
  ]);

  const map = new Map();
  for (const aud of allAudio) {
    if (!map.has(aud.songId)) map.set(aud.songId, []);
    map.get(aud.songId).push(aud);
  }

  state.songs = songs;
  state.audioBySong = map;
  renderAll();
}

function getFilteredSongs() {
  const q = state.search.trim().toLowerCase();
  return state.songs.filter((song) => {
    if (state.filter !== 'all' && song.status !== state.filter) return false;
    if (!q) return true;
    const haystack = [song.title, song.artist, song.notes, song.tuning].join(' ').toLowerCase();
    return haystack.includes(q);
  });
}

function renderAll() {
  // Counts
  const total = state.songs.length;
  const learned = state.songs.filter((s) => s.status === 'learned').length;
  const learning = state.songs.filter((s) => s.status === 'learning').length;
  const review = state.songs.filter((s) => s.status === 'review').length;

  els.countAll.textContent = total;
  els.countLearned.textContent = learned;
  els.countLearning.textContent = learning;
  els.countReview.textContent = review;
  els.songCountLabel.textContent = total > 0 ? `${pluralizeSongs(total)} · локально на телефоні` : 'Твій гітарний репертуар';

  const filtered = getFilteredSongs();

  if (filtered.length === 0) {
    els.songList.innerHTML = '';
    els.emptyState.classList.remove('hidden');
    if (state.songs.length === 0) {
      els.emptyTitle.textContent = 'Поки що тут порожньо';
      els.emptyDesc.textContent = 'Додай першу вивчену пісню, запиши уривок на диктофон і збережи посилання на розбір.';
      els.emptyAddBtn.classList.remove('hidden');
    } else {
      els.emptyTitle.textContent = 'Нічого не знайдено';
      els.emptyDesc.textContent = 'Спробуй інший запит або перемкни фільтр статусу.';
      els.emptyAddBtn.classList.add('hidden');
    }
    return;
  }

  els.emptyState.classList.add('hidden');

  const html = filtered
    .map((song) => {
      const audioItems = state.audioBySong.get(song.id) || [];
      const hasAudio = audioItems.length > 0;
      const isPlayingSong = state.playingSongId === song.id && !els.audioEngine.paused;
      const statusLabel = STATUS_LABELS[song.status] || 'Вивчив';
      const linkCount = Array.isArray(song.links) ? song.links.length : 0;

      const metaPills = [];
      if (song.tuning && song.tuning !== 'Standard') {
        metaPills.push(`<span class="meta-pill">${escapeHtml(song.tuning)}</span>`);
      }
      if (song.capo) {
        metaPills.push(`<span class="meta-pill">Капо ${escapeHtml(song.capo)}</span>`);
      }
      if (hasAudio) {
        metaPills.push(`<span class="meta-pill">♪ ${audioItems.length}</span>`);
      }
      if (linkCount > 0) {
        metaPills.push(`<span class="meta-pill">↗ ${linkCount}</span>`);
      }

      return `
        <article class="song-card ${isPlayingSong ? 'is-playing' : ''}" data-song-id="${escapeHtml(song.id)}">
          <button
            type="button"
            class="card-play-btn ${hasAudio ? (isPlayingSong ? 'active' : '') : 'no-audio'}"
            data-action="play"
            data-song-id="${escapeHtml(song.id)}"
            aria-label="${hasAudio ? 'Слухати уривок' : 'Записати уривок'}"
            title="${hasAudio ? 'Слухати останній запис' : 'Відкрити й записати уривок'}"
          >
            ${hasAudio ? (isPlayingSong ? ICON_PAUSE : ICON_PLAY) : ICON_MIC}
          </button>

          <div class="card-content">
            <div class="card-title-row">
              ${song.favorite ? '<span class="fav-star" title="Обрана">★</span>' : ''}
              <h3 class="card-title">${escapeHtml(song.title)}</h3>
            </div>
            ${song.artist ? `<div class="card-artist">${escapeHtml(song.artist)}</div>` : ''}
            <div class="card-meta">
              <span class="badge badge-${escapeHtml(song.status)}">${statusLabel}</span>
              ${metaPills.join('')}
            </div>
          </div>

          <div class="card-chevron" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="m9 18 6-6-6-6"/>
            </svg>
          </div>
        </article>
      `;
    })
    .join('');

  els.songList.innerHTML = html;
}

// Audio Playback Engine
async function playAudioRecord(audioRecord, songTitle) {
  if (!audioRecord) return;

  if (state.playingAudioId === audioRecord.id) {
    if (els.audioEngine.paused) {
      await els.audioEngine.play().catch(() => {});
    } else {
      els.audioEngine.pause();
    }
    syncPlayerUI();
    return;
  }

  // Load fresh blob if needed
  let blob = audioRecord.blob;
  if (!blob) {
    const full = await GuitarDB.getAudioById(audioRecord.id);
    if (!full || !full.blob) {
      showToast('Не вдалося знайти аудіофайл');
      return;
    }
    blob = full.blob;
  }

  if (state.currentObjectUrl) {
    URL.revokeObjectURL(state.currentObjectUrl);
  }
  state.currentObjectUrl = URL.createObjectURL(blob);
  state.playingAudioId = audioRecord.id;
  state.playingSongId = audioRecord.songId;

  els.audioEngine.src = state.currentObjectUrl;
  els.miniTitle.textContent = songTitle || 'Пісня';
  els.miniSub.textContent = audioRecord.label || 'Аудіонотатка';
  els.miniSeek.value = 0;
  els.miniTime.textContent = `0:00 / ${formatDuration(audioRecord.duration)}`;
  els.miniPlayer.classList.remove('hidden');
  document.body.classList.add('player-visible');

  try {
    await els.audioEngine.play();
  } catch {
    showToast('Натисни Play ще раз для відтворення');
  }
  syncPlayerUI();
}

function closeMiniPlayer() {
  els.audioEngine.pause();
  els.audioEngine.removeAttribute('src');
  if (state.currentObjectUrl) {
    URL.revokeObjectURL(state.currentObjectUrl);
    state.currentObjectUrl = null;
  }
  state.playingAudioId = null;
  state.playingSongId = null;
  els.miniPlayer.classList.add('hidden');
  document.body.classList.remove('player-visible');
  renderAll();
  renderDraftAudio();
}

function syncPlayerUI() {
  const isPlaying = !els.audioEngine.paused && Boolean(state.playingAudioId);
  els.miniPlayIcon.innerHTML = isPlaying
    ? '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>'
    : '<path d="M8 5.14v14l11-7-11-7Z"/>';
  renderAll();
  renderDraftAudio();
}

els.audioEngine.addEventListener('timeupdate', () => {
  const dur = Number.isFinite(els.audioEngine.duration) && els.audioEngine.duration > 0
    ? els.audioEngine.duration
    : 0;
  const cur = els.audioEngine.currentTime || 0;
  if (dur > 0) {
    els.miniSeek.value = (cur / dur) * 100;
  }
  els.miniTime.textContent = `${formatDuration(cur)} / ${formatDuration(dur)}`;
});

els.audioEngine.addEventListener('ended', syncPlayerUI);
els.audioEngine.addEventListener('pause', syncPlayerUI);
els.audioEngine.addEventListener('play', syncPlayerUI);

els.miniPlayBtn.addEventListener('click', () => {
  if (!state.playingAudioId) return;
  if (els.audioEngine.paused) {
    els.audioEngine.play().catch(() => {});
  } else {
    els.audioEngine.pause();
  }
});

els.miniSeek.addEventListener('input', () => {
  const dur = els.audioEngine.duration;
  if (Number.isFinite(dur) && dur > 0) {
    els.audioEngine.currentTime = (Number(els.miniSeek.value) / 100) * dur;
  }
});

els.miniCloseBtn.addEventListener('click', closeMiniPlayer);

// Song Modal (Create / Edit)
async function openSongModal(songId = null) {
  stopRecordingIfActive();
  els.recorderError.classList.add('hidden');
  els.newLinkLabelInput.value = '';
  els.newLinkUrlInput.value = '';

  if (songId) {
    const song = state.songs.find((s) => s.id === songId);
    if (!song) return;
    state.editingSongId = song.id;
    els.songModalHeading.textContent = 'Редагувати пісню';
    els.songTitleInput.value = song.title || '';
    els.songArtistInput.value = song.artist || '';
    els.songStatusSelect.value = song.status || 'learned';
    els.songTuningInput.value = song.tuning || 'Standard';
    els.songCapoInput.value = song.capo || '';
    els.songBpmInput.value = song.bpm || '';
    els.songNotesInput.value = song.notes || '';
    els.songFavInput.checked = Boolean(song.favorite);
    state.draftLinks = Array.isArray(song.links) ? song.links.map((l) => ({ ...l })) : [];
    const audioItems = await GuitarDB.getAudioForSong(song.id);
    state.draftAudio = audioItems.map((a) => ({ ...a, isNew: false }));
    els.deleteSongBtn.classList.remove('hidden');
  } else {
    state.editingSongId = null;
    els.songModalHeading.textContent = 'Нова пісня';
    els.songTitleInput.value = '';
    els.songArtistInput.value = '';
    els.songStatusSelect.value = 'learned';
    els.songTuningInput.value = 'Standard';
    els.songCapoInput.value = '';
    els.songBpmInput.value = '';
    els.songNotesInput.value = '';
    els.songFavInput.checked = false;
    state.draftLinks = [];
    state.draftAudio = [];
    els.deleteSongBtn.classList.add('hidden');
  }

  renderDraftLinks();
  renderDraftAudio();
  els.songModal.classList.remove('hidden');
  if (!songId) {
    setTimeout(() => els.songTitleInput.focus(), 180);
  }
}

function closeSongModal() {
  stopRecordingIfActive();
  els.songModal.classList.add('hidden');
}

function renderDraftLinks() {
  if (state.draftLinks.length === 0) {
    els.linksList.innerHTML = '';
    return;
  }
  els.linksList.innerHTML = state.draftLinks
    .map(
      (link) => `
      <div class="link-item" data-link-id="${escapeHtml(link.id)}">
        <a class="link-anchor" href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">
          <span class="link-label">${escapeHtml(link.label || extractDomain(link.url))}</span>
          <span class="link-url">${escapeHtml(extractDomain(link.url))}</span>
        </a>
        <button type="button" class="item-icon-btn danger" data-action="remove-link" data-link-id="${escapeHtml(link.id)}" aria-label="Видалити посилання">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>
        </button>
      </div>
    `
    )
    .join('');
}

function renderDraftAudio() {
  const count = state.draftAudio.length;
  els.audioCountBadge.textContent = pluralizeAudio(count);
  if (count === 0) {
    els.audioList.innerHTML = '';
    return;
  }

  els.audioList.innerHTML = state.draftAudio
    .map((aud) => {
      const isPlaying = state.playingAudioId === aud.id && !els.audioEngine.paused;
      const dateStr = new Date(aud.createdAt || Date.now()).toLocaleDateString('uk-UA', {
        day: '2-digit',
        month: '2-digit',
      });
      return `
        <div class="audio-item" data-audio-id="${escapeHtml(aud.id)}">
          <button type="button" class="audio-item-play ${isPlaying ? 'active' : ''}" data-action="play-draft" data-audio-id="${escapeHtml(aud.id)}" aria-label="Прослухати">
            ${isPlaying ? ICON_PAUSE : ICON_PLAY}
          </button>
          <div class="audio-item-info">
            <div class="audio-item-label">${escapeHtml(aud.label)}</div>
            <div class="audio-item-meta">${formatDuration(aud.duration)} · ${dateStr}${aud.isNew ? ' · нове' : ''}</div>
          </div>
          <button type="button" class="item-icon-btn" data-action="rename-audio" data-audio-id="${escapeHtml(aud.id)}" aria-label="Перейменувати">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>
          </button>
          <button type="button" class="item-icon-btn danger" data-action="delete-audio" data-audio-id="${escapeHtml(aud.id)}" aria-label="Видалити запис">
            <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>
          </button>
        </div>
      `;
    })
    .join('');
}

async function handleSaveSong() {
  const title = els.songTitleInput.value.trim();
  if (!title) {
    els.songTitleInput.focus();
    showToast('Вкажи назву пісні');
    return;
  }

  // If user typed a link URL and forgot to tap "Додати", include it automatically!
  const pendingUrl = normalizeUrl(els.newLinkUrlInput.value);
  if (pendingUrl) {
    state.draftLinks.push({
      id: GuitarDB.generateId('lnk'),
      label: els.newLinkLabelInput.value.trim() || extractDomain(pendingUrl),
      url: pendingUrl,
    });
  }

  const savedSong = await GuitarDB.saveSong({
    id: state.editingSongId || undefined,
    title,
    artist: els.songArtistInput.value.trim(),
    status: els.songStatusSelect.value,
    tuning: els.songTuningInput.value.trim() || 'Standard',
    capo: els.songCapoInput.value.trim(),
    bpm: els.songBpmInput.value.trim(),
    notes: els.songNotesInput.value,
    links: state.draftLinks,
    favorite: els.songFavInput.checked,
    isDemo: false,
  });

  // Save any newly recorded/uploaded audio attached to this draft
  for (const aud of state.draftAudio) {
    if (aud.isNew) {
      await GuitarDB.saveAudio({
        id: aud.id,
        songId: savedSong.id,
        label: aud.label,
        mimeType: aud.mimeType,
        duration: aud.duration,
        blob: aud.blob,
      });
    }
  }

  closeSongModal();
  await reloadData();
  showToast(state.editingSongId ? 'Зміни збережено' : 'Пісню додано');
}

async function handleDeleteSong() {
  if (!state.editingSongId) return;
  const confirmed = confirm('Видалити цю пісню разом з усіма її аудіозаписами?');
  if (!confirmed) return;
  if (state.playingSongId === state.editingSongId) {
    closeMiniPlayer();
  }
  await GuitarDB.deleteSong(state.editingSongId);
  closeSongModal();
  await reloadData();
  showToast('Пісню видалено');
}

// Audio Recording (MediaRecorder)
function pickSupportedMimeType() {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

async function toggleRecording() {
  if (state.isRecording) {
    stopRecordingIfActive();
    return;
  }

  els.recorderError.classList.add('hidden');
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    els.recorderError.textContent =
      'Цей браузер не дає доступ до мікрофона (потрібен HTTPS або файл-завантаження).';
    els.recorderError.classList.remove('hidden');
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.recordingStream = stream;
    state.recordingChunks = [];
    const mimeType = pickSupportedMimeType();
    const recorder = mimeType
      ? new MediaRecorder(stream, { mimeType })
      : new MediaRecorder(stream);

    state.mediaRecorder = recorder;
    state.recordingStartedAt = Date.now();
    state.isRecording = true;

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        state.recordingChunks.push(event.data);
      }
    };

    recorder.onstop = async () => {
      const elapsedSec = Math.max(1, Math.round((Date.now() - state.recordingStartedAt) / 1000));
      const finalMime = recorder.mimeType || mimeType || 'audio/webm';
      const blob = new Blob(state.recordingChunks, { type: finalMime });

      if (state.recordingStream) {
        state.recordingStream.getTracks().forEach((t) => t.stop());
        state.recordingStream = null;
      }

      if (blob.size > 0) {
        const nextNum = state.draftAudio.length + 1;
        const newRec = {
          id: GuitarDB.generateId('aud'),
          songId: state.editingSongId || 'draft',
          label: `Запис #${nextNum}`,
          mimeType: finalMime,
          duration: elapsedSec,
          blob,
          createdAt: Date.now(),
          isNew: true,
        };

        // If editing an existing song, persist immediately so it's never lost!
        if (state.editingSongId) {
          await GuitarDB.saveAudio(newRec);
          newRec.isNew = false;
          await reloadData();
        }

        state.draftAudio.unshift(newRec);
        renderDraftAudio();
        showToast('Аудіонотатку збережено');
      }
    };

    recorder.start(250);
    els.recordBtn.classList.add('recording');
    els.recordBtnText.textContent = 'Зупинити запис';
    els.recorderLive.classList.remove('hidden');
    els.recordTimer.textContent = '0:00';

    state.recordingTimerId = setInterval(() => {
      const sec = (Date.now() - state.recordingStartedAt) / 1000;
      els.recordTimer.textContent = formatDuration(sec);
    }, 300);
  } catch (err) {
    els.recorderError.textContent =
      'Не вдалося увімкнути мікрофон. Перевір дозвіл на мікрофон у налаштуваннях браузера.';
    els.recorderError.classList.remove('hidden');
  }
}

function stopRecordingIfActive() {
  clearInterval(state.recordingTimerId);
  state.recordingTimerId = null;

  if (state.mediaRecorder && state.isRecording) {
    state.isRecording = false;
    try {
      state.mediaRecorder.stop();
    } catch {
      // Ignore
    }
  } else {
    state.isRecording = false;
  }

  els.recordBtn.classList.remove('recording');
  els.recordBtnText.textContent = 'Записати уривок';
  els.recorderLive.classList.add('hidden');
}

async function handleAudioFileUpload(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;

  const duration = await measureAudioDuration(file);
  const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 42) || 'Аудіофайл';

  const rec = {
    id: GuitarDB.generateId('aud'),
    songId: state.editingSongId || 'draft',
    label: cleanName,
    mimeType: file.type || 'audio/mpeg',
    duration,
    blob: file,
    createdAt: Date.now(),
    isNew: true,
  };

  if (state.editingSongId) {
    await GuitarDB.saveAudio(rec);
    rec.isNew = false;
    await reloadData();
  }

  state.draftAudio.unshift(rec);
  renderDraftAudio();
  showToast('Аудіофайл додано');
}

function measureAudioDuration(blob) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const temp = new Audio();
    temp.preload = 'metadata';
    temp.onloadedmetadata = () => {
      const dur = Number.isFinite(temp.duration) ? Math.round(temp.duration) : 0;
      URL.revokeObjectURL(url);
      resolve(dur);
    };
    temp.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(0);
    };
    temp.src = url;
  });
}

// Backup Modal
async function openBackupModal() {
  const allAudio = await GuitarDB.getAllAudioMeta();
  const est = await GuitarDB.getStorageEstimate();
  const persisted = await GuitarDB.isStoragePersisted();

  els.statSongs.textContent = state.songs.length;
  els.statAudio.textContent = allAudio.length;
  els.statStorage.textContent = formatBytes(est.usage);
  els.storageStatusText.textContent = persisted
    ? 'Захищене локальне сховище активне — дані не видаляються автоматично.'
    : 'Дані зберігаються локально на цьому телефоні (без хмари).';

  els.backupModal.classList.remove('hidden');
}

async function handleExportBackup() {
  try {
    els.exportBackupBtn.disabled = true;
    const payload = await GuitarDB.exportBackup();
    const json = JSON.stringify(payload);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const dateStamp = new Date().toISOString().slice(0, 10);

    const a = document.createElement('a');
    a.href = url;
    a.download = `struna-backup-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast('Резервну копію збережено');
  } catch (err) {
    showToast('Помилка під час експорту');
  } finally {
    els.exportBackupBtn.disabled = false;
  }
}

async function handleImportBackup(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;

  try {
    const text = await file.text();
    const payload = JSON.parse(text);
    const res = await GuitarDB.importBackup(payload, 'merge');
    await reloadData();
    await openBackupModal();
    showToast(`Відновлено: ${pluralizeSongs(res.songsCount)}, ${pluralizeAudio(res.audioCount)}`);
  } catch (err) {
    showToast('Не вдалося прочитати файл копії');
  }
}

// Event Listeners
els.searchInput.addEventListener('input', () => {
  state.search = els.searchInput.value;
  els.clearSearchBtn.classList.toggle('hidden', !state.search);
  renderAll();
});

els.clearSearchBtn.addEventListener('click', () => {
  state.search = '';
  els.searchInput.value = '';
  els.clearSearchBtn.classList.add('hidden');
  renderAll();
  els.searchInput.focus();
});

els.filterChips.forEach((chip) => {
  chip.addEventListener('click', () => {
    els.filterChips.forEach((c) => {
      c.classList.remove('active');
      c.setAttribute('aria-selected', 'false');
    });
    chip.classList.add('active');
    chip.setAttribute('aria-selected', 'true');
    state.filter = chip.dataset.filter;
    renderAll();
  });
});

els.songList.addEventListener('click', async (event) => {
  const playBtn = event.target.closest('[data-action="play"]');
  if (playBtn) {
    event.stopPropagation();
    const songId = playBtn.dataset.songId;
    const song = state.songs.find((s) => s.id === songId);
    const audioItems = state.audioBySong.get(songId) || [];
    if (audioItems.length > 0) {
      await playAudioRecord(audioItems[0], song?.title);
    } else {
      openSongModal(songId);
    }
    return;
  }

  const card = event.target.closest('.song-card');
  if (card) {
    openSongModal(card.dataset.songId);
  }
});

els.addSongFab.addEventListener('click', () => openSongModal(null));
els.emptyAddBtn.addEventListener('click', () => openSongModal(null));
els.closeSongModalBtn.addEventListener('click', closeSongModal);
els.saveSongBtn.addEventListener('click', handleSaveSong);
els.deleteSongBtn.addEventListener('click', handleDeleteSong);

els.songModal.addEventListener('click', (event) => {
  if (event.target === els.songModal) closeSongModal();
});

els.recordBtn.addEventListener('click', toggleRecording);
els.uploadAudioInput.addEventListener('change', handleAudioFileUpload);

els.audioList.addEventListener('click', async (event) => {
  const btn = event.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const audioId = btn.dataset.audioId;
  const aud = state.draftAudio.find((a) => a.id === audioId);
  if (!aud) return;

  if (action === 'play-draft') {
    await playAudioRecord(aud, els.songTitleInput.value.trim() || 'Чернетка');
  } else if (action === 'rename-audio') {
    const nextLabel = prompt('Назва запису (напр. Вступ, Приспів):', aud.label);
    if (nextLabel === null) return;
    aud.label = nextLabel.trim() || 'Аудіонотатка';
    if (!aud.isNew) {
      await GuitarDB.renameAudio(aud.id, aud.label);
      await reloadData();
    }
    renderDraftAudio();
  } else if (action === 'delete-audio') {
    if (!confirm('Видалити цей аудіозапис?')) return;
    if (state.playingAudioId === aud.id) closeMiniPlayer();
    if (!aud.isNew) {
      await GuitarDB.deleteAudio(aud.id);
      await reloadData();
    }
    state.draftAudio = state.draftAudio.filter((a) => a.id !== audioId);
    renderDraftAudio();
    showToast('Запис видалено');
  }
});

els.addLinkBtn.addEventListener('click', () => {
  const url = normalizeUrl(els.newLinkUrlInput.value);
  if (!url) {
    els.newLinkUrlInput.focus();
    showToast('Встав посилання');
    return;
  }
  state.draftLinks.push({
    id: GuitarDB.generateId('lnk'),
    label: els.newLinkLabelInput.value.trim() || extractDomain(url),
    url,
  });
  els.newLinkLabelInput.value = '';
  els.newLinkUrlInput.value = '';
  renderDraftLinks();
});

els.linksList.addEventListener('click', (event) => {
  const btn = event.target.closest('[data-action="remove-link"]');
  if (!btn) return;
  const id = btn.dataset.linkId;
  state.draftLinks = state.draftLinks.filter((l) => l.id !== id);
  renderDraftLinks();
});

els.openBackupBtn.addEventListener('click', openBackupModal);
els.closeBackupModalBtn.addEventListener('click', () => els.backupModal.classList.add('hidden'));
els.backupModal.addEventListener('click', (event) => {
  if (event.target === els.backupModal) els.backupModal.classList.add('hidden');
});
els.exportBackupBtn.addEventListener('click', handleExportBackup);
els.importBackupInput.addEventListener('change', handleImportBackup);

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    if (!els.songModal.classList.contains('hidden')) closeSongModal();
    if (!els.backupModal.classList.contains('hidden')) els.backupModal.classList.add('hidden');
  }
});

// Service Worker Registration
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;

  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        reg.update().catch(() => {});
        reg.addEventListener('updatefound', () => {
          const worker = reg.installing;
          if (!worker) return;
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' && navigator.serviceWorker.controller) {
              showToast('Оновлення завантажено...', 2000);
            }
          });
        });
      })
      .catch(() => {
        // Offline SW optional during file/non-HTTPS preview
      });
  });
}

// Init
async function init() {
  await GuitarDB.requestPersistentStorage();
  await GuitarDB.seedDemoIfFirstLaunch();
  await reloadData();
  registerServiceWorker();
}

init();
