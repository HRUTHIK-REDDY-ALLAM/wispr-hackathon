// Vaachak: screens and flow. Plain JavaScript, no framework.

import { LANGUAGES, LEVELS, LEVEL_INFO, EXPECTED_LEVEL, PASSAGES, PRACTICE } from './data.js';
import { scoreReading, decideLevel, checkAnswer, checkPractice, passageWords, levelRank } from './scoring.js';
import { Recorder, transcribe } from './audio.js';
import { speak, stopSpeaking, hasVoice, canSpeak } from './speech.js';
import * as store from './storage.js';

const app = document.getElementById('app');
let speechServiceReady = true;
let speechServiceMessage = ''; // why it is not ready, from /api/health
let leaveScreen = null; // cleanup for the current screen (e.g. stop the microphone)

// ---------- Small helpers ----------

const $ = (sel, root = app) => root.querySelector(sel);
const $$ = (sel, root = app) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICONS = {
  mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10v1a7 7 0 0 0 14 0v-1"/><path d="M12 18v4"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  speaker: '<path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  next: '<path d="M9 18l6-6-6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  retry: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  download: '<path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M5 21h14"/>',
  book: '<path d="M2 4h7a3 3 0 0 1 3 3v13a2 2 0 0 0-2-2H2z"/><path d="M22 4h-7a3 3 0 0 0-3 3v13a2 2 0 0 1 2-2h8z"/>',
  alert: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
  up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
  down: '<path d="M12 5v14M19 12l-7 7-7-7"/>',
};
const icon = (name, cls = '') => `<svg class="ic ${name === 'stop' ? 'fill' : ''} ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2600);
}

function levelBadge(level, big = false) {
  if (!level) return '<span class="badge badge-none">Not tested</span>';
  const info = LEVEL_INFO[level];
  return `<span class="badge ${big ? 'badge-big' : ''}" style="--c:${info.color};--bg-c:${info.soft}">${esc(level)}</span>`;
}

const AVATAR_COLOURS = [['#ccfbf1', '#115e59'], ['#fef3c7', '#92400e'], ['#e0e7ff', '#3730a3'], ['#fce7f3', '#9d174d'], ['#dcfce7', '#166534'], ['#ffedd5', '#9a3412']];
function avatar(name, big = false) {
  const initials = name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase();
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const [bg, c] = AVATAR_COLOURS[h % AVATAR_COLOURS.length];
  return `<span class="avatar ${big ? 'big' : ''}" style="--av-bg:${bg};--av-c:${c}" aria-hidden="true">${esc(initials)}</span>`;
}

const formatDate = (iso) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const passageById = (id) => PASSAGES.find((p) => p.id === id);
const findPassage = (lang, grade) => PASSAGES.find((p) => p.language === lang && p.grade === grade);

function needsHelp(student) {
  if (!student.level) return false;
  return levelRank(student.level) < levelRank(EXPECTED_LEVEL[student.grade]);
}

function speechBanner() {
  if (speechServiceReady) return '';
  const why = speechServiceMessage
    ? esc(speechServiceMessage)
    : "The speech service is not set up yet. Add <code>GROQ_API_KEY</code> to the server's environment (the <code>.env</code> file, or Environment Variables in Vercel) and restart or redeploy it.";
  return `<div class="banner warn">${icon('alert')}<span>Recordings cannot be scored right now. ${why}</span></div>`;
}

// Per-device preferences (text size, last practice language).
const prefs = (() => {
  let p = {};
  try { p = JSON.parse(localStorage.getItem('vaachak.prefs')) || {}; } catch { /* ignore */ }
  return {
    get: (k, d) => (k in p ? p[k] : d),
    set: (k, v) => { p[k] = v; try { localStorage.setItem('vaachak.prefs', JSON.stringify(p)); } catch { /* ignore */ } },
  };
})();

// Keep the screen on while a child is reading.
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && 'wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen');
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* not supported */ }
}

// ---------- Microphone panel (shared by test, question and practice) ----------

/**
 * Shows a big mic button. Tap to record, tap again (or wait for the time limit)
 * to stop. The audio is sent to Groq speech-to-text, then `onText(text, recording)` runs.
 */
function micPanel(dock, { language, maxSeconds, prompt, onText, allowEmpty = false }) {
  let recorder = null;
  let finishing = false;

  const ready = (msg = prompt) => {
    dock.innerHTML = `
      <p class="dock-msg">${esc(msg)}</p>
      <button class="mic" type="button" aria-label="Start recording">${icon('mic')}</button>
      <span class="mic-label">Tap to start · up to ${maxSeconds} seconds</span>`;
    $('.mic', dock).onclick = start;
  };

  const scoring = (step) => {
    dock.innerHTML = `
      <div class="status scoring" role="status"><span class="spinner"></span><strong>Scoring…</strong></div>
      <p class="dock-msg">${esc(step)}</p>`;
  };

  const fail = (msg, onContinue) => {
    dock.innerHTML = `
      <div class="status error" role="alert">${esc(msg)}</div>
      <button class="btn btn-primary btn-block" type="button" data-act="retry">${icon('retry')} Try again</button>
      ${onContinue ? '<button class="btn btn-ghost btn-block" type="button" data-act="continue">Continue anyway</button>' : ''}`;
    $('[data-act=retry]', dock).onclick = () => ready();
    if (onContinue) $('[data-act=continue]', dock).onclick = onContinue;
  };

  async function start() {
    if (!speechServiceReady) return fail('The speech service is not set up. Ask the administrator to add the Groq API key.');
    stopSpeaking();
    recorder = new Recorder({
      maxSeconds,
      onTick: (left) => { const c = $('.count', dock); if (c) c.textContent = left; },
      onLevel: (v) => { const m = $('.meter span', dock); if (m) m.style.transform = `scaleX(${v})`; },
      onAutoStop: () => finish(),
    });
    try {
      await recorder.start();
    } catch (err) {
      return fail(err.message);
    }
    keepAwake(true);
    dock.innerHTML = `
      <div class="status listening" role="status"><span class="pulse"></span><strong>Listening…</strong>
        <span class="count-wrap"><span class="count">${maxSeconds}</span> s</span></div>
      <div class="meter" aria-hidden="true"><span></span></div>
      <button class="mic mic-stop" type="button" aria-label="Stop recording">${icon('stop')}</button>
      <span class="mic-label">Tap when finished</span>`;
    $('.mic', dock).onclick = finish;
  }

  async function finish() {
    if (finishing || recorder?.state !== 'recording') return;
    finishing = true;
    keepAwake(false);
    scoring('Preparing the recording…');
    try {
      const rec = await recorder.stop();
      if (!rec.hasSpeech) throw new Error('We could not hear anything. Check the microphone, then speak a little louder.');
      scoring('Turning speech into text…');
      const text = (await transcribe(rec.base64, language)).trim();
      if (!text && !allowEmpty) throw new Error('No words were recognised. Please try again and speak clearly.');
      if (!text && allowEmpty) {
        fail('No words were recognised. Try again, or continue to score this as no words read.', () => onText('', rec));
        return;
      }
      scoring('Checking the words…');
      await onText(text, rec);
    } catch (err) {
      fail(err.message);
    } finally {
      finishing = false;
    }
  }

  ready();
  return { ready, cancel: () => { recorder?.cancel(); keepAwake(false); } };
}

// ---------- Screens ----------

function renderStudents() {
  const { students } = store.loadClass();
  app.innerHTML = `
    ${speechBanner()}
    <div class="screen-head"><h1>My class</h1><span class="muted">${students.length} students</span></div>
    <ul class="list">
      ${students.map((s) => `
        <li><a class="student-row" href="#/student/${esc(s.id)}">
          ${avatar(s.name)}
          <span class="who"><strong>${esc(s.name)}</strong><span class="muted">Class ${s.grade} · ${esc(LANGUAGES[s.language].label)}</span></span>
          ${levelBadge(s.level)}
        </a></li>`).join('')}
    </ul>
    <details class="card add-student" style="margin-top:14px">
      <summary>${icon('plus')} Add a student</summary>
      <form class="form" id="addForm">
        <label>Name <input name="name" required maxlength="40" autocomplete="off" placeholder="Child's name"></label>
        <div class="row2">
          <label>Class <select name="grade">${[1, 2, 3, 4, 5].map((g) => `<option value="${g}">Class ${g}</option>`).join('')}</select></label>
          <label>Language <select name="language">${Object.values(LANGUAGES).map((l) => `<option value="${l.code}">${l.label}</option>`).join('')}</select></label>
        </div>
        <button class="btn btn-primary btn-block" type="submit">Add student</button>
      </form>
    </details>`;

  $('#addForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = new FormData(e.target);
    const name = String(f.get('name')).trim().replace(/\s+/g, ' ');
    if (!name) return;
    const s = store.addStudent({ name, grade: Number(f.get('grade')), language: f.get('language') });
    toast(`${s.name} added`);
    location.hash = `#/student/${s.id}`;
  });
}

