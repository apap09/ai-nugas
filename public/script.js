// ====== STATE ======
let state = {
  materiText: '',
  fileName: '',
  kuisData: null,
  currentIndex: 0,
  jawabanUser: [],
  jumlahOpsi: 4
};

// ====== ELEMENTS ======
const $ = (id) => document.getElementById(id);
const uploadZone = $('uploadZone');
const fileInput = $('fileInput');
const btnGenerate = $('btnGenerate');
const terminal = $('terminal');
const statusText = $('statusText');
const statusSkor = $('statusSkor');
const viewKuis = $('viewKuis');
const viewMateri = $('viewMateri');
const materiText = $('materiText');
const fileItem = $('fileItem');
const fileName = $('fileName');
const fileRemove = $('fileRemove');
const sidebar = $('sidebar');
const overlay = $('overlay');
const panel = $('panel');
const aiProvider = $('aiProvider');

// ====== LUCIDE HELPER ======
function refreshIcons() {
  if (window.lucide) window.lucide.createIcons();
}

// ==================================================
// ====== LOAD MODEL DARI BACKEND ======
// ==================================================
async function loadProviders() {
  try {
    const res = await fetch('/api/providers');
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();

    if (!data.providers || data.providers.length === 0) {
      aiProvider.innerHTML = '<option value="">Tidak ada model</option>';
      log('Tidak ada model AI yang tersedia.', 'err');
      return;
    }

    // Kosongkan dropdown, isi dari backend
    aiProvider.innerHTML = '';
    data.providers.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id;           // ID = nama model
      opt.textContent = p.label;  // Label = nama model
      aiProvider.appendChild(opt);
    });

    // Default: DEFAULT_MODEL dari backend (api/index.js); kalau tidak ada, pakai model pertama
    const defaultId = data.providers.some(p => p.id === data.default) ? data.default : data.providers[0].id;
    aiProvider.value = defaultId;

    log('Model tersedia: ' + data.providers.map(p => p.label).join(', '), 'ok');
  } catch (err) {
    console.warn('Gagal load providers:', err);
    // Fallback: isi manual dengan default
    aiProvider.innerHTML = '<option value="gemini-3.8-flash">gemini-3.8-flash</option>';
    log('Gagal memuat daftar model. Pakai default.', 'warn');
  }
}

// ====== MOBILE DRAWER ======
$('btnMenu').onclick = () => {
  sidebar.classList.add('open');
  overlay.classList.add('show');
};
overlay.onclick = () => {
  sidebar.classList.remove('open');
  overlay.classList.remove('show');
};

$('panelToggle').onclick = () => {
  panel.classList.toggle('collapsed');
  setTimeout(refreshIcons, 50);
};

if (window.innerWidth <= 768) {
  panel.classList.add('collapsed');
}

// ==================================================
// ====== SFX (Web Audio API) ======
// ==================================================
let audioCtx = null;

