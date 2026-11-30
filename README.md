# Vaachak (वाचक · వాచక)

A simple, mobile-friendly web app that helps government school teachers in India check how well children read aloud, in **Hindi, Telugu and English**.

- **Speech-to-text:** only [Groq's speech-to-text API](https://console.groq.com/docs/speech-to-text) (OpenAI's open Whisper model, hosted by Groq), called by the app's backend. No other AI service is used.
- **Scoring:** plain rules in code (text normalisation, edit distance and word-by-word alignment).
- **Text-to-speech:** the browser's built-in voice (questions and the result summary).

## What the teacher can do

| Screen | What it does |
| --- | --- |
| **Students** | List of students with name, class and reading level (10 sample students). Add or remove students. |
| **Reading test** | Pick a student and a passage (Hindi, Telugu or English, Class 1–5). The passage shows in large text. The child taps the big mic and reads aloud for up to 60 seconds. |
| **Question** | The app reads the question aloud. The child answers by speaking. The answer is correct if it contains an accepted answer word. The teacher can override. |
| **Result** | The passage with words coloured **green** (correct), **red** (wrong) and **grey** (skipped), plus words correct per minute, accuracy, question result and the reading level: Beginner, Letter, Word, Paragraph or Story. **Hear result** reads a short summary aloud. |
| **Practice** | A short practice set per level and language (letters, simple words, short sentences, longer sentences). The child reads each item aloud and gets a tick or “Try again”. |
| **Class** | Bar chart of students at each level, a list of students who need help, and a CSV download. |

“Listening…” and “Scoring…” messages show while recording and while the recording is turned into text and checked.

## Run it

### With Docker (one command)

```bash
docker compose up --build   # then open http://localhost:3000
```

No key and no `.env` file are needed to start. Without `GROQ_API_KEY` the app opens normally and the reading screens show a "speech service is not set up" message. To turn speech-to-text on, copy `.env.example` to `.env`, put your Groq key in it and run the command again. Compose reads `.env` automatically, and the key is never copied into the image.

### With Node.js

Needs **Node.js 20.12 or newer**. There are no npm packages to install.

```bash
cp .env.example .env        # then put your Groq API key in .env
npm start                   # web app at http://localhost:3000
npm test                    # scoring, Groq and Vercel function tests
```

`.env`:

```
GROQ_API_KEY=gsk_your-key-here   # read only by the backend, never sent to the browser
GROQ_STT_MODEL=whisper-large-v3  # optional
PORT=3000                        # optional
```