function renderStudent(id) {
  const s = store.getStudent(id);
  if (!s) return goHome();
  const expected = EXPECTED_LEVEL[s.grade];
  const help = needsHelp(s);
  app.innerHTML = `
    <div class="screen-head"><a class="back" href="#/" aria-label="Back to students">${icon('back')}</a><h1>Student</h1></div>
    <section class="card">
      <div class="profile">
        ${avatar(s.name, true)}
        <div class="who"><strong>${esc(s.name)}</strong><span class="muted">Class ${s.grade} · ${esc(LANGUAGES[s.language].label)}</span></div>
      </div>
      <div class="level-box">
        <div>
          <div class="muted small">Reading level</div>
          ${levelBadge(s.level, true)}
          <div class="muted small" style="margin-top:4px">${s.level ? esc(LEVEL_INFO[s.level].about) : 'Do a reading test to find the level.'}</div>
        </div>
        ${s.level ? (help
          ? `<span class="flag help">${icon('alert')} Needs help · expected ${esc(expected)}</span>`
          : `<span class="flag ok">${icon('check')} On track</span>`) : ''}
      </div>
    </section>
    <div class="stack">
      <a class="btn btn-primary btn-lg btn-block" href="#/test/${esc(s.id)}">${icon('mic')} Start reading test</a>
      <a class="btn btn-soft btn-block" href="#/practice/${esc(s.id)}">${icon('book')} Practice (${esc(s.level || 'Beginner')} level)</a>
    </div>
    <div class="section-label">Past checks</div>
    <section class="card">
      ${s.history.length ? s.history.map((r) => {
        const p = passageById(r.passageId);
        return `<a class="history-row" href="#/result/${esc(s.id)}/${esc(r.id)}">
          <span class="who"><strong lang="${p?.language || 'en'}">${esc(p?.title || r.passageId)}</strong>
          <span class="nums">${formatDate(r.date)} · ${r.wcpm} words/min · ${r.accuracy}%</span></span>
          ${levelBadge(r.level)}</a>`;
      }).join('') : '<p class="muted" style="margin:0">No checks yet.</p>'}
    </section>
    <button class="btn-danger-text" id="remove">Remove student</button>`;

  $('#remove').onclick = () => {
    if (confirm(`Remove ${s.name} and all of their results from this phone?`)) {
      store.removeStudent(s.id);
      toast('Student removed');
      goHome();
    }
  };
}

