// Text-to-speech with the browser's built-in voices (no external service).

let voices = [];

function loadVoices() {
  if (!('speechSynthesis' in window)) return;
  voices = window.speechSynthesis.getVoices();
}
if ('speechSynthesis' in window) {
  loadVoices();
  window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
}

function pickVoice(bcp47) {
  const lang = bcp47.toLowerCase();
  const base = lang.split('-')[0];
  return voices.find((v) => v.lang.toLowerCase().replace('_', '-') === lang)
    || voices.find((v) => v.lang.toLowerCase().startsWith(base));
}

export function canSpeak() {
  return 'speechSynthesis' in window;
}

/** True when the device has a voice for this language (e.g. "te-IN"). */
export function hasVoice(bcp47) {
  loadVoices();
  return Boolean(pickVoice(bcp47));
}

/** Speaks text aloud. Resolves when finished (or straight away if speech is unavailable). */
export function speak(text, bcp47 = 'en-IN', { rate = 0.85 } = {}) {
  return new Promise((resolve) => {
    if (!canSpeak()) return resolve(false);
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = bcp47;
    const voice = pickVoice(bcp47);
    if (voice) u.voice = voice;
    u.rate = rate;
    let done = false;
    const finish = (ok) => { if (!done) { done = true; resolve(ok); } };
    u.onend = () => finish(true);
    u.onerror = () => finish(false);
    // Some Android browsers never fire onend; do not wait forever.
    setTimeout(() => finish(true), Math.min(20000, 1500 + text.length * 120));
    synth.speak(u);
  });
}

export function stopSpeaking() {
  if (canSpeak()) window.speechSynthesis.cancel();
}
