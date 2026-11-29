import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PASSAGES, PRACTICE, LEVELS, SAMPLE_STUDENTS } from '../public/js/data.js';
import {
  normalizeWord, tokenize, passageWords, wordsMatch, alignWords,
  scoreReading, decideLevel, checkAnswer, checkPractice,
} from '../public/js/scoring.js';

test('every passage has 40-60 words, a question and answers', () => {
  for (const lang of ['hi', 'te', 'en']) {
    for (let grade = 1; grade <= 5; grade++) {
      const p = PASSAGES.find((x) => x.language === lang && x.grade === grade);
      assert.ok(p, `missing passage ${lang} grade ${grade}`);
      const n = passageWords(p.text, lang).length;
      assert.ok(n >= 40 && n <= 60, `${p.id} has ${n} words`);
      assert.ok(p.question && p.answers.length, `${p.id} needs a question and answers`);
      // The accepted answer must appear in the passage, otherwise it is unanswerable.
      assert.ok(checkAnswer(p.text, p.answers, lang).correct, `${p.id} answer not found in passage`);
    }
  }
});

test('practice sets exist for every level and language', () => {
  for (const lang of ['hi', 'te', 'en']) {
    for (const level of LEVELS) {
      const set = PRACTICE[lang][level];
      assert.ok(set && set.items.length >= 5, `${lang} ${level}`);
      // Reading each item exactly must pass.
      for (const item of set.items) assert.ok(checkPractice(item, set.type, item.text, lang).pass, `${lang} ${level} ${item.text}`);
    }
  }
});

test('ten sample students', () => {
  assert.equal(SAMPLE_STUDENTS.length, 10);
});

test('normalisation removes punctuation, case and spelling variants', () => {
  assert.equal(normalizeWord('Cat.'), 'cat');
  assert.equal(normalizeWord("Lakshmi's"), 'lakshmis');
  assert.equal(normalizeWord('कागज़', 'hi'), normalizeWord('कागज', 'hi')); // nukta
  assert.equal(normalizeWord('हिन्दी', 'hi'), normalizeWord('हिंदी', 'hi')); // half n / anusvara
  assert.equal(normalizeWord('हँसने', 'hi'), normalizeWord('हंसने', 'hi')); // chandrabindu
  assert.equal(normalizeWord('గూళ్ళు', 'te'), normalizeWord('గూళ్లు', 'te')); // ళ / ల
  assert.equal(normalizeWord('5', 'en'), 'five');
  assert.equal(normalizeWord('100', 'te'), normalizeWord('వంద', 'te'));
  assert.equal(normalizeWord('२', 'hi'), normalizeWord('दो', 'hi'));
});

test('fuzzy match allows small differences on longer words only', () => {
  assert.ok(wordsMatch('vegetables', 'vegetable'));
  assert.ok(wordsMatch('morning', 'mornin'));
  assert.ok(!wordsMatch('cat', 'cut'));
  assert.ok(!wordsMatch('she', 'he'));
  assert.ok(wordsMatch(normalizeWord('मिठाइयों', 'hi'), normalizeWord('मिठाईयों', 'hi')));
  // one vowel sign lengthened on a short word (regional pronunciation)
  assert.ok(wordsMatch(normalizeWord('సంత', 'te'), normalizeWord('సంతా', 'te')));
  assert.ok(wordsMatch(normalizeWord('घर', 'hi'), normalizeWord('घरा', 'hi')));
  // but a different consonant on a short word is still wrong
  assert.ok(!wordsMatch(normalizeWord('मा', 'hi'), normalizeWord('म', 'hi')));
  assert.ok(!wordsMatch(normalizeWord('घर', 'hi'), normalizeWord('घड़', 'hi')));
});

test('alignment finds correct, wrong, skipped and not reached words', () => {
  const expected = tokenize('the cat sat on the red mat today');
  const spoken = tokenize('the cat sit the red');
  const { status, extra } = alignWords(expected, spoken);
  assert.deepEqual(status, ['correct', 'correct', 'wrong', 'skipped', 'correct', 'correct', 'notReached', 'notReached']);
  assert.equal(extra, 0);
});

test('repeated words are ignored, not counted wrong', () => {
  const { status, extra } = alignWords(tokenize('i have a small cat'), tokenize('i have a a small small cat'));
  assert.deepEqual(status, ['correct', 'correct', 'correct', 'correct', 'correct']);
  assert.equal(extra, 2);
});

test('perfect reading of a passage scores 100% and Story level', () => {
  const p = PASSAGES.find((x) => x.id === 'en-3');
  const r = scoreReading(p, p.text, 50);
  assert.equal(r.correct, r.total);
  assert.equal(r.accuracy, 100);
  assert.equal(r.wcpm, Math.round((r.total * 60) / 50));
  const level = decideLevel({ ...r, answerCorrect: true, language: 'en', passageGrade: 3 });
  assert.equal(level, 'Story');
  // Wrong answer to the question drops the child to Paragraph.
  assert.equal(decideLevel({ ...r, answerCorrect: false, language: 'en', passageGrade: 3 }), 'Paragraph');
  // A Class 1 passage can show Paragraph level at most (ASER: Story = Class 2 text).
  assert.equal(decideLevel({ ...r, answerCorrect: true, language: 'en', passageGrade: 1 }), 'Paragraph');
});