// ----- Reading test: pick passage → read → question → result -----

function renderTest(id) {
  const student = store.getStudent(id);
  if (!student) return goHome();
  document.body.classList.add('focus');
  const st = { student, lang: student.language, grade: student.grade, passage: null, reading: null, answer: null, mic: null };
  leaveScreen = () => { st.mic?.cancel(); stopSpeaking(); };
  drawPick(st);
}

function drawPick(st) {
  st.mic?.cancel();
  st.passage = findPassage(st.lang, st.grade);
  const p = st.passage;
  app.innerHTML = `
    ${speechBanner()}
    <div class="screen-head"><a class="back" href="#/student/${esc(st.student.id)}" aria-label="Back">${icon('back')}</a><h1>Reading test</h1></div>
    <p class="muted" style="margin-top:-6px">For <strong style="color:var(--ink)">${esc(st.student.name)}</strong> · choose a passage</p>
    <div class="section-label">Language</div>
    <div class="seg" role="group" aria-label="Language">
      ${Object.values(LANGUAGES).map((l) => `<button type="button" data-lang="${l.code}" class="${l.code === st.lang ? 'on' : ''}" aria-pressed="${l.code === st.lang}">${l.label}</button>`).join('')}
    </div>
    <div class="section-label">Passage for class</div>
    <div class="chips" role="group" aria-label="Class">
      ${[1, 2, 3, 4, 5].map((g) => `<button type="button" class="chip ${g === st.grade ? 'on' : ''}" data-grade="${g}" aria-pressed="${g === st.grade}">${g}</button>`).join('')}
    </div>
    <section class="card" style="margin-top:16px">
      <div class="muted small">${LANGUAGES[p.language].english} · Class ${p.grade} · ${passageWords(p.text, p.language).length} words</div>
      <h2 lang="${p.language}" style="margin:4px 0 0">${esc(p.title)}</h2>
      <p class="preview" lang="${p.language}">${esc(p.text)}</p>
    </section>
    <button class="btn btn-primary btn-lg btn-block" id="go">Show passage ${icon('next')}</button>`;

  $$('[data-lang]').forEach((b) => { b.onclick = () => { st.lang = b.dataset.lang; drawPick(st); }; });
  $$('[data-grade]').forEach((b) => { b.onclick = () => { st.grade = Number(b.dataset.grade); drawPick(st); }; });
  $('#go').onclick = () => drawRead(st);
}