function getAudioCtx() {
  if (!audioCtx) {
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) {
      console.warn('AudioContext tidak didukung:', e);
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  return audioCtx;
}

function playTone(freq, duration, type = 'sine', volume = 0.12, delay = 0) {
  const ctx = getAudioCtx();
  if (!ctx) return;
  const now = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(volume, now + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.05);
}

function playClickSfx() {
  playTone(1400, 0.06, 'square', 0.04, 0);
  playTone(1800, 0.05, 'square', 0.03, 0.04);
}

function playCorrectSfx() {
  playTone(880, 0.1, 'sine', 0.08, 0);
  playTone(1320, 0.15, 'sine', 0.08, 0.08);
}

function playWrongSfx() {
  playTone(400, 0.15, 'triangle', 0.08, 0);
  playTone(280, 0.25, 'triangle', 0.08, 0.12);
}

function playVictorySfx() {
  const notes = [523.25, 659.25, 783.99, 1046.50];
  notes.forEach((f, i) => playTone(f, 0.4, 'sine', 0.12, i * 0.12));
  playTone(1568, 0.3, 'sine', 0.08, 0.6);
  playTone(2093, 0.5, 'sine', 0.06, 0.75);
}

function playSadSfx() {
  playTone(440, 0.3, 'triangle', 0.1, 0);
  playTone(392, 0.3, 'triangle', 0.1, 0.15);
  playTone(329.63, 0.6, 'triangle', 0.1, 0.3);
}

function playConfettiSfx() {
  for (let i = 0; i < 6; i++) {
    playTone(600 + i * 250, 0.12, 'sine', 0.05, i * 0.06);
  }
}

function playRemoveSfx() {
  playTone(600, 0.08, 'sawtooth', 0.05, 0);
  playTone(400, 0.12, 'sawtooth', 0.05, 0.08);
}

function playIgSfx() {
  playTone(659.25, 0.1, 'sine', 0.08, 0);
  playTone(880, 0.1, 'sine', 0.08, 0.09);
  playTone(1174.66, 0.15, 'sine', 0.08, 0.18);
}

// ==================================================
// ====== CONFETTI ======
// ==================================================
const CONFETTI_COLORS = ['#007acc', '#4ec9b0', '#dcdcaa', '#f48771', '#c586c0', '#ffffff'];

function fireConfetti(level = 'medium') {
  if (typeof confetti !== 'function') return;

  if (level === 'high') {
    confetti({
      particleCount: 120,
      spread: 100,
      origin: { y: 0.55 },
      colors: CONFETTI_COLORS,
      scalar: 1.1
    });

    const duration = 2500;
    const end = Date.now() + duration;
    (function frame() {
      confetti({
        particleCount: 4,
        angle: 60,
        spread: 60,
        origin: { x: 0, y: 0.7 },
        colors: CONFETTI_COLORS
      });
      confetti({
        particleCount: 4,
        angle: 120,
        spread: 60,
        origin: { x: 1, y: 0.7 },
        colors: CONFETTI_COLORS
      });
      if (Date.now() < end) requestAnimationFrame(frame);
    })();
  } else if (level === 'medium') {
    confetti({
      particleCount: 60,
      spread: 75,
      origin: { y: 0.6 },
      colors: CONFETTI_COLORS
    });
  } else {
    confetti({
      particleCount: 25,
      spread: 55,
      origin: { y: 0.65 },
      colors: CONFETTI_COLORS
    });
  }
}

// ==================================================
// ====== UTIL LOG ======
// ==================================================
function log(msg, type = '') {
  const div = document.createElement('div');
  div.className = 'term-line' + (type ? ' ' + type : '');
  div.textContent = '> ' + msg;
  terminal.appendChild(div);
  terminal.scrollTop = terminal.scrollHeight;
}

function setStatus(text, color = 'green') {
  const colors = { green: '#4ec9b0', yellow: '#dcdcaa', red: '#f48771', blue: '#007acc' };
  const icon = $('statusIcon');
  if (icon) {
    icon.style.fill = colors[color] || colors.green;
    icon.style.stroke = colors[color] || colors.green;
  }
  statusText.textContent = text;
}

// ==================================================
// ====== CREATOR (Instagram) ======
// ==================================================
const creatorCard = $('creatorCard');
if (creatorCard) {
  creatorCard.onclick = () => {
    playIgSfx();
    log('Membuka Instagram @apap09_ ...', 'ok');
  };
}

// ==================================================
// ====== RESET FILE ======
// ==================================================
function resetFileState(silent = false) {
  state.materiText = '';
  state.fileName = '';
  state.kuisData = null;
  state.currentIndex = 0;
  state.jawabanUser = [];

  fileItem.hidden = true;
  fileName.textContent = '-';
  renderMateriPreview();
  refreshGenerateState();
  fileInput.value = '';
  statusSkor.textContent = 'Score: -';

  viewKuis.innerHTML = `<div class="welcome">
    <i data-lucide="graduation-cap" class="welcome-logo"></i>
    <h1>Nugas.AI</h1>
    <p class="welcome-sub">Upload file materi / soal untuk memulai</p>
    <div class="welcome-steps">
      <div class="step"><span class="step-num">1</span> Buka Garis 3 Sebelah Kiri Atas, Lalu Upload file materi</div>
      <div class="step"><span class="step-num">2</span> Klik <b>Generate Kuis</b></div>
      <div class="step"><span class="step-num">3</span> Kerjakan kuis</div>
    </div>
  </div>`;

  switchTab('kuis');

  if (!silent) setStatus('File dihapus', 'yellow');
  refreshIcons();
}

// ==================================================
// ====== TOMBOL HAPUS FILE ======
// ==================================================
fileRemove.onclick = (e) => {
  e.stopPropagation();
  e.preventDefault();
  playRemoveSfx();
  resetFileState();
  log('File dihapus. Silakan upload file baru.', 'warn');
  refreshIcons();
};

// ====== TAB SWITCHING ======
$('tabSoal').onclick = () => switchTab('kuis');
$('tabMateri').onclick = () => switchTab('materi');
function switchTab(tab) {
  if (tab === 'kuis') {
    $('tabSoal').classList.add('active');
    $('tabMateri').classList.remove('active');
    viewKuis.hidden = false;
    viewMateri.hidden = true;
    $('breadcrumb').textContent = 'nugas-ai › kuis.json';
  } else {
    $('tabMateri').classList.add('active');
    $('tabSoal').classList.remove('active');
    viewKuis.hidden = true;
    viewMateri.hidden = false;
    $('breadcrumb').textContent = 'nugas-ai › materi.txt';
  }
}

// ==================================================
// ====== MODE INPUT (Upload / Teks) ======
// ==================================================
const MIN_TEXT_LENGTH = 30;    // sama dengan batas minimal di backend
const MAX_TEXT_LENGTH = 25000; // sama dengan batas potong di backend

const modeUpload = $('modeUpload');
const modeText = $('modeText');
const textZone = $('textZone');
const materiInput = $('materiInput');
const textCounter = $('textCounter');
const textHint = $('textHint');
const inputHeader = $('inputHeader');

let inputMode = 'upload'; // 'upload' (default) | 'text'
let isGenerating = false;
let textWasReady = false;

// Materi yang dipakai saat generate, sesuai mode yang aktif
function getActiveMateri() {
  return inputMode === 'text' ? materiInput.value : state.materiText;
}

function isMateriReady() {
  if (inputMode === 'text') return materiInput.value.trim().length >= MIN_TEXT_LENGTH;
  return !!state.materiText;
}

function refreshGenerateState() {
  btnGenerate.disabled = isGenerating || !isMateriReady();
}

// Tab materi.txt ikut menampilkan materi dari mode yang aktif
function renderMateriPreview() {
  const text = getActiveMateri();
  if (text && text.trim()) {
    materiText.textContent = text;
  } else {
    materiText.textContent = inputMode === 'text'
      ? 'Belum ada materi yang diketik.'
      : 'Belum ada file/materi yang di-upload.';
  }
}

function updateTextMeta() {
  const len = materiInput.value.length;
  const ready = materiInput.value.trim().length >= MIN_TEXT_LENGTH;
  textCounter.textContent = len.toLocaleString('id-ID') + ' / ' + MAX_TEXT_LENGTH.toLocaleString('id-ID');
  textCounter.classList.toggle('full', len >= MAX_TEXT_LENGTH);
  textHint.textContent = ready ? 'Siap digenerate' : 'Minimal ' + MIN_TEXT_LENGTH + ' karakter';
  textHint.classList.toggle('ready', ready);
}

function handleTextInput() {
  updateTextMeta();
  renderMateriPreview();
  refreshGenerateState();

  const ready = materiInput.value.trim().length >= MIN_TEXT_LENGTH;
  if (ready && !textWasReady) {
    log('Teks materi siap. Klik "Generate Kuis" untuk memulai.', 'ok');
    setStatus('Teks siap', 'green');
  } else if (!ready && textWasReady) {
    setStatus('Siap', 'green');
  }
  textWasReady = ready;
}

function setInputMode(mode) {
  if (mode === inputMode) return;
  playClickSfx();
  inputMode = mode;
  const isText = mode === 'text';

  modeText.classList.toggle('active', isText);
  modeUpload.classList.toggle('active', !isText);
  modeText.setAttribute('aria-pressed', String(isText));
  modeUpload.setAttribute('aria-pressed', String(!isText));

  uploadZone.hidden = isText;
  textZone.hidden = !isText;
  inputHeader.textContent = isText ? 'INPUT TEKS' : 'UPLOAD FILE';
  fileItem.hidden = isText || !state.fileName;

  textWasReady = materiInput.value.trim().length >= MIN_TEXT_LENGTH;
  updateTextMeta();
  renderMateriPreview();
  refreshGenerateState();

  log('Mode input: ' + (isText ? 'teks' : 'upload file') + '.', 'dim');
  if (isText) materiInput.focus();
  refreshIcons();
}

// ====== TOGGLE BATCH ======
// Mati (default): semua soal dibuat dalam 1 panggilan AI, jadi tidak ada soal berulang antar batch.
// Nyala: dipecah per 10 soal; lebih tahan jawaban terpotong, tapi soal antar batch bisa berulang.
const batchToggle = $('batchToggle');
const batchDesc = $('batchDesc');
const BATCH_DESC_OFF = 'better off, on ngebikin soal duplikat tpi hemat token :>';
const BATCH_DESC_ON = 'Aktif: dipecah per 10 soal. Lebih tahan terpotong, tapi soal bisa berulang.';

batchToggle.onchange = () => {
  playClickSfx();
  batchToggle.setAttribute('aria-checked', String(batchToggle.checked));
  batchDesc.textContent = batchToggle.checked ? BATCH_DESC_ON : BATCH_DESC_OFF;
};

modeText.onclick = () => setInputMode('text');
modeUpload.onclick = () => setInputMode('upload');
materiInput.oninput = handleTextInput;

// ====== UPLOAD ======
uploadZone.onclick = () => fileInput.click();
uploadZone.ondragover = (e) => { e.preventDefault(); uploadZone.classList.add('dragover'); };
uploadZone.ondragleave = () => uploadZone.classList.remove('dragover');
uploadZone.ondrop = (e) => {
  e.preventDefault();
  uploadZone.classList.remove('dragover');
  if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
};
fileInput.onchange = (e) => { if (e.target.files[0]) handleFile(e.target.files[0]); };

async function handleFile(file) {
  const ext = file.name.split('.').pop().toLowerCase();
  if (!['pdf', 'docx', 'txt'].includes(ext)) {
    log('Format tidak didukung. Gunakan PDF/DOCX/TXT.', 'err');
    return;
  }

  resetFileState(true);

  log(`Membaca file: ${file.name}`, 'warn');
  setStatus('Membaca file...', 'yellow');

  try {
    let text = '';
    if (ext === 'pdf') text = await parsePDF(file);
    else if (ext === 'docx') text = await parseDOCX(file);
    else text = await file.text();

    if (!text || text.trim().length < 20) throw new Error('Isi file kosong atau tidak terbaca.');

    state.materiText = text;
    state.fileName = file.name;

    fileName.textContent = file.name;
    fileItem.hidden = false;
    materiText.textContent = text;

    btnGenerate.disabled = false;
    log(`File berhasil dibaca (${text.length} karakter).`, 'ok');
    log('Klik "Generate Kuis" untuk memulai.', 'dim');
    setStatus('File siap', 'green');
    refreshIcons();

    if (window.innerWidth <= 768) {
      sidebar.classList.remove('open');
      overlay.classList.remove('show');
    }
  } catch (err) {
    log(err.message, 'err');
    setStatus('Gagal baca file', 'red');
  }
}

async function parsePDF(file) {
  const buf = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
  let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map(x => x.str).join(' ') + '\n';
  }
  return text;
}

