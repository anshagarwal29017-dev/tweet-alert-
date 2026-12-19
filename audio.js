// Task 2: record or upload audio, verify by email OTP, publish as a tweet.
// Limits here are for quick feedback; the server enforces every rule again.
import { initPage, api, $, t, toast, run, onSubmit, otpDialog } from '../shared/common.js';

await initPage({ active: 'audio' });
const limits = await api('/audio/config');
let selected = null; // File or recorded WAV blob
let uploadToken = null;
let recorder = null;

const status = $('#window-status');
status.textContent = t(limits.open ? 'audio.open' : 'err.AUDIO_WINDOW_CLOSED');
status.classList.add(limits.open ? 'ok' : 'warn');
$('#verify').disabled = !limits.open;

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const refresh = () => { $('#upload').disabled = !(selected && uploadToken && limits.open); };

function durationOf(url) {
  return new Promise((resolve) => {
    const probe = new Audio();
    probe.preload = 'metadata';
    probe.onloadedmetadata = () => resolve(probe.duration);
    probe.onerror = () => resolve(NaN);
    probe.src = url;
  });
}

async function select(blob, name) {
  selected = null;
  $('#preview-box').hidden = true;
  refresh();
  if (!/\.(mp3|wav|m4a)$/i.test(name)) return toast(t('err.AUDIO_UNSUPPORTED'), 'error');
  if (blob.size > limits.maxBytes) return toast(t('err.AUDIO_TOO_LARGE'), 'error');
  const url = URL.createObjectURL(blob);
  const duration = await durationOf(url);
  if (duration > limits.maxSeconds) return toast(t('err.AUDIO_TOO_LONG'), 'error');
  selected = { blob, name };
  $('#preview').src = url;
  $('#preview-box').hidden = false;
  $('#file-info').textContent = `${name} · ${(blob.size / 1048576).toFixed(1)} MB${Number.isFinite(duration) ? ` · ${clock(duration)}` : ''}`;
  refresh();
}

// Browsers record WebM or MP4, so recordings are converted to 16-bit mono WAV (a supported format).
async function toWav(blob) {
  const context = new AudioContext();
  const decoded = await context.decodeAudioData(await blob.arrayBuffer());
  await context.close();
  const rate = 32000;
  const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * rate), rate);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start();
  const samples = (await offline.startRendering()).getChannelData(0);
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at, s) => [...s].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  text(36, 'data'); view.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 0x7fff, true));
  return new Blob([view], { type: 'audio/wav' });
}

async function startRecording(button) {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { return toast(t('audio.micDenied'), 'error'); }
  const chunks = [];
  recorder = new MediaRecorder(stream);
  const started = Date.now();
  const timer = setInterval(() => {
    const seconds = (Date.now() - started) / 1000;
    $('#timer').textContent = clock(seconds);
    if (seconds >= limits.maxSeconds - 1) recorder.stop(); // stop just inside the limit
  }, 250);
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => run(button, async () => {
    clearInterval(timer);
    stream.getTracks().forEach((track) => track.stop());
    recorder = null;
    button.textContent = t('audio.record');
    button.closest('.card').classList.remove('recording');
    await select(await toWav(new Blob(chunks)), 'recording.wav');
  });
  recorder.start(1000);
  button.textContent = t('audio.stop');
  button.closest('.card').classList.add('recording');
}

$('#record').addEventListener('click', (e) => (recorder ? recorder.stop() : startRecording(e.target)));
$('#file').addEventListener('change', (e) => { const f = e.target.files[0]; if (f) select(f, f.name); });

$('#verify').addEventListener('click', (e) => run(e.target, async () => {
  const challenge = await api('/audio/otp', { method: 'POST' });
  const id = { challengeId: challenge.challengeId };
  const result = await otpDialog({
    challenge,
    verify: (code) => api('/audio/otp/verify', { method: 'POST', body: { ...id, code } }),
    resend: () => api('/audio/otp/resend', { method: 'POST', body: id }),
  });
  if (!result) return;
  uploadToken = result.uploadToken;
  $('#verify').disabled = true;
  $('#verify-status').textContent = t('audio.verified');
  refresh();
}));

onSubmit($('#publish'), async () => {
  const form = new FormData();
  form.append('text', $('#caption').value);
  form.append('audio', selected.blob, selected.name);
  await api('/audio/upload', { method: 'POST', body: form, headers: { 'X-Upload-Token': uploadToken } });
  uploadToken = selected = null;
  $('#verify').disabled = !limits.open;
  $('#publish').reset();
  $('#file').value = '';
  $('#preview-box').hidden = true;
  $('#verify-status').textContent = t('audio.needOtp');
  toast(t('audio.published'), 'success');
  refresh();
});