function drawRead(st) {
  const p = st.passage;
  const size = prefs.get('textSize', 1.6);
  app.innerHTML = `
    <div class="screen-head"><button class="back" type="button" id="backPick" aria-label="Back to passages">${icon('back')}</button><h1 lang="${p.language}">${esc(p.title)}</h1></div>
    <div class="read-meta">
      <span>${esc(st.student.name)} · Class ${p.grade}</span>
      <span class="size-ctl"><button type="button" data-size="-1" aria-label="Smaller text">A−</button><button type="button" data-size="1" aria-label="Bigger text">A+</button></span>
    </div>
    <article class="passage" lang="${p.language}" style="font-size:${size}rem">${esc(p.text)}</article>
    <div class="dock sticky" id="dock"></div>`;

  $('#backPick').onclick = () => drawPick(st);
  $$('[data-size]').forEach((b) => {
    b.onclick = () => {
      const next = Math.min(2.6, Math.max(1.1, prefs.get('textSize', 1.6) + Number(b.dataset.size) * 0.2));
      prefs.set('textSize', Math.round(next * 10) / 10);
      $('.passage').style.fontSize = `${next}rem`;
    };
  });

  st.mic = micPanel($('#dock'), {
    language: p.language,
    maxSeconds: 60,
    prompt: 'Child: tap the mic and read the passage aloud.',
    allowEmpty: true,
    onText: (text, rec) => {
      // Use the time the child was actually speaking, not leading silence.
      const seconds = Math.max(3, rec.speechSeconds || rec.seconds);
      st.reading = { ...scoreReading(p, text, seconds), transcript: text };
      drawQuestion(st);
    },
  });
}

function drawQuestion(st) {
  const p = st.passage;
  const r = st.reading;
  const tts = LANGUAGES[p.language].tts;
  const voiceMissing = canSpeak() && window.speechSynthesis.getVoices().length > 0 && !hasVoice(tts);
  app.innerHTML = `
    <div class="screen-head"><h1>Question</h1></div>
    <div class="step-done">${icon('check')} Reading done: ${r.correct} of ${r.total} words correct</div>
    <section class="card">
      <p class="q-text" lang="${p.language}">${esc(p.question)}</p>
      <button class="btn btn-soft btn-block" type="button" id="hearQ">${icon('speaker')} Hear the question</button>
      ${!canSpeak() || voiceMissing ? `<p class="muted small" style="margin:10px 0 0">This phone has no ${LANGUAGES[p.language].english} voice. Please read the question to the child.</p>` : ''}
    </section>
    <div id="answer"></div>
    <div class="dock" id="dock"></div>
    <button class="btn btn-ghost btn-block" type="button" id="skipQ">Skip the question</button>`;

  $('#hearQ').onclick = () => speak(p.question, tts);
  $('#skipQ').onclick = () => { st.answer = { transcript: '', correct: null }; finishTest(st); };
  setTimeout(() => speak(p.question, tts), 300);

  st.mic = micPanel($('#dock'), {
    language: p.language,
    maxSeconds: 20,
    prompt: 'Child: tap the mic and say your answer.',
    onText: (text) => {
      st.answer = { transcript: text, correct: checkAnswer(text, p.answers, p.language).correct, changedByTeacher: false };
      drawAnswer(st);
    },
  });
}

function drawAnswer(st) {
  const a = st.answer;
  $('#answer').innerHTML = `
    <div class="verdict ${a.correct ? 'good' : 'bad'}" role="status">${icon(a.correct ? 'check' : 'x')} ${a.correct ? 'Correct answer' : 'Not correct'}</div>
    <p class="heard">Heard: “<span lang="${st.passage.language}">${esc(a.transcript)}</span>”</p>
    <p class="override muted">Teacher: <button class="linkish" type="button" id="flip">mark as ${a.correct ? 'not correct' : 'correct'}</button></p>`;
  $('#dock').innerHTML = `
    <button class="btn btn-primary btn-lg btn-block" type="button" id="toResult">See result ${icon('next')}</button>
    <button class="btn btn-ghost btn-block" type="button" id="again">${icon('mic')} Record the answer again</button>`;
  $('#skipQ').hidden = true;
  $('#flip').onclick = () => { a.correct = !a.correct; a.changedByTeacher = true; drawAnswer(st); };
  $('#toResult').onclick = () => finishTest(st);
  $('#again').onclick = () => drawQuestion(st);
}

