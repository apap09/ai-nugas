// Logika generate soal untuk Worker Cloudflare.
// Isi dasarnya sama dengan api/index.js di Vercel, bedanya:
//  - API key dibaca dari env (Cloudflare secrets), bukan process.env
//  - tidak ada batas 60 detik; timeout per panggilan AI diatur di bawah
//  - ada callback onProgress supaya browser tahu proses masih jalan
// File ini sengaja tidak meng-import apa pun dari Cloudflare, jadi bisa dites di Node.

// SAMA dengan GEMINI_MODELS / GROQ_MODELS di api/index.js. Kalau salah satu diubah, ubah dua-duanya.
export const GEMINI_MODELS = [
  'gemini-3.1-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-flash-latest'
];
export const GROQ_MODELS = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b'];

export const BATCH_SIZE = 10;
export const MAX_MATERI_CHARS = 25000;
export const MAX_SOAL = 50;

// Timeout per satu panggilan AI (ms). Di Vercel dulu 55000 (Gemini) dan 20000 (Groq).
const GEMINI_TIMEOUT_MS = 150000;
const GROQ_TIMEOUT_MS = 90000;

// Batas panjang jawaban AI per panggilan.
//  - BATCH: untuk 1 batch (maks 10 soal), sama seperti sebelumnya
//  - FULL : untuk mode tanpa batch, semua soal dalam 1 panggilan (50 soal bisa > 8.000 token)
const OUTPUT_TOKENS_BATCH = { gemini: 8192, groq: 8000 };
const OUTPUT_TOKENS_FULL = { gemini: 16384, groq: 16000 };

export function buildPrompt(materi, jumlahSoal) {
  return 'Kamu adalah AI pembuat soal ujian yang AKURAT dan TELITI.\n\n' +
    'TUGAS: Analisis materi berikut, lalu hasilkan soal kuis pilihan ganda.\n\n' +
    'ATURAN ANALISIS:\n' +
    '1. JIKA file berisi SOAL + PILIHAN GANDA + JAWABAN:\n' +
    '   -> Ekstrak PERSIS seperti di file\n' +
    '   -> Jumlah opsi jawaban IKUTI file\n' +
    '   -> WAJIB: Sertakan field "penjelasan" (1 kalimat singkat)\n\n' +
    '2. JIKA file berisi SOAL saja:\n' +
    '   -> Buatkan pilihan ganda A-E sendiri\n' +
    '   -> WAJIB: Sertakan field "penjelasan" (1 kalimat)\n\n' +
    '3. JIKA file berisi MATERI saja:\n' +
    '   -> Buatkan TEPAT ' + jumlahSoal + ' SOAL. Tidak kurang, tidak lebih.\n' +
    '   -> Setiap soal WAJIB punya field "penjelasan" (1 kalimat singkat)\n\n' +
    'FORMAT OUTPUT (HANYA JSON, tanpa markdown):\n' +
    '{\n' +
    '  "mode": "ekstrak" | "buat_soal" | "buat_dari_materi",\n' +
    '  "jumlah_opsi": 4 atau 5,\n' +
    '  "judul": "Judul singkat kuis",\n' +
    '  "soal": [\n' +
    '    {\n' +
    '      "pertanyaan": "Teks pertanyaan",\n' +
    '      "pilihan": { "A": "...", "B": "...", "C": "...", "D": "...", "E": "..." },\n' +
    '      "jawaban_benar": "B",\n' +
    '      "penjelasan": "Penjelasan singkat 1 kalimat"\n' +
    '    }\n' +
    '  ]\n' +
    '}\n\n' +
    'Jika opsi hanya 4, hilangkan key "E".\n\n' +
    'MATERI:\n"""\n' + materi + '\n"""\n';
}

// signal (opsional) = pembatalan dari luar, mis. saat browser menutup koneksi.
async function fetchWithTimeout(url, options, timeoutMs, signal) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const onOuterAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onOuterAbort, { once: true });
  }
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onOuterAbort);
  }
}

async function callGemini(prompt, model, key, signal, maxTokens = OUTPUT_TOKENS_BATCH.gemini) {
  if (!key) throw new Error('NO_KEY');
  const url = 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent?key=' + key;
  const response = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.4, responseMimeType: 'application/json', maxOutputTokens: maxTokens }
    })
  }, GEMINI_TIMEOUT_MS, signal);

  const rawText = await response.text();
  let data;
  try { data = JSON.parse(rawText); } catch (e) { throw new Error(model + ': non-JSON'); }

  if (!response.ok) {
    throw new Error(model + ': ' + ((data.error && data.error.message) || ('HTTP ' + response.status)));
  }

  const text = data.candidates && data.candidates[0] && data.candidates[0].content &&
    data.candidates[0].content.parts && data.candidates[0].content.parts[0] &&
    data.candidates[0].content.parts[0].text;
  if (!text) throw new Error(model + ': kosong');
  return text;
}

