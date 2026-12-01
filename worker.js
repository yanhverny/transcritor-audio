import { pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.0';

const SR = 16000;          // taxa de amostragem do Whisper
const MAX = 30 * SR;       // pedaço máximo (30 s)
const MIN = 20 * SR;       // procura um silêncio entre 20 s e 30 s para cortar

let transcriber = null;
let loadedKey = null;
let usingGPU = false;

async function hasWebGPU() {
  try { return !!(navigator.gpu && await navigator.gpu.requestAdapter()); }
  catch { return false; }
}

const progress_callback = (p) => {
  if (p.status === 'progress' && p.total) {
    self.postMessage({ type: 'download', file: p.file, loaded: p.loaded, total: p.total });
  }
};

async function loadCPU(model) {
  transcriber = await pipeline('automatic-speech-recognition', model,
    { device: 'wasm', dtype: 'q8', progress_callback });
  loadedKey = model + ':cpu';
  usingGPU = false;
}

async function load(model, allowGPU) {
  const gpu = allowGPU && await hasWebGPU();
  const key = model + (gpu ? ':gpu' : ':cpu');
  if (transcriber && loadedKey === key) return;
  if (transcriber) { try { await transcriber.dispose(); } catch {} transcriber = null; }

  self.postMessage({ type: 'status', text: 'Carregando modelo…' });
  if (!gpu) return loadCPU(model);
  try {
    transcriber = await pipeline('automatic-speech-recognition', model, {
      device: 'webgpu',
      dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' },
      progress_callback,
    });
    loadedKey = key;
    usingGPU = true;
  } catch {
    await loadCPU(model);   // WebGPU falhou: usa a CPU
  }
}

// Acha o ponto mais silencioso entre `from` e `to` para não cortar palavras no meio
function quietestPoint(audio, from, to) {
  const win = SR / 10; // janelas de 100 ms
  let best = to, bestE = Infinity;
  for (let i = from; i + win <= to; i += win) {
    let e = 0;
    for (let j = i; j < i + win; j += 4) e += audio[j] * audio[j];
    if (e < bestE) { bestE = e; best = i + win / 2; }
  }
  return Math.floor(best);
}

function rms(seg) {
  let s = 0;
  for (let i = 0; i < seg.length; i += 8) s += seg[i] * seg[i];
  return Math.sqrt(s / (seg.length / 8));
}

self.onmessage = async ({ data }) => {
  const { audio, model, language, allowGPU } = data;
  try {
    await load(model, allowGPU);
    const total = audio.length;
    const t0 = performance.now();
    let start = 0;

    while (start < total) {
      let end = Math.min(start + MAX, total);
      if (end < total) end = quietestPoint(audio, start + MIN, end);
      const seg = audio.subarray(start, end);
      const offset = start / SR;

      const pct = (start / total) * 100;
      const elapsed = (performance.now() - t0) / 1000;
      const eta = start > 0 ? elapsed * (total - start) / start : null;
      self.postMessage({ type: 'progress', pct, eta, gpu: usingGPU });

      if (rms(seg) > 0.002) {   // pula trechos em silêncio (evita o Whisper "inventar" texto)
        const opts = { task: 'transcribe', return_timestamps: true };
        if (language) opts.language = language;
        const out = await transcriber(seg, opts);
        const dur = seg.length / SR;
        const chunks = (out.chunks?.length ? out.chunks : [{ timestamp: [0, dur], text: out.text }])
          .filter(c => c.text && c.text.trim())
          .map(c => ({
            text: c.text,
            timestamp: [offset + (c.timestamp[0] ?? 0), offset + Math.min(c.timestamp[1] ?? dur, dur)],
          }));
        self.postMessage({ type: 'chunks', chunks });
      }
      start = end;
    }
    self.postMessage({ type: 'done' });
  } catch (e) {
    self.postMessage({ type: 'error', message: e?.message || String(e) });
  }
};