function finishTest(st) {
  const p = st.passage;
  const r = st.reading;
  const answerCorrect = st.answer?.correct ?? null;
  const level = decideLevel({ ...r, answerCorrect, language: p.language, passageGrade: p.grade });
  const code = { correct: 'c', wrong: 'w', skipped: 's', notReached: 'n' };
  const result = {
    id: `r${Date.now().toString(36)}`,
    date: new Date().toISOString(),
    passageId: p.id,
    transcript: r.transcript,
    statuses: r.words.map((w) => code[w.status]).join(''),
    total: r.total, correct: r.correct, wrong: r.wrong, skipped: r.skipped, notReached: r.notReached, extra: r.extra,
    seconds: r.seconds, wcpm: r.wcpm, accuracy: r.accuracy,
    answerTranscript: st.answer?.transcript || '',
    answerCorrect,
    answerChangedByTeacher: Boolean(st.answer?.changedByTeacher),
    level,
    previousLevel: st.student.level,
  };
  store.addResult(st.student.id, result);
  location.hash = `#/result/${st.student.id}/${result.id}`;
}

// ----- Result -----

const STATUS_FROM_CODE = { c: 'correct', w: 'wrong', s: 'skipped', n: 'notReached' };

function resultSummary(student, r) {
  const q = r.answerCorrect === true ? 'The answer to the question was correct.'
    : r.answerCorrect === false ? 'The answer to the question was not correct.' : 'The question was skipped.';
  return `${student.name} read ${r.correct ?? '?'} words correctly in ${r.seconds ?? '?'} seconds. `
    + `That is ${r.wcpm} words correct per minute, with ${r.accuracy} percent accuracy. ${q} `
    + `Reading level: ${r.level}. ${LEVEL_INFO[r.level].about}.`;
}

function renderResult(studentId, resultId) {
  const s = store.getStudent(studentId);
  const r = s?.history.find((h) => h.id === resultId);
  if (!r) return goHome();
  const p = passageById(r.passageId);
  const words = r.statuses && p
    ? passageWords(p.text, p.language).map((w, k) => ({ ...w, status: STATUS_FROM_CODE[r.statuses[k]] || 'notReached' }))
    : null;

  let change = 'First reading check';
  if (r.previousLevel) {
    const diff = levelRank(r.level) - levelRank(r.previousLevel);
    change = diff > 0 ? `${icon('up')} Up from ${esc(r.previousLevel)}` : diff < 0 ? `${icon('down')} Down from ${esc(r.previousLevel)}` : `Same level as last time`;
  }
  if (r.sample) change = 'Earlier check (sample data)';

  const question = r.answerCorrect === true ? ['Correct', 'good', 'check']
    : r.answerCorrect === false ? ['Not correct', 'bad', 'x'] : ['Skipped', '', null];

  app.innerHTML = `
    <div class="screen-head"><a class="back" href="#/student/${esc(s.id)}" aria-label="Back to student">${icon('back')}</a><h1>Result</h1></div>
    <section class="card result-head">
      <div class="muted">${esc(s.name)} · Class ${s.grade} · ${formatDate(r.date)}</div>
      <div class="muted small" lang="${p?.language || 'en'}">${esc(p?.title || '')}</div>
      <div style="margin-top:10px" class="muted small">Reading level</div>
      ${levelBadge(r.level, true)}
      <div class="muted">${esc(LEVEL_INFO[r.level].about)}</div>
      <div class="change">${change}</div>
    </section>

    <div class="tiles">
      <div class="tile"><div class="num">${r.wcpm}</div><div class="lbl">Words correct per minute</div></div>
      <div class="tile"><div class="num">${r.accuracy}%</div><div class="lbl">Accuracy</div></div>
      <div class="tile"><div class="num ${question[1]}">${question[2] ? icon(question[2]) : '–'}</div><div class="lbl">Question: ${question[0]}${r.answerChangedByTeacher ? ' (teacher)' : ''}</div></div>
      <div class="tile"><div class="num">${r.seconds ?? '–'}${r.seconds != null ? '<small style="font-size:1rem"> s</small>' : ''}</div><div class="lbl">Reading time</div></div>
    </div>

    <button class="btn btn-accent btn-lg btn-block" type="button" id="hear">${icon('speaker')} Hear result</button>

    <section class="card" style="margin-top:14px">
      <h2>Word by word</h2>
      ${words ? `
        <div class="counts">
          <span><i class="sw correct"></i>${r.correct} correct</span>
          <span><i class="sw wrong"></i>${r.wrong} wrong</span>
          <span><i class="sw skipped"></i>${r.skipped} skipped</span>
          ${r.notReached ? `<span><i class="sw notReached"></i>${r.notReached} not reached</span>` : ''}
        </div>
        <div class="passage scored" lang="${p.language}">${words.map((w) => `<span class="w ${w.status}" title="${w.status === 'notReached' ? 'not reached' : w.status}">${esc(w.display)}</span>`).join(' ')}</div>
        <details class="transcript"><summary>What the child said</summary><p lang="${p.language}">${esc(r.transcript || '(nothing recognised)')}</p>
          ${r.answerTranscript ? `<p><strong>Answer:</strong> <span lang="${p.language}">${esc(r.answerTranscript)}</span></p>` : ''}</details>`
        : '<p class="muted" style="margin:0">Word-by-word details are not available for this earlier record.</p>'}
    </section>

    <div class="stack">
      <a class="btn btn-soft btn-block" href="#/practice/${esc(s.id)}">${icon('book')} Practice at ${esc(r.level)} level</a>
      <div class="row2">
        <a class="btn btn-ghost" href="#/test/${esc(s.id)}">${icon('retry')} Test again</a>
        <a class="btn btn-ghost" href="#/">Done</a>
      </div>
    </div>`;

  $('#hear').onclick = () => speak(resultSummary(s, r), 'en-IN', { rate: 0.95 });
}