async function parseDOCX(file) {
  const buf = await file.arrayBuffer();
  const result = await mammoth.extractRawText({ arrayBuffer: buf });
  return result.value;
}

// ==================================================
// ====== GENERATE VIA WEBSOCKET (Cloudflare Durable Object) ======
// ==================================================
// Isi dengan alamat Worker, contoh: 'wss://nugas-ai-ws.NAMA-AKUN.workers.dev/ws'
// Kosongkan ('') untuk memakai /api/generate di Vercel seperti sebelumnya.
const GENERATE_WS_URL = 'wss://nugas-ai-ws.realsky625.workers.dev/ws';

const WS_OPEN_TIMEOUT_MS = 15000;     // batas menunggu koneksi tersambung
const WS_HEARTBEAT_MS = 25000;        // kirim "ping" supaya koneksi tidak dianggap diam
const WS_MAX_WAIT_MS = 15 * 60 * 1000; // batas total menunggu hasil

function generateViaWebSocket(payload) {
  return new Promise((resolve, reject) => {
    let ws;
    let finished = false;
    let heartbeat = null;
    let openTimer = null;
    let maxTimer = null;

    function finish(fn, value) {
      if (finished) return;
      finished = true;
      clearInterval(heartbeat);
      clearTimeout(openTimer);
      clearTimeout(maxTimer);
      try { ws.close(); } catch (e) { /* sudah tertutup */ }
      fn(value);
    }

    try {
      ws = new WebSocket(GENERATE_WS_URL);
    } catch (e) {
      return reject(new Error('Alamat WebSocket tidak valid.'));
    }

    openTimer = setTimeout(
      () => finish(reject, new Error('Tidak bisa tersambung ke server generate. Coba lagi.')),
      WS_OPEN_TIMEOUT_MS
    );
    maxTimer = setTimeout(
      () => finish(reject, new Error('Proses terlalu lama. Coba kurangi jumlah soal.')),
      WS_MAX_WAIT_MS
    );

    ws.onopen = () => {
      clearTimeout(openTimer);
      log('Tersambung ke server generate.', 'dim');
      ws.send(JSON.stringify({ type: 'generate', ...payload }));
      heartbeat = setInterval(() => {
        try { ws.send('ping'); } catch (e) { /* ditangani onclose */ }
      }, WS_HEARTBEAT_MS);
    };

    ws.onmessage = (ev) => {
      if (ev.data === 'pong') return;
      let msg;
      try { msg = JSON.parse(ev.data); } catch (e) { return; }

      if (msg.type === 'progress') {
        if (msg.info) log(msg.info, 'warn');
        if (msg.totalBatch > 1) {
          log(`Batch ${msg.batch}/${msg.totalBatch} (${msg.soalSelesai}/${msg.totalSoal} soal)...`, 'dim');
        }
        setStatus(`AI menganalisis... ${msg.soalSelesai}/${msg.totalSoal} soal`, 'yellow');
      } else if (msg.type === 'done') {
        finish(resolve, msg);
      } else if (msg.type === 'error') {
        finish(reject, new Error(msg.error || 'Gagal dari server.'));
      }
    };

    ws.onerror = () => finish(reject, new Error('Koneksi ke server generate bermasalah.'));
    ws.onclose = () => finish(reject, new Error('Koneksi terputus sebelum soal selesai dibuat. Coba lagi.'));
  });
}