Get a Groq API key at [console.groq.com/keys](https://console.groq.com/keys) (free tier available). The key starts with `gsk_` and is shown only once.

### On an Android phone

Browsers only allow the microphone on **HTTPS** (or `localhost`). To use a phone, either deploy the app to any Node host with HTTPS (Render, Railway, Fly.io, a VM behind Caddy/Nginx) and set `GROQ_API_KEY` there, or open a temporary HTTPS tunnel to your laptop, for example:

```bash
cloudflared tunnel --url http://localhost:3000
```

Open the HTTPS link in Chrome on the phone and use **Add to Home screen** for an app-like icon.

### On Vercel

Vercel does not run `server.js` (it only runs short-lived functions), so the repository also has two Vercel functions, [`api/health.js`](api/health.js) and [`api/transcribe.js`](api/transcribe.js). Vercel serves `public/` as the site and these functions as `/api/health` and `/api/transcribe` ([`vercel.json`](vercel.json)).

1. Import the GitHub repository in Vercel. Leave the framework as **Other** and the build command empty.
2. In **Settings → Environment Variables**, add `GROQ_API_KEY` (and optionally `GROQ_STT_MODEL`) for Production and Preview.
3. Redeploy. The yellow "speech service is not set up" banner disappears once `/api/health` finds the key.

Vercel caps request bodies at 4.5 MB, which is plenty for a 60-second recording (about 2.6 MB).

## Architecture: Groq speech-to-text

```
browser ──POST /api/transcribe──▶ backend ──▶ Groq API (Whisper)
         { audio, language }      (holds GROQ_API_KEY)
```

The backend is `server.js` with `npm start`, or the functions in `api/` on Vercel. Both use the same code in [`lib/api.js`](lib/api.js) and [`lib/groq.js`](lib/groq.js).

1. The browser records with `MediaRecorder`, decodes the audio, resamples it to **16 kHz mono 16-bit PCM WAV** and base64-encodes it.
2. The browser sends `{ audio, language }` to the backend (`POST /api/transcribe`). The browser never sees any key.
3. The backend checks the language and audio format, then uploads the WAV to
   `POST https://api.groq.com/openai/v1/audio/transcriptions` as a multipart form with:
   ```
   file=reading.wav  model=whisper-large-v3  language=te  response_format=verbose_json  temperature=0
   prompt=<a short neutral sentence in Telugu or Devanagari script>
   ```
   Whisper often writes Hindi in Urdu or Roman letters, which would mark every word wrong. The neutral prompt steers it to the right script; if the text still comes back mostly in another script, the backend retries once and then asks the teacher to record again rather than give a wrong score. Segments Whisper "heard" in silence (such as "धन्यवाद" or "Thank you"), stuck repeating loops and an echoed prompt are dropped.
   The backend returns `{ "text", "detectedLanguage", "processingMs" }`.
4. **The passage text is never sent** (the prompt is a fixed sentence that only sets the script), so the transcript reflects what the child actually said.

If the recording is silent, the app says so and does not call the server. The backend limits the body size and rate-limits requests per IP. `GET /api/health` says whether `GROQ_API_KEY` is set; the app shows a warning banner when it is not.

**Switching speech service** only means changing [`lib/groq.js`](lib/groq.js): the web app and the scoring stay the same.

## How scoring works (no AI)

All rules are in [`public/js/scoring.js`](public/js/scoring.js).

1. **Normalise** both the passage and the transcript: lower case, strip punctuation, turn digits into number words, and fold spelling and pronunciation variants so regional speech and speech-to-text spelling are not penalised. Examples: nukta (ज़/ज), chandrabindu and anusvara (हँ/हं), half-nasal and anusvara (हिन्दी/हिंदी), a nasal at the end of a word (है/हैं, में/मे), य-spellings (गयी/गई, लिये/लिए), long and short vowels (ि/ी, ు/ూ, ె/ే), Telugu -ము/-ం endings (పుస్తకము/పుస్తకం), श/ष/स, ण/न, ళ/ల.
2. **Fuzzy match** words. Words of 4–6 characters may differ by 1 edit and longer words by 2. A single vowel-sign difference is accepted on short Hindi and Telugu words (సంత/సంతా).
3. **Align** passage words with spoken words using word-level edit distance. A word that speech-to-text splits or joins differently from the book (के लिए/केलिए, నానమ్మతో/నానమ్మ తో) still counts as correct. Each passage word is marked correct, wrong (misread), skipped, or *not reached* (after the last word the child read). Repeated or extra words are ignored.
4. **Words correct per minute** = correct words ÷ reading time. The reading time is the stretch from the first to the last speech in the recording, so silence before the child starts does not count. Accuracy % = correct ÷ (correct + wrong + skipped).
5. **Reading level** (`LEVEL_RULES`, easy to tune):

| Level | Rule |
| --- | --- |
| Story | accuracy ≥ 90%, WCPM ≥ 45, read ≥ 90% of the passage, passage Class 2+, and the question answered correctly |
| Paragraph | accuracy ≥ 75%, WCPM ≥ 25, read ≥ 50% of the passage |
| Word | accuracy ≥ 40% and at least 5 words correct |
| Letter | at least 1 word correct |
| Beginner | otherwise |

The WCPM targets are scaled for Hindi (×0.85) and Telugu (×0.65), because words in those languages are longer. A student **needs help** when their level is below what is expected for their class: Class 1 Word, Class 2 Paragraph, Class 3–5 Story.

## Project layout

```
server.js              backend for `npm start`: static files, /api/transcribe, /api/health
docker-compose.yml     `docker compose up --build` starts the app on port 3000
Dockerfile             Node 22 image with server.js, lib/ and public/ (no secrets copied in)
api/health.js          Vercel function for /api/health
api/transcribe.js      Vercel function for /api/transcribe
vercel.json            Vercel settings: serve public/, function time limit, headers
lib/api.js             /api/health and /api/transcribe logic shared by server.js and the Vercel functions
lib/groq.js            Groq speech-to-text API (Whisper)
lib/http.js            JSON response and body helpers for server.js
public/index.html      app shell
public/css/style.css   mobile-first styles
public/js/app.js       screens and flow
public/js/audio.js     recording, 16 kHz WAV encoding, speech timing
public/js/scoring.js   normalisation, alignment, WCPM, accuracy, level
public/js/speech.js    browser text-to-speech
public/js/data.js      passages, questions, practice sets, sample students
public/js/storage.js   saves the class on the device (localStorage)
test/scoring.test.js   scoring unit tests (node --test)
test/groq.test.js      Groq request, script check and retry tests (Groq is faked)
test/vercel.test.js    Vercel function tests (Groq is faked)
```

## Notes and limits

- Student data is stored only on the teacher’s phone (localStorage). Use **Download CSV** to keep a copy.
- Whisper formats its transcripts (punctuation, capitals, sometimes digits), and the normaliser undoes this. Like most speech models it leans towards fluent language, so it may sometimes tidy a child’s small slips. Telugu accuracy is lower than Hindi and English; `whisper-large-v3` is used for this reason.
- Groq's free tier has per-minute and per-day limits. A busy class may hit them; the app then asks the teacher to try again in a minute.
- Some phones have no Telugu or Hindi text-to-speech voice. The app then asks the teacher to read the question aloud.