// ----- Practice -----

function renderPractice(studentId) {
  const student = studentId ? store.getStudent(studentId) : null;
  if (studentId && !student) return goHome();
  const st = {
    student,
    lang: student?.language || prefs.get('practiceLang', 'hi'),
    level: student?.level || 'Beginner',
    index: 0,
    results: {},
    mic: null,
  };
  leaveScreen = () => { st.mic?.cancel(); stopSpeaking(); };
  drawPractice(st);
}

function drawPractice(st) {
  st.mic?.cancel();
  const set = PRACTICE[st.lang][st.level];
  const item = set.items[st.index];
  const key = (i) => `${st.lang}|${st.level}|${i}`;
  const done = set.items.filter((_, i) => key(i) in st.results).length;
  const passed = set.items.filter((_, i) => st.results[key(i)] === true).length;

  app.innerHTML = `
    ${speechBanner()}
    <div class="screen-head">
      ${st.student ? `<a class="back" href="#/student/${esc(st.student.id)}" aria-label="Back">${icon('back')}</a>` : ''}
      <h1>Practice</h1>
    </div>
    <p class="muted" style="margin-top:-6px">${st.student ? `For <strong style="color:var(--ink)">${esc(st.student.name)}</strong> · current level ${levelBadge(st.student.level)}` : 'Choose a level and language.'}</p>
    <div class="seg" role="group" aria-label="Language">
      ${Object.values(LANGUAGES).map((l) => `<button type="button" data-lang="${l.code}" class="${l.code === st.lang ? 'on' : ''}" aria-pressed="${l.code === st.lang}">${l.label}</button>`).join('')}
    </div>
    <div class="chips" role="group" aria-label="Level" style="margin-top:10px">
      ${LEVELS.map((l) => `<button type="button" class="chip ${l === st.level ? 'on' : ''}" data-level="${l}" aria-pressed="${l === st.level}">${l}</button>`).join('')}
    </div>

    <div class="practice-head"><strong lang="${st.lang}">${esc(set.title)}</strong><span class="muted">${st.index + 1} of ${set.items.length}</span></div>
    <div class="dots" aria-hidden="true">
      ${set.items.map((_, i) => `<span class="dot ${st.results[key(i)] === true ? 'pass' : st.results[key(i)] === false ? 'fail' : i === st.index ? 'current' : ''}"></span>`).join('')}
    </div>

    <section class="card practice-card type-${set.type}">
      <div class="practice-item" lang="${st.lang}">${esc(item.text)}</div>
      <button class="btn btn-soft" type="button" id="hear">${icon('speaker')} Hear it</button>
    </section>
    <div id="feedback" aria-live="polite"></div>
    <div class="dock" id="dock"></div>
    <div class="row2">
      <button class="btn btn-ghost" type="button" id="prev" ${st.index === 0 ? 'disabled' : ''}>${icon('back')} Previous</button>
      <button class="btn btn-ghost" type="button" id="next" ${st.index === set.items.length - 1 ? 'disabled' : ''}>Next ${icon('next')}</button>
    </div>
    ${done === set.items.length ? `<p class="card" style="text-align:center;margin-top:14px"><strong>${passed} of ${set.items.length}</strong> read correctly. ${passed === set.items.length ? 'Excellent!' : 'Keep practising!'}</p>` : ''}`;

  $$('[data-lang]').forEach((b) => { b.onclick = () => { st.lang = b.dataset.lang; st.index = 0; prefs.set('practiceLang', st.lang); drawPractice(st); }; });
  $$('[data-level]').forEach((b) => { b.onclick = () => { st.level = b.dataset.level; st.index = 0; drawPractice(st); }; });
  $('#prev').onclick = () => { st.index = Math.max(0, st.index - 1); drawPractice(st); };
  $('#next').onclick = () => { st.index = Math.min(set.items.length - 1, st.index + 1); drawPractice(st); };
  $('#hear').onclick = () => speak(item.text, LANGUAGES[st.lang].tts, { rate: 0.75 });

  st.mic = micPanel($('#dock'), {
    language: st.lang,
    maxSeconds: set.type === 'sentence' ? 20 : 8,
    prompt: 'Child: tap the mic and read it aloud.',
    onText: (text) => {
      const res = checkPractice(item, set.type, text, st.lang);
      st.results[key(st.index)] = res.pass;
      $('#feedback').innerHTML = `
        <div class="feedback ${res.pass ? 'good' : 'retry'}">${icon(res.pass ? 'check' : 'retry')} ${res.pass ? 'Well done!' : 'Try again'}</div>
        <p class="heard-small">Heard: “<span lang="${st.lang}">${esc(text)}</span>”</p>`;
      const dots = $$('.dot');
      dots[st.index].className = `dot ${res.pass ? 'pass' : 'fail'}`;
      if (res.pass && st.index < set.items.length - 1) {
        $('#dock').innerHTML = `<button class="btn btn-primary btn-lg btn-block" type="button" id="goNext">Next ${icon('next')}</button>`;
        $('#goNext').onclick = () => { st.index += 1; drawPractice(st); };
      } else if (res.pass) {
        drawPractice(st);
        $('#feedback').innerHTML = `<div class="feedback good">${icon('check')} Well done!</div>`;
      } else {
        st.mic.ready('Listen with “Hear it”, then try again.');
      }
    },
  });
}