// ====== GENERATE ======
btnGenerate.onclick = async () => {
  const jumlahSoal = parseInt($('jumlahSoal').value) || 10;
  const modelId = aiProvider.value || 'gemini-3.8-flash';
  const batch = batchToggle.checked;

  isGenerating = true;
  btnGenerate.disabled = true;
  btnGenerate.innerHTML = '<span class="spinner"></span> Memproses...';
  setStatus('AI menganalisis...', 'yellow');
  log(`Diproses ke model ${modelId}...`, 'warn');
  if (batch) log('Batch aktif: dipecah per 10 soal.', 'dim');

  try {
    let json;

    if (GENERATE_WS_URL) {
      // Jalur WebSocket (Cloudflare Durable Object): tidak kena batas durasi Vercel
      json = await generateViaWebSocket({ text: getActiveMateri(), jumlahSoal, provider: modelId, batch });
    } else {
      // Jalur lama (Vercel /api/generate)
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: getActiveMateri(), jumlahSoal, provider: modelId, batch })
      });

      const rawText = await res.text();

      try {
        json = JSON.parse(rawText);
      } catch (parseErr) {
        if (rawText.includes('An error') || rawText.includes('error occurred') || rawText.includes('FUNCTION_INVOCATION')) {
          throw new Error('Server timeout / overload. Tunggu 30 detik lalu coba lagi.');
        }
        throw new Error('Server balas format tidak dikenal. Coba lagi sebentar.');
      }

      if (!res.ok) throw new Error(json.error || 'Gagal dari server.');
    }

    state.kuisData = json.data;
    state.jumlahOpsi = json.data.jumlah_opsi || 5;
    state.currentIndex = 0;
    state.jawabanUser = [];

    log(`AI selesai via ${json.provider || modelId}! Mode: ${json.data.mode}`, 'ok');
    log(`${json.data.soal.length} soal berhasil dibuat.`, 'ok');
    if (json.data.mode === 'buat_dari_materi' && json.data.soal.length < jumlahSoal) {
      log(`Peringatan: AI hanya menghasilkan ${json.data.soal.length} dari ${jumlahSoal} soal. Coba generate lagi, atau aktifkan Batch.`, 'warn');
    }

    switchTab('kuis');
    renderQuiz();
    setStatus('Kuis siap', 'green');
  } catch (err) {
    log(err.message, 'err');
    setStatus('Gagal generate', 'red');
    viewKuis.innerHTML = `<div class="welcome">
      <i data-lucide="alert-triangle" class="welcome-logo" style="color:#dcdcaa;"></i>
      <h1>Gagal</h1>
      <p class="welcome-sub">${err.message}</p>
    </div>`;
    refreshIcons();
  } finally {
    isGenerating = false;
    refreshGenerateState();
    btnGenerate.innerHTML = '<i data-lucide="play"></i> Generate Kuis';
    refreshIcons();
  }
};