test('Hindi reading with spelling variants and digits still scores well', () => {
  const p = PASSAGES.find((x) => x.id === 'hi-5');
  const heard = p.text.replace('दो बैल', '2 बैल').replace('ईमानदारी', 'इमानदारी').replace('घड़ा', 'घडा');
  const r = scoreReading(p, heard, 55);
  assert.equal(r.wrong, 0);
  assert.equal(r.accuracy, 100);
});

test('Telugu partial reading: unread words are not reached, not wrong', () => {
  const p = PASSAGES.find((x) => x.id === 'te-2');
  const words = p.text.split(/\s+/);
  const r = scoreReading(p, words.slice(0, 20).join(' '), 60);
  assert.equal(r.correct, 20);
  assert.equal(r.wrong, 0);
  assert.equal(r.notReached, r.total - 20);
  assert.equal(r.accuracy, 100);
  assert.equal(r.wcpm, 20);
});

test('words per minute is capped when the measured time is impossibly short', () => {
  const p = PASSAGES.find((x) => x.id === 'en-1');
  const r = scoreReading(p, p.text, 3);
  assert.equal(r.wcpm, 240);
});

test('empty transcript is Beginner', () => {
  const p = PASSAGES.find((x) => x.id === 'te-1');
  const r = scoreReading(p, '', 10);
  assert.equal(r.correct, 0);
  assert.equal(decideLevel({ ...r, answerCorrect: false, language: 'te', passageGrade: 1 }), 'Beginner');
});

test('answer check accepts answer words inside a sentence, with endings', () => {
  assert.ok(checkAnswer('She likes to drink milk.', ['milk'], 'en').correct);
  assert.ok(!checkAnswer('She likes water', ['milk'], 'en').correct);
  assert.ok(checkAnswer('వాళ్ళు కాగితంతో చేశారు', ['కాగితం'], 'te').correct);
  assert.ok(checkAnswer('कागज की', ['कागज़'], 'hi').correct);
  assert.ok(checkAnswer('Rooftops.', ['rooftops'], 'en').correct);
});

test('practice checks: letters, words and sentences', () => {
  assert.ok(checkPractice({ text: 'क', accept: ['का'] }, 'letter', 'का', 'hi').pass);
  assert.ok(checkPractice({ text: 'a', accept: ['ay'] }, 'letter', 'A.', 'en').pass);
  assert.ok(!checkPractice({ text: 'cat' }, 'word', 'dog', 'en').pass);
  assert.ok(checkPractice({ text: 'The sun is hot.' }, 'sentence', 'the sun is hot', 'en').pass);
  assert.ok(!checkPractice({ text: 'The sun is hot.' }, 'sentence', 'the moon', 'en').pass);
});

// ---------- Hindi and Telugu speech-to-text spellings ----------

test('Hindi spellings that speech-to-text writes differently still match', () => {
  for (const [book, heard] of [['गई', 'गयी'], ['लिए', 'लिये'], ['हुए', 'हुये'], ['है', 'हैं'], ['में', 'मे'], ['हँसना', 'हंसना'], ['हैं।', 'है']]) {
    assert.equal(normalizeWord(book, 'hi'), normalizeWord(heard, 'hi'), `${book} / ${heard}`);
  }
});

test('Telugu -ము endings match the spoken -ం form', () => {
  assert.equal(normalizeWord('పుస్తకము', 'te'), normalizeWord('పుస్తకం', 'te'));
});

test('words split or joined by speech-to-text count as correct', () => {
  const hi = alignWords(tokenize('उसके लिए माँ ने खाना बनाया', 'hi'), tokenize('उसकेलिए मांने खाना बनाया', 'hi'));
  assert.deepEqual(hi.status, ['correct', 'correct', 'correct', 'correct', 'correct', 'correct']);
  assert.equal(hi.extra, 0);
  const te = alignWords(tokenize('నానమ్మతో కలిసి', 'te'), tokenize('నానమ్మ తో కలిసి', 'te'));
  assert.deepEqual(te.status, ['correct', 'correct']);
});

test('a perfect Hindi or Telugu reading scores 100%, even without punctuation', () => {
  for (const p of PASSAGES.filter((x) => x.language !== 'en')) {
    const r = scoreReading(p, p.text.replace(/[।,.!?]/g, ''), 45);
    assert.equal(r.accuracy, 100, p.id);
  }
});

test('real misreads in Hindi and Telugu are still caught', () => {
  const hi = alignWords(tokenize('राम घर गया', 'hi'), tokenize('राम घड़ी गया', 'hi'));
  assert.deepEqual(hi.status, ['correct', 'wrong', 'correct']);
  const te = alignWords(tokenize('అమ్మ అన్నం పెట్టింది', 'te'), tokenize('అమ్మ పాలు పెట్టింది', 'te'));
  assert.deepEqual(te.status, ['correct', 'wrong', 'correct']);
});