// ----- Class dashboard -----

function renderClass() {
  const { students } = store.loadClass();
  const tested = students.filter((s) => s.level);
  const counts = LEVELS.map((level) => ({ level, n: students.filter((s) => s.level === level).length }));
  const max = Math.max(1, ...counts.map((c) => c.n));
  const help = students.filter(needsHelp)
    .sort((a, b) => (levelRank(EXPECTED_LEVEL[b.grade]) - levelRank(b.level)) - (levelRank(EXPECTED_LEVEL[a.grade]) - levelRank(a.level)));
  const lastWcpm = tested.map((s) => s.history[0]?.wcpm).filter((n) => typeof n === 'number');
  const avg = lastWcpm.length ? Math.round(lastWcpm.reduce((a, b) => a + b, 0) / lastWcpm.length) : '–';
  const untested = students.length - tested.length;

  app.innerHTML = `
    <div class="screen-head"><h1>Class dashboard</h1></div>
    <div class="tiles four">
      <div class="tile"><div class="num">${students.length}</div><div class="lbl">Students</div></div>
      <div class="tile"><div class="num">${tested.length}</div><div class="lbl">Tested</div></div>
      <div class="tile"><div class="num ${help.length ? 'bad' : 'good'}">${help.length}</div><div class="lbl">Need help</div></div>
      <div class="tile"><div class="num">${avg}</div><div class="lbl">Avg. words correct / min</div></div>
    </div>

    <section class="card">
      <h2>Students at each reading level</h2>
      <div class="bars" role="list">
        ${counts.map((c) => `
          <div class="bar-row" role="listitem" aria-label="${c.level}: ${c.n} students" title="${c.level}: ${c.n} student${c.n === 1 ? '' : 's'}">
            ${levelBadge(c.level)}
            <span class="bar-track"><span class="bar ${c.n ? '' : 'zero'}" style="width:${c.n ? (c.n / max) * 100 : 0}%"></span></span>
            <span class="bar-val">${c.n}</span>
          </div>`).join('')}
      </div>
      ${untested ? `<p class="muted small" style="margin:12px 0 0">${untested} student${untested === 1 ? '' : 's'} not tested yet.</p>` : ''}
    </section>

    <section class="card">
      <h2>Students who need help (${help.length})</h2>
      <p class="muted small" style="margin:-4px 0 6px">Below the expected level for their class (Class 1: Word, Class 2: Paragraph, Class 3–5: Story).</p>
      ${help.length ? `<div>${help.map((s) => `
        <a class="history-row" href="#/student/${esc(s.id)}">
          ${avatar(s.name)}
          <span class="who"><strong>${esc(s.name)}</strong><span class="nums">Class ${s.grade} · expected ${EXPECTED_LEVEL[s.grade]}</span></span>
          ${levelBadge(s.level)}
        </a>`).join('')}</div>` : '<p style="margin:0">Everyone tested is at the expected level. 🎉</p>'}
    </section>

    <div class="stack">
      <button class="btn btn-primary btn-lg btn-block" type="button" id="csv">${icon('download')} Download CSV</button>
      <button class="btn btn-ghost btn-block" type="button" id="reset">Reset to the 10 sample students</button>
    </div>`;

  $('#csv').onclick = () => downloadCsv(students);
  $('#reset').onclick = () => {
    if (confirm('Replace all students and results on this phone with the 10 sample students?')) {
      store.resetClass();
      toast('Sample class restored');
      renderClass();
    }
  };
}

