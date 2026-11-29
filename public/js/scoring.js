// Rule-based scoring for Vaachak. No AI: just text normalisation, edit distance
// and a word-by-word alignment. Works in the browser and in Node (for tests).

import { LEVELS } from './data.js';

// ---------- Normalisation ----------

// Spelling and pronunciation differences that should not count as mistakes.
// Applied to both the passage and the transcript, so they always agree.
const FOLD = new Map(Object.entries({
  // Devanagari
  'ँ': 'ं', // chandrabindu -> anusvara (हँस / हंस)
  'ी': 'ि', // ी -> ि  (long / short i)
  'ू': 'ु', // ू -> ु  (long / short u)
  'ई': 'इ', // ई -> इ
  'ऊ': 'उ', // ऊ -> उ
  'श': 'स', // श -> स  (regional sh / s)
  'ष': 'स', // ष -> स
  'ण': 'न', // ण -> न
  'ळ': 'ल', // ळ -> ल
  // Telugu
  'ఁ': 'ం', // ఁ -> ం
  'ీ': 'ి', // ీ -> ి
  'ూ': 'ు', // ూ -> ు
  'ే': 'ె', // ే -> ె
  'ో': 'ొ', // ో -> ొ
  'ఈ': 'ఇ', // ఈ -> ఇ
  'ఊ': 'ఉ', // ఊ -> ఉ
  'ఏ': 'ఎ', // ఏ -> ఎ
  'ఓ': 'ఒ', // ఓ -> ఒ
  'ళ': 'ల', // ళ -> ల
  'ణ': 'న', // ణ -> న
  'శ': 'స', // శ -> స
  'ష': 'స', // ష -> స
  'ఱ': 'ర', // ఱ -> ర
}));

// Spoken numbers often come back from speech-to-text as digits.
const NUMBER_WORDS = {
  en: { 0: 'zero', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 15: 'fifteen', 100: 'hundred' },
  hi: { 1: 'एक', 2: 'दो', 3: 'तीन', 4: 'चार', 5: 'पाँच', 6: 'छह', 7: 'सात', 8: 'आठ', 9: 'नौ', 10: 'दस', 15: 'पंद्रह', 100: 'सौ' },
  te: { 1: 'ఒకటి', 2: 'రెండు', 3: 'మూడు', 4: 'నాలుగు', 5: 'ఐదు', 6: 'ఆరు', 7: 'ఏడు', 8: 'ఎనిమిది', 9: 'తొమ్మిది', 10: 'పది', 15: 'పదిహేను', 100: 'వంద' },
};

function foldChars(word) {
  let out = '';
  for (const ch of word) out += FOLD.has(ch) ? FOLD.get(ch) : ch;
  return out;
}