// ====== RENDER QUIZ ======
function renderQuiz() {
  const { soal, judul } = state.kuisData;
  const idx = state.currentIndex;
  const total = soal.length;
  const q = soal[idx];

  const keys = Object.keys(q.pilihan).sort();
  const progress = ((idx) / total) * 100;

  let html = `
    <div class="quiz-container">
      <div class="quiz-header">
        <div class="quiz-title">${judul || 'Kuis Latihan'}</div>
        <div class="quiz-progress">Soal ${idx + 1} / ${total}</div>
      </div>
      <div class="progress-bar"><div class="progress-fill" style="width:${progress}%"></div></div>
      <div class="question">${escapeHtml(q.pertanyaan)}</div>
      <div class="pilihan-list" id="pilihanList">
  `;

  keys.forEach(k => {
    html += `
      <div class="pilihan" data-key="${k}">
        <div class="pilihan-key">${k}</div>
        <div class="pilihan-text">${escapeHtml(q.pilihan[k])}</div>
      </div>
    `;
  });

  html += `</div><div id="penjelasanBox"></div>
    <div class="quiz-actions">
      <button class="btn" id="btnPrev" ${idx === 0 ? 'disabled' : ''}>
        <i data-lucide="chevron-left"></i> Sebelumnya
      </button>
      <button class="btn primary" id="btnNext" disabled>
        ${idx === total - 1 ? 'Selesai' : 'Selanjutnya'} <i data-lucide="chevron-right"></i>
      </button>
    </div></div>`;

  viewKuis.innerHTML = html;

  let selectedKey = state.jawabanUser[idx] || null;
  const pilihanEls = document.querySelectorAll('.pilihan');

  if (selectedKey) {
    pilihanEls.forEach(el => {
      const k = el.dataset.key;
      el.classList.add('disabled');
      if (k === q.jawaban_benar) el.classList.add('correct');
      else if (k === selectedKey) el.classList.add('wrong');
      if (k === selectedKey) el.classList.add('selected');
    });
    showPenjelasan(q);
    $('btnNext').disabled = false;
  }

  pilihanEls.forEach(el => {
    el.onclick = () => {
      if (selectedKey) return;
      selectedKey = el.dataset.key;
      state.jawabanUser[idx] = selectedKey;

      pilihanEls.forEach(p => {
        p.classList.add('disabled');
        if (p.dataset.key === q.jawaban_benar) p.classList.add('correct');
        else if (p.dataset.key === selectedKey) p.classList.add('wrong');
      });
      el.classList.add('selected');

      if (selectedKey === q.jawaban_benar) playCorrectSfx();
      else playWrongSfx();

      showPenjelasan(q);
      $('btnNext').disabled = false;
      updateSkorSementara();
      refreshIcons();
    };
  });

  $('btnPrev').onclick = () => {
    playClickSfx();
    if (idx > 0) { state.currentIndex--; renderQuiz(); }
  };
  $('btnNext').onclick = () => {
    playClickSfx();
    if (idx === total - 1) renderResult();
    else { state.currentIndex++; renderQuiz(); }
  };

  refreshIcons();
}