function csvCell(value) {
  let s = String(value ?? '');
  if (/^[=+\-@]/.test(s)) s = `'${s}`; // stop spreadsheet formulas
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function downloadCsv(students) {
  const header = ['Name', 'Class', 'Language', 'Reading level', 'Expected level', 'Needs help', 'Last test date', 'Passage', 'Words correct per minute', 'Accuracy %', 'Question'];
  const rows = students.map((s) => {
    const r = s.history[0];
    const p = r && passageById(r.passageId);
    return [
      s.name, s.grade, LANGUAGES[s.language].english, s.level || 'Not tested', EXPECTED_LEVEL[s.grade],
      s.level ? (needsHelp(s) ? 'Yes' : 'No') : '',
      r ? r.date.slice(0, 10) : '', p ? p.title : '', r?.wcpm ?? '', r?.accuracy ?? '',
      r ? (r.answerCorrect === true ? 'Correct' : r.answerCorrect === false ? 'Not correct' : 'Skipped') : '',
    ];
  });
  const csv = `﻿${[header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `vaachak-class-report-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('CSV downloaded');
}

// ---------- Router ----------

function goHome() { location.hash = '#/'; }

const ROUTES = [
  [/^#\/?$/, renderStudents, 'students'],
  [/^#\/student\/([\w-]+)$/, renderStudent, 'students'],
  [/^#\/test\/([\w-]+)$/, renderTest, 'students'],
  [/^#\/result\/([\w-]+)\/([\w-]+)$/, renderResult, 'students'],
  [/^#\/practice(?:\/([\w-]+))?$/, renderPractice, 'practice'],
  [/^#\/class$/, renderClass, 'class'],
];

function router() {
  if (leaveScreen) { leaveScreen(); leaveScreen = null; }
  stopSpeaking();
  keepAwake(false);
  document.body.classList.remove('focus');
  const hash = location.hash || '#/';
  for (const [re, render, tab] of ROUTES) {
    const m = hash.match(re);
    if (m) {
      document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
      window.scrollTo(0, 0);
      render(...m.slice(1));
      app.focus({ preventScroll: true });
      return;
    }
  }
  goHome();
}

window.addEventListener('hashchange', router);
router();

fetch('/api/health')
  .then((r) => r.json())
  .then((d) => { speechServiceReady = Boolean(d.speechServiceReady); speechServiceMessage = d.speechServiceMessage || ''; })
  .catch(() => { speechServiceReady = false; })
  .finally(() => {
    // Only redraw screens that show the banner and have nothing in progress.
    if (!speechServiceReady && /^#\/?$|^#\/practice|^#\/test\/[\w-]+$/.test(location.hash || '#/')) router();
  });