async function callGroq(prompt, model, key, signal, maxTokens = OUTPUT_TOKENS_BATCH.groq) {
  if (!key) throw new Error('NO_KEY');
  const response = await fetchWithTimeout('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
    body: JSON.stringify({
      model: model,
      messages: [
        { role: 'system', content: 'Kamu adalah AI pembuat soal yang hanya membalas JSON valid. WAJIB patuhi jumlah soal PERSIS.' },
        { role: 'user', content: prompt }
      ],
      temperature: 0.3,
      response_format: { type: 'json_object' },
      max_tokens: maxTokens
    })
  }, GROQ_TIMEOUT_MS, signal);

  const rawText = await response.text();
  let data;
  try { data = JSON.parse(rawText); } catch (e) { throw new Error(model + ': non-JSON'); }

  if (!response.ok) {
    throw new Error(model + ': ' + ((data.error && data.error.message) || ('HTTP ' + response.status)));
  }

  const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!text) throw new Error(model + ': kosong');
  return text;
}

// Urutan sama dengan api/index.js: Groq dulu, lalu Gemini. Hanya yang API key-nya ada.
export function getAvailableProviders(env) {
  const list = [];
  const groqKey = (env.GROQ_API_KEY || '').trim();
  const geminiKey = (env.GEMINI_API_KEY || '').trim();

  if (groqKey) {
    GROQ_MODELS.forEach(m => list.push({
      id: m, provider: 'Groq', kind: 'groq',
      fn: (prompt, signal, maxTokens) => callGroq(prompt, m, groqKey, signal, maxTokens)
    }));
  }
  if (geminiKey) {
    GEMINI_MODELS.forEach(m => list.push({
      id: m, provider: 'Gemini', kind: 'gemini',
      fn: (prompt, signal, maxTokens) => callGemini(prompt, m, geminiKey, signal, maxTokens)
    }));
  }
  return list;
}

export function parseAIResponse(raw) {
  try {
    return JSON.parse(raw);
  } catch (e) {
    let cleaned = raw.replace(/```json/g, '').replace(/```/g, '').trim();
    const start = cleaned.indexOf('{');
    if (start === -1) throw new Error('Format JSON tidak valid.');
    cleaned = cleaned.substring(start);

    try { return JSON.parse(cleaned); } catch (e2) {}

    const lastValidBrace = cleaned.lastIndexOf('}');
    if (lastValidBrace > 0) {
      let repaired = cleaned.substring(0, lastValidBrace + 1);
      for (let i = 0; i < 5; i++) {
        try {
          return JSON.parse(repaired + ']}');
        } catch (err) {
          repaired = repaired.substring(0, repaired.lastIndexOf('}'));
        }
      }
    }
    throw new Error('Format JSON dari AI terpotong dan tidak bisa diperbaiki.');
  }
}

// ====== RETRY + CADANGAN MODEL ======
// Gemini sering membalas 503 "high demand" sesaat, begitu juga 429 (batas kuota).
// Kalau satu batch gagal, dulu seluruh generate ikut gagal. Sekarang:
//  1. gangguan sementara ditunggu dulu dan dicoba ulang di model yang sama
//     (jeda 3, 8, 15, 30, 45 detik = sekitar 100 detik kesabaran, sudah termasuk cukup untuk
//     jendela kuota per menit). Tidak masalah lama karena Durable Object tidak dibatasi 60 detik.
//  2. baru kalau semua percobaan habis, batch itu dikerjakan model lain yang tersedia
const RETRY_DELAYS_MS = [3000, 8000, 15000, 30000, 45000];

// Jeda diacak +-15% supaya beberapa permintaan tidak mencoba ulang di detik yang sama.
function denganAcak(ms) {
  return Math.max(1, Math.round(ms * (0.85 + Math.random() * 0.3)));
}

export function isTransient(err) {
  const msg = String((err && err.message) || err);
  return /high demand|overload|over capacity|unavailable|temporar|rate limit|quota|too many|timeout|timed out|abort|non-JSON|kosong|HTTP (429|5\d\d)/i.test(msg);
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) return reject(new Error('Dibatalkan.'));
    const onAbort = () => { clearTimeout(timer); reject(new Error('Dibatalkan.')); };
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
  });
}