/** Normalises one word so that small spelling differences disappear. */
export function normalizeWord(raw, lang = 'en') {
  let w = String(raw).normalize('NFD').toLowerCase();
  w = w.replace(/[​-‍﻿'’‘`]/g, ''); // zero-width joiners, apostrophes
  w = w.replace(/[̀-ͯ]/g, ''); // Latin accents
  w = w.replace(/़/g, ''); // Devanagari nukta (ज़ -> ज, ड़ -> ड)
  // Half nasal consonant before another consonant -> anusvara (हिन्दी / हिंदी)
  w = w.replace(/[ङञणनम]्(?=[क-ह])/g, 'ं');
  w = w.replace(/[ఙఞణనమ]్(?=[క-హ])/g, 'ం');
  // य-spellings of vowels after a letter: गयी / गई, लिये / लिए, हुये / हुए
  w = w.replace(/(?<=[ऀ-ॿ])यी/g, 'ई').replace(/(?<=[ऀ-ॿ])ये/g, 'ए');
  w = foldChars(w);
  w = w.replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  // A nasal at the end of a Hindi word is often dropped or added (है / हैं, में / मे).
  w = w.replace(/ं$/, '');
  // Old and spoken Telugu endings: పుస్తకము / పుస్తకం
  w = w.replace(/ము$/, 'ం');
  // Devanagari / Telugu digits -> ASCII, then digits -> number words
  w = w.replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
       .replace(/[౦-౯]/g, (d) => String(d.charCodeAt(0) - 0x0C66));
  if (/^\d+$/.test(w)) {
    const word = NUMBER_WORDS[lang]?.[Number(w)];
    if (word) w = normalizeWord(word, lang);
  }
  return w;
}

/** Splits text into normalised words, dropping punctuation. */
export function tokenize(text, lang = 'en') {
  return String(text || '')
    .replace(/['’‘`]/g, '')
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .map((w) => normalizeWord(w, lang))
    .filter(Boolean);
}

/** Splits a passage into display words, keeping punctuation for showing on screen. */
export function passageWords(text, lang = 'en') {
  return String(text)
    .split(/\s+/)
    .filter(Boolean)
    .map((display) => ({ display, norm: normalizeWord(display, lang) }))
    .filter((w) => w.norm);
}

// ---------- Fuzzy word match ----------

export function editDistance(a, b) {
  const s = [...a];
  const t = [...b];
  let prev = Array.from({ length: t.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i++) {
    const cur = [i];
    for (let j = 1; j <= t.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[t.length];
}

/** How many character edits a word of this length may have and still count as correct. */
export function allowedEdits(length) {
  if (length <= 3) return 0;
  if (length <= 6) return 1;
  return 2;
}

// Hindi and Telugu vowel signs (matras). Lengthening or shortening one vowel is a
// common regional difference (సంత / సంతా), so a single vowel-sign change is allowed.
const VOWEL_SIGNS = /[ा-ौॢॣా-ౌౕౖ]/g;
const skeleton = (w) => w.replace(VOWEL_SIGNS, '');

/** True when two normalised words are the same allowing small spelling differences. */
export function wordsMatch(expected, spoken) {
  if (expected === spoken) return true;
  const len = [...expected].length;
  const allowed = allowedEdits(len);
  if (allowed > 0 && Math.abs(len - [...spoken].length) <= allowed && editDistance(expected, spoken) <= allowed) return true;
  const base = skeleton(expected);
  return [...base].length >= 2 && base === skeleton(spoken) && editDistance(expected, spoken) <= 1;
}

// ---------- Alignment ----------

/**
 * Aligns passage words with spoken words (edit distance over words).
 * Returns a status per passage word: correct, wrong, skipped or notReached,
 * plus the number of extra spoken words that were not in the passage.
 */
export function alignWords(expected, spoken) {
  const n = expected.length;
  const m = spoken.length;
  // Cost of pairing passage word i with spoken word j: 0 for a match; for a
  // mismatch between 0.5 and 1, lower when the words look alike, so a misread
  // word ("sit" for "sat") pairs with the word it was meant to be.
  const pair = Array.from({ length: n }, (_, i) => Array.from({ length: m }, (_, j) => {
    if (wordsMatch(expected[i], spoken[j])) return 0;
    const longest = Math.max([...expected[i]].length, [...spoken[j]].length);
    return 0.5 + 0.5 * Math.min(1, editDistance(expected[i], spoken[j]) / longest);
  }));
  // Speech-to-text often splits or joins words differently from the book
  // (के लिए / केलिए, Telugu compounds). Such a word read in full is correct.
  // split(i, j): passage word i was heard as spoken words j-1 and j.
  // joined(i, j): passage words i-1 and i were heard as spoken word j.
  // Only the spacing differs, so the letters must match exactly (ignoring
  // nasal signs, which a word drops at its end but keeps in the middle).
  const loose = (w) => w.replace(/[ंం]/g, '');
  const split = (i, j) => j >= 2 && loose(expected[i - 1]) === loose(spoken[j - 2] + spoken[j - 1]);
  const joined = (i, j) => i >= 2 && loose(expected[i - 2] + expected[i - 1]) === loose(spoken[j - 1]);

  // dp[i][j] = cost of aligning first i passage words with first j spoken words
  const dp = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = 0; i <= n; i++) dp[i][0] = i;
  for (let j = 0; j <= m; j++) dp[0][j] = j;
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j - 1] + pair[i - 1][j - 1], // read (right or wrong)
        dp[i - 1][j] + 1, // passage word skipped
        dp[i][j - 1] + 1, // extra spoken word
        split(i, j) ? dp[i - 1][j - 2] : Infinity,
        joined(i, j) ? dp[i - 2][j - 1] : Infinity,
      );
    }
  }

  const same = (a, b) => Math.abs(a - b) < 1e-9;
  const status = new Array(n).fill('skipped');
  const heard = new Array(n).fill('');
  let extra = 0;
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && same(dp[i][j], dp[i - 1][j - 1] + pair[i - 1][j - 1])) {
      status[i - 1] = pair[i - 1][j - 1] === 0 ? 'correct' : 'wrong';
      heard[i - 1] = spoken[j - 1]; i--; j--;
    } else if (i > 0 && j > 1 && split(i, j) && same(dp[i][j], dp[i - 1][j - 2])) {
      status[i - 1] = 'correct';
      heard[i - 1] = `${spoken[j - 2]} ${spoken[j - 1]}`; i--; j -= 2;
    } else if (i > 1 && j > 0 && joined(i, j) && same(dp[i][j], dp[i - 2][j - 1])) {
      status[i - 1] = 'correct'; status[i - 2] = 'correct';
      heard[i - 1] = spoken[j - 1]; heard[i - 2] = spoken[j - 1]; i -= 2; j--;
    } else if (i > 0 && same(dp[i][j], dp[i - 1][j] + 1)) {
      status[i - 1] = 'skipped'; i--;
    } else {
      extra++; j--;
    }
  }

  // Words after the last word the child read were not reached (time ran out or the
  // child stopped). They are not counted against accuracy.
  let last = -1;
  for (let k = 0; k < n; k++) if (status[k] !== 'skipped') last = k;
  for (let k = last + 1; k < n; k++) status[k] = 'notReached';

  return { status, heard, extra };
}

