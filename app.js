const $ = (id) => document.getElementById(id);
const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });

let audioBlob = null;
let lastResult = null;
const downloads = {};

// ---------- entrada de áudio ----------
function setAudio(blob, name) {
  audioBlob = blob;
  $('fileName').textContent = name;
  $('player').src = URL.createObjectURL(blob);
  $('player').hidden = false;
  $('go').disabled = false;
}

$('pick').onclick = () => $('file').click();
$('file').onchange = (e) => { const f = e.target.files[0]; if (f) setAudio(f, f.name); };

const drop = $('drop');
['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', e => { const f = e.dataTransfer.files[0]; if (f) setAudio(f, f.name); });

let recorder = null;
$('rec').onclick = async () => {
  if (recorder?.state === 'recording') { recorder.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const parts = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = e => parts.push(e.data);
    recorder.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      setAudio(new Blob(parts, { type: recorder.mimeType }), 'Gravação do microfone');
      $('rec').textContent = '⏺️ Gravar do microfone';
      $('rec').classList.remove('recording');
    };
    recorder.start();
    $('rec').textContent = '⏹️ Parar gravação';
    $('rec').classList.add('recording');
  } catch (e) {
    alert('Não foi possível acessar o microfone: ' + e.message);
  }
};

// ---------- decodificação para 16 kHz mono ----------
async function decode(blob) {
  const buf = await blob.arrayBuffer();
  const ctx = new AudioContext({ sampleRate: 16000 });
  const audio = await ctx.decodeAudioData(buf);
  ctx.close();
  if (audio.numberOfChannels === 1) return audio.getChannelData(0);
  const a = audio.getChannelData(0), b = audio.getChannelData(1);
  const mono = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) mono[i] = (a[i] + b[i]) / 2;
  return mono;
}

// ---------- status ----------
function status(text, pct) {
  $('status').hidden = false;
  $('statusText').textContent = text;
  const fill = $('barFill');
  if (pct == null) { fill.classList.add('indeterminate'); fill.style.width = ''; }
  else { fill.classList.remove('indeterminate'); fill.style.width = pct + '%'; }
}

// ---------- transcrição ----------
$('go').onclick = async () => {
  if (!audioBlob) return;
  $('go').disabled = true;
  try {
    status('Lendo o áudio…', null);
    const audio = await decode(audioBlob);
    worker.postMessage({ audio, model: $('model').value, language: $('lang').value }, [audio.buffer]);
  } catch (e) {
    status('Erro ao ler o arquivo: ' + e.message, 0);
    $('go').disabled = false;
  }
};

worker.onmessage = ({ data }) => {
  if (data.type === 'download') {
    downloads[data.file] = data;
    const all = Object.values(downloads);
    const loaded = all.reduce((s, d) => s + d.loaded, 0);
    const total = all.reduce((s, d) => s + d.total, 0);
    status(`Baixando modelo… ${(loaded / 1e6).toFixed(0)} / ${(total / 1e6).toFixed(0)} MB`, (loaded / total) * 100);
  } else if (data.type === 'status') {
    status(data.text, null);
  } else if (data.type === 'done') {
    lastResult = data.result;
    render();
    status('✅ Pronto!', 100);
    $('go').disabled = false;
  } else if (data.type === 'error') {
    status('❌ Erro: ' + data.message, 0);
    $('go').disabled = false;
  }
};

// ---------- saída ----------
const fmt = (s, sep = '.') => {
  s = Math.max(0, s || 0);
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), sec = Math.floor(s % 60);
  const ms = Math.round((s % 1) * 1000);
  const p = (n, l = 2) => String(n).padStart(l, '0');
  return sep === ',' ? `${p(h)}:${p(m)}:${p(sec)},${p(ms, 3)}`
                     : (h ? `${p(h)}:` : '') + `${p(m)}:${p(sec)}`;
};

function chunks() {
  return (lastResult?.chunks || []).filter(c => c.text.trim());
}

function render() {
  const c = chunks();
  $('out').value = $('stamps').checked && c.length
    ? c.map(x => `[${fmt(x.timestamp[0])}] ${x.text.trim()}`).join('\n')
    : (lastResult?.text || '').trim();
  $('resultCard').hidden = false;
}
$('stamps').onchange = () => { if (lastResult) render(); };

function srt() {
  return chunks().map((x, i) => {
    const [a, b] = x.timestamp;
    return `${i + 1}\n${fmt(a, ',')} --> ${fmt(b ?? a + 3, ',')}\n${x.text.trim()}\n`;
  }).join('\n');
}

function save(text, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  a.download = name;
  a.click();
}
const baseName = () => ($('fileName').textContent || 'transcricao').replace(/\.[^.]+$/, '');

$('copy').onclick = async () => {
  await navigator.clipboard.writeText($('out').value);
  $('copy').textContent = '✔️ Copiado';
  setTimeout(() => $('copy').textContent = '📋 Copiar', 1500);
};
$('dlTxt').onclick = () => save($('out').value, baseName() + '.txt');
$('dlSrt').onclick = () => save(srt(), baseName() + '.srt');
