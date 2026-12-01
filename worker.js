import { pipeline } from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.0';

let transcriber = null;
let loadedKey = null;

async function hasWebGPU() {
  try { return !!(navigator.gpu && await navigator.gpu.requestAdapter()); }
  catch { return false; }
}

async function load(model) {
  const gpu = await hasWebGPU();
  const key = model + (gpu ? ':gpu' : ':cpu');
  if (transcriber && loadedKey === key) return gpu;

  const progress_callback = (p) => {
    if (p.status === 'progress' && p.total) {
      self.postMessage({ type: 'download', file: p.file, loaded: p.loaded, total: p.total });
    }
  };

  self.postMessage({ type: 'status', text: 'Carregando modelo…' });
  try {
    transcriber = await pipeline('automatic-speech-recognition', model, gpu
      ? { device: 'webgpu', dtype: { encoder_model: 'fp32', decoder_model_merged: 'q4' }, progress_callback }
      : { device: 'wasm', dtype: 'q8', progress_callback });
    loadedKey = key;
    return gpu;
  } catch (e) {
    if (!gpu) throw e;
    // WebGPU falhou: cai para CPU
    transcriber = await pipeline('automatic-speech-recognition', model,
      { device: 'wasm', dtype: 'q8', progress_callback });
    loadedKey = model + ':cpu';
    return false;
  }
}

self.onmessage = async ({ data }) => {
  try {
    const gpu = await load(data.model);
    self.postMessage({ type: 'status', text: `Transcrevendo (${gpu ? 'GPU' : 'CPU'})… isso pode levar um tempo.` });

    const opts = {
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5,
      return_timestamps: true,
    };
    if (data.language) opts.language = data.language;

    const result = await transcriber(data.audio, opts);
    self.postMessage({ type: 'done', result });
  } catch (e) {
    self.postMessage({ type: 'error', message: e?.message || String(e) });
  }
};
