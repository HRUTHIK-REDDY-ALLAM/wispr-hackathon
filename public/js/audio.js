// Microphone recording and conversion to 16 kHz mono 16-bit WAV (base64),
// the format the speech-to-text service expects.

const TARGET_RATE = 16000;

export class MicError extends Error {}

function micErrorMessage(err) {
  if (!window.isSecureContext) return 'The microphone only works over HTTPS (or on localhost). Open the app with an https:// link.';
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return 'This browser cannot record audio. Please use Chrome on Android.';
  if (err?.name === 'NotAllowedError' || err?.name === 'SecurityError') return 'Microphone permission was blocked. Allow the microphone for this site in the browser settings, then try again.';
  if (err?.name === 'NotFoundError') return 'No microphone was found on this device.';
  return `Could not start the microphone (${err?.message || err}).`;
}

/**
 * Records from the microphone for up to `maxSeconds`.
 * Callbacks: onTick(secondsLeft), onLevel(0..1), onAutoStop().
 */
export class Recorder {
  constructor({ maxSeconds = 60, onTick = () => {}, onLevel = () => {}, onAutoStop = () => {} } = {}) {
    Object.assign(this, { maxSeconds, onTick, onLevel, onAutoStop });
    this.chunks = [];
    this.state = 'idle';
  }

  async start() {
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      throw new MicError(micErrorMessage());
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    } catch (err) {
      throw new MicError(micErrorMessage(err));
    }

    this.chunks = [];
    this.mediaRecorder = new MediaRecorder(this.stream);
    this.mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.stopped = new Promise((resolve) => { this.mediaRecorder.onstop = resolve; });
    this.mediaRecorder.start(250);
    this.startedAt = performance.now();
    this.state = 'recording';

    // Live level meter so the child can see the app is listening.
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      const source = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 512;
      source.connect(this.analyser);
      const buf = new Float32Array(this.analyser.fftSize);
      const loop = () => {
        if (this.state !== 'recording') return;
        this.analyser.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        this.onLevel(Math.min(1, Math.sqrt(sum / buf.length) * 6));
        this.raf = requestAnimationFrame(loop);
      };
      loop();
    } catch { /* the meter is optional */ }

    this.onTick(this.maxSeconds);
    this.timer = setInterval(() => {
      const elapsed = (performance.now() - this.startedAt) / 1000;
      const left = Math.max(0, Math.ceil(this.maxSeconds - elapsed));
      this.onTick(left);
      if (elapsed >= this.maxSeconds) this.onAutoStop();
    }, 250);
  }

  /** Stops recording and returns { base64, seconds, speechSeconds, hasSpeech }. */
  async stop() {
    if (this.state !== 'recording') throw new MicError('Not recording.');
    this.state = 'stopping';
    const wallSeconds = (performance.now() - this.startedAt) / 1000;
    this.cleanupTimers();
    if (this.mediaRecorder.state !== 'inactive') this.mediaRecorder.stop();
    await this.stopped;
    this.releaseMic();

    const blob = new Blob(this.chunks, { type: this.mediaRecorder.mimeType || 'audio/webm' });
    const samples = await decodeTo16k(blob);
    const speech = findSpeech(samples, TARGET_RATE);
    this.state = 'idle';
    return {
      base64: bytesToBase64(new Uint8Array(encodeWav(samples, TARGET_RATE))),
      seconds: Math.min(wallSeconds, samples.length / TARGET_RATE || wallSeconds),
      speechSeconds: speech.seconds,
      hasSpeech: speech.hasSpeech,
    };
  }

  cancel() {
    this.cleanupTimers();
    try { if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') this.mediaRecorder.stop(); } catch { /* ignore */ }
    this.releaseMic();
    this.state = 'idle';
  }

  cleanupTimers() {
    clearInterval(this.timer);
    cancelAnimationFrame(this.raf);
    this.onLevel(0);
  }

  releaseMic() {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }
}

/** Decodes the browser recording (webm/ogg/mp4) and resamples it to 16 kHz mono. */
async function decodeTo16k(blob) {
  const arrayBuffer = await blob.arrayBuffer();
  const AC = window.AudioContext || window.webkitAudioContext;
  const ctx = new AC();
  let decoded;
  try {
    decoded = await ctx.decodeAudioData(arrayBuffer);
  } catch {
    throw new MicError('Could not read the recording. Please try again.');
  } finally {
    ctx.close().catch(() => {});
  }
  const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const length = Math.max(1, Math.ceil(decoded.duration * TARGET_RATE));
  const offline = new OAC(1, length, TARGET_RATE);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start(0);
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0);
}

/**
 * Finds where speech starts and ends using simple loudness rules, so words per
 * minute uses the time the child was actually reading (not the silence before).
 */
export function findSpeech(samples, rate) {
  const frame = Math.round(rate * 0.03);
  const rms = [];
  for (let i = 0; i + frame <= samples.length; i += frame) {
    let sum = 0;
    for (let k = i; k < i + frame; k++) sum += samples[k] * samples[k];
    rms.push(Math.sqrt(sum / frame));
  }
  if (!rms.length) return { hasSpeech: false, seconds: 0 };
  const sorted = [...rms].sort((a, b) => a - b);
  const noise = sorted[Math.floor(sorted.length * 0.2)];
  const peak = sorted[sorted.length - 1];
  if (peak < 0.01) return { hasSpeech: false, seconds: 0 };
  const threshold = Math.max(0.008, noise * 2.5, peak * 0.08);
  const first = rms.findIndex((v) => v > threshold);
  let last = rms.length - 1;
  while (last > first && rms[last] <= threshold) last--;
  const seconds = ((last - first + 1) * frame) / rate + 0.3; // small allowance for word edges
  return { hasSpeech: first !== -1, seconds: Math.min(seconds, samples.length / rate) };
}

/** 16-bit PCM mono WAV file. */
export function encodeWav(samples, rate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  const str = (offset, s) => { for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i)); };
  str(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  str(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  let offset = 44;
  for (let i = 0; i < samples.length; i++, offset += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

function bytesToBase64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Sends a recording to our backend, which transcribes it with Groq through the Vaachak MCP server. */
export async function transcribe(base64, language) {
  let res;
  try {
    res = await fetch('/api/transcribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audio: base64, language }),
    });
  } catch {
    throw new Error('No internet connection to the server. Please check the network and try again.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Server error (${res.status}).`);
  return data.text || '';
}