// tokens = { gemini, groq }: batas jawaban per jenis model (lihat OUTPUT_TOKENS_*)
async function panggilDenganCadangan({ prompt, utama, semua, signal, notify, retryDelays, tokens }) {
  const urutan = [utama, ...semua.filter(p => p.id !== utama.id)];
  let errTerakhir = null;

  for (let k = 0; k < urutan.length; k++) {
    const prov = urutan[k];

    for (let percobaan = 0; percobaan <= retryDelays.length; percobaan++) {
      if (signal && signal.aborted) throw new Error('Dibatalkan.');
      try {
        const text = await prov.fn(prompt, signal, tokens[prov.kind]);
        return { text, provider: prov };
      } catch (err) {
        errTerakhir = err;
        if (signal && signal.aborted) throw new Error('Dibatalkan.');
        if (!isTransient(err) || percobaan >= retryDelays.length) break;
        const tunggu = denganAcak(retryDelays[percobaan]);
        notify('Model ' + prov.id + ' sedang sibuk, menunggu ' + Math.round(tunggu / 1000) + ' detik lalu coba lagi (' + (percobaan + 1) + '/' + retryDelays.length + ')...');
        await sleep(tunggu, signal);
      }
    }

    if (urutan[k + 1]) {
      notify('Model ' + prov.id + ' masih belum bisa dipakai setelah menunggu, pindah ke ' + urutan[k + 1].id + '...');
    }
  }

  const detail = errTerakhir && errTerakhir.message ? ' (' + errTerakhir.message + ')' : '';
  throw new Error('Semua model sedang sibuk atau gagal. Coba lagi beberapa menit lagi.' + detail);
}

function lengkapiPenjelasan(soal) {
  soal.forEach(s => {
    if (!s.penjelasan || String(s.penjelasan).trim() === '') {
      s.penjelasan = 'Jawaban yang benar adalah ' + s.jawaban_benar + '.';
    }
  });
}

// Sama dengan generateWithBatching di api/index.js, ditambah onProgress dan signal.
// batch = false (default): semua soal dibuat dalam 1 panggilan AI, jadi tidak ada soal berulang antar batch.
// batch = true : dipecah per BATCH_SIZE soal; lebih tahan jawaban terpotong, tapi antar batch bisa berulang.
// onProgress({ batch, totalBatch, soalSelesai, totalSoal }) dipanggil sebelum dan sesudah tiap batch.
export async function generateWithBatching({ materi, jumlahSoal, modelId, env, batch = false, onProgress, signal, retryDelaysMs }) {
  const providers = getAvailableProviders(env);
  if (providers.length === 0) throw new Error('Tidak ada API key.');

  // Model tidak dikenal -> pakai model pertama yang tersedia (default di sisi browser sudah ditentukan Vercel).
  const utama = providers.find(p => p.id === modelId) || providers[0];
  let dipakai = utama; // model yang berhasil di batch terakhir
  const retryDelays = Array.isArray(retryDelaysMs) ? retryDelaysMs : RETRY_DELAYS_MS;
  const progress = typeof onProgress === 'function' ? onProgress : () => {};

  const ukuranBatch = batch ? BATCH_SIZE : jumlahSoal;
  const tokens = batch ? OUTPUT_TOKENS_BATCH : OUTPUT_TOKENS_FULL;

  const batches = [];
  let sisa = jumlahSoal;
  while (sisa > 0) {
    const n = Math.min(sisa, ukuranBatch);
    batches.push(n);
    sisa -= n;
  }

  const semuaSoal = [];
  let mode = 'buat_dari_materi';
  let judul = 'Kuis Latihan';
  let jumlahOpsi = 5;

  for (let i = 0; i < batches.length; i++) {
    if (signal && signal.aborted) throw new Error('Dibatalkan.');
    const n = batches[i];
    progress({ batch: i + 1, totalBatch: batches.length, soalSelesai: semuaSoal.length, totalSoal: jumlahSoal });

    const hasil = await panggilDenganCadangan({
      prompt: buildPrompt(materi, n),
      utama,
      semua: providers,
      signal,
      retryDelays,
      tokens,
      notify: (info) => progress({ batch: i + 1, totalBatch: batches.length, soalSelesai: semuaSoal.length, totalSoal: jumlahSoal, info })
    });
    dipakai = hasil.provider;
    const parsed = parseAIResponse(hasil.text);

    if (parsed.soal && Array.isArray(parsed.soal)) {
      semuaSoal.push(...parsed.soal.slice(0, n));
    }
    mode = parsed.mode || mode;
    judul = parsed.judul || judul;
    jumlahOpsi = parsed.jumlah_opsi || jumlahOpsi;

    progress({ batch: i + 1, totalBatch: batches.length, soalSelesai: semuaSoal.length, totalSoal: jumlahSoal });
  }

  if (semuaSoal.length > jumlahSoal) semuaSoal.splice(jumlahSoal);
  lengkapiPenjelasan(semuaSoal);

  return {
    data: { mode, jumlah_opsi: jumlahOpsi, judul, soal: semuaSoal },
    provider: dipakai.id,
    providerName: dipakai.provider
  };
}