function showPenjelasan(q) {
  const box = $('penjelasanBox');
  if (q.penjelasan) {
    box.innerHTML = `<div class="penjelasan">
      <i data-lucide="lightbulb"></i>
      <div><b>Penjelasan:</b> ${escapeHtml(q.penjelasan)}</div>
    </div>`;
    refreshIcons();
  }
}

function updateSkorSementara() {
  const soal = state.kuisData.soal;
  let benar = 0;
  soal.forEach((q, i) => {
    if (state.jawabanUser[i] === q.jawaban_benar) benar++;
  });
  statusSkor.textContent = `Score: ${benar}/${soal.length}`;
}

// ==================================================
// ====== RESULT + CONFETTI + SFX ======
// ==================================================
function renderResult() {
  const soal = state.kuisData.soal;
  let benar = 0;
  soal.forEach((q, i) => {
    if (state.jawabanUser[i] === q.jawaban_benar) benar++;
  });
  const total = soal.length;
  const nilai = Math.round((benar / total) * 100);

  let icon = 'frown', color = '#f48771', msg = 'Perlu belajar lagi!';
  if (nilai >= 80) { icon = 'trophy'; color = '#dcdcaa'; msg = 'Luar biasa!'; }
  else if (nilai >= 60) { icon = 'thumbs-up'; color = '#4ec9b0'; msg = 'Bagus, terus tingkatkan!'; }

  viewKuis.innerHTML = `
    <div class="result">
      <i data-lucide="${icon}" class="result-emoji" style="color:${color};"></i>
      <h2>${msg}</h2>
      <div class="result-score">${nilai}</div>
      <div class="result-detail">Jawaban benar: ${benar} dari ${total}</div>
      <div class="quiz-actions" style="justify-content:center;">
        <button class="btn" id="btnReset"><i data-lucide="rotate-ccw"></i> Ulangi Kuis</button>
        <button class="btn primary" id="btnNew"><i data-lucide="upload"></i> Upload File Baru</button>
      </div>
    </div>
  `;

  statusSkor.textContent = `Score: ${benar}/${total} (${nilai})`;
  setStatus('Kuis selesai', 'green');
  log(`Kuis selesai. Skor: ${nilai} (${benar}/${total})`, 'ok');
  refreshIcons();

  if (nilai >= 80) {
    log('Sempurna! Confetti!', 'ok');
    playVictorySfx();
    playConfettiSfx();
    setTimeout(() => fireConfetti('high'), 150);
  } else if (nilai >= 60) {
    log('Bagus! Pertahankan!', 'ok');
    playVictorySfx();
    fireConfetti('medium');
  } else {
    log('Jangan menyerah, coba lagi!', 'warn');
    playSadSfx();
    fireConfetti('low');
  }

  $('btnReset').onclick = () => {
    playClickSfx();
    state.currentIndex = 0;
    state.jawabanUser = [];
    renderQuiz();
  };
  $('btnNew').onclick = () => {
    playClickSfx();
    resetFileState(true);
    log('Silakan upload file baru.', 'dim');
    setStatus('Siap', 'green');
    refreshIcons();
  };
}

// ====== UTIL ======
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ====== INIT ======
log('Nugas.AI v1 siap digunakan.', 'ok');
log('Menunggu file di-upload...', 'dim');
refreshIcons();
loadProviders();