// ---------- Reading score ----------

// Rules that turn the numbers into an ASER-style reading level. Edit these to tune.
export const LEVEL_RULES = {
  // Hindi and Telugu words are longer than English words, so fewer are read per minute.
  wcpmScale: { en: 1, hi: 0.85, te: 0.65 },
  Story: { minAccuracy: 90, minWcpm: 45, minCoverage: 0.9, minPassageGrade: 2, needsCorrectAnswer: true },
  Paragraph: { minAccuracy: 75, minWcpm: 25, minCoverage: 0.5 },
  Word: { minAccuracy: 40, minCorrect: 5 },
  Letter: { minCorrect: 1 },
};

export function decideLevel({ accuracy, wcpm, coverage, correct, answerCorrect, language, passageGrade }) {
  const r = LEVEL_RULES;
  const scale = r.wcpmScale[language] ?? 1;
  const answerOk = answerCorrect !== false; // a skipped question does not block a level
  if (accuracy >= r.Story.minAccuracy && wcpm >= r.Story.minWcpm * scale && coverage >= r.Story.minCoverage
      && passageGrade >= r.Story.minPassageGrade && (!r.Story.needsCorrectAnswer || answerOk)) return 'Story';
  if (accuracy >= r.Paragraph.minAccuracy && wcpm >= r.Paragraph.minWcpm * scale && coverage >= r.Paragraph.minCoverage) return 'Paragraph';
  if (accuracy >= r.Word.minAccuracy && correct >= r.Word.minCorrect) return 'Word';
  if (correct >= r.Letter.minCorrect) return 'Letter';
  return 'Beginner';
}

/**
 * Scores a reading of a passage.
 * @param {object} passage   { text, language, grade }
 * @param {string} transcript what the speech model heard
 * @param {number} seconds    time the child spent reading
 */
export function scoreReading(passage, transcript, seconds) {
  const lang = passage.language;
  const words = passageWords(passage.text, lang);
  const spoken = tokenize(transcript, lang);
  const { status, heard, extra } = alignWords(words.map((w) => w.norm), spoken);

  const count = (s) => status.filter((x) => x === s).length;
  const correct = count('correct');
  const wrong = count('wrong');
  const skipped = count('skipped');
  const notReached = count('notReached');
  const attempted = correct + wrong + skipped;
  // Nobody reads aloud faster than about 240 words a minute, so if the measured
  // time is shorter than that allows (e.g. a very quiet start), use the minimum.
  const secs = Math.max(1, seconds || 0, attempted * 0.25);

  return {
    words: words.map((w, k) => ({ display: w.display, status: status[k], heard: heard[k] })),
    total: words.length,
    correct, wrong, skipped, notReached, extra,
    seconds: Math.round(secs),
    wcpm: Math.round((correct * 60) / secs),
    accuracy: attempted ? Math.round((correct / attempted) * 100) : 0,
    coverage: words.length ? attempted / words.length : 0,
  };
}

// ---------- Question and practice checks ----------

function containsAnswer(spoken, answer, lang) {
  const parts = tokenize(answer, lang);
  if (!parts.length) return false;
  return parts.every((a) => spoken.some((s) => wordsMatch(a, s)
    // Telugu and Hindi attach endings to words (కాగితంతో = కాగితం + తో), so a
    // spoken word that starts with the answer also counts.
    || ([...a].length >= 3 && s.startsWith(a))));
}

/** Marks a spoken answer correct when it contains one of the accepted answer words. */
export function checkAnswer(transcript, answers, lang) {
  const spoken = tokenize(transcript, lang);
  const matched = answers.find((a) => containsAnswer(spoken, a, lang));
  return { correct: Boolean(matched), matched: matched || null };
}

/** Checks one practice item (a letter, word or sentence). */
export function checkPractice(item, type, transcript, lang) {
  const spoken = tokenize(transcript, lang);
  if (type === 'sentence') {
    const expected = tokenize(item.text, lang);
    const { status } = alignWords(expected, spoken);
    const correct = status.filter((s) => s === 'correct').length;
    const score = expected.length ? correct / expected.length : 0;
    return { pass: score >= 0.8, score: Math.round(score * 100), status };
  }
  const targets = [item.text, ...(item.accept || [])].map((t) => normalizeWord(t, lang)).filter(Boolean);
  const joined = spoken.join('');
  const pass = targets.some((t) => joined === t || spoken.some((s) => wordsMatch(t, s)));
  return { pass, score: pass ? 100 : 0 };
}

// ---------- Class helpers ----------

export function levelRank(level) {
  return LEVELS.indexOf(level);
}
