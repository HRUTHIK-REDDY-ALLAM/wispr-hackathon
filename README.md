# Vaachak (वाचक · వాచక)

A simple, mobile-friendly web app that helps government school teachers in India check how well children read aloud, in **Hindi, Telugu and English**.

- **Speech-to-text:** only the [Wispr Flow API](https://api-docs.wisprflow.ai/), offered to the app as a tool on Vaachak's own **MCP server** (Model Context Protocol). No other AI service is used.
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

Needs **Node.js 20.12 or newer**. There are no npm packages to install.

```bash
cp .env.example .env        # then put your Wispr Flow key in .env
npm start                   # web app at http://localhost:3000, MCP server at /mcp
npm test                    # scoring and MCP unit tests
```

`.env`:

```
WISPR_API_KEY=fl-your-key-here   # read only by the MCP server
MCP_AUTH_TOKEN=                  # optional: bearer token for /mcp (see below)
MCP_SERVER_URL=                  # optional: use an MCP server running elsewhere
PORT=3000
```

### On an Android phone

Browsers only allow the microphone on **HTTPS** (or `localhost`). To use a phone, either deploy the app to any Node host with HTTPS (Render, Railway, Fly.io, a VM behind Caddy/Nginx) and set `WISPR_API_KEY` there, or open a temporary HTTPS tunnel to your laptop, for example:

```bash
cloudflared tunnel --url http://localhost:3000
```

Open the HTTPS link in Chrome on the phone and use **Add to Home screen** for an app-like icon.

## Architecture: Wispr Flow through MCP

```
browser ──POST /api/transcribe──▶ web backend ──MCP tools/call──▶ Vaachak MCP server ──▶ Wispr Flow API
         { audio, language }      (MCP client)   transcribe_reading   (holds WISPR_API_KEY)
```

The web backend never calls Wispr Flow itself. It is an **MCP client**: it calls the `transcribe_reading` tool on Vaachak's **MCP server**, and only that server holds the Wispr key and talks to Wispr Flow. The same server can be used by any other MCP client (Claude, an IDE, an agent).

1. The browser records with `MediaRecorder`, decodes the audio, resamples it to **16 kHz mono 16-bit PCM WAV** and base64-encodes it.
2. The browser sends `{ audio, language }` to the web backend (`POST /api/transcribe`). The browser never sees any key.
3. The backend's MCP client ([`mcp/client.js`](mcp/client.js)) calls the tool over MCP (JSON-RPC 2.0, Streamable HTTP):
   ```json
   { "jsonrpc": "2.0", "id": 2, "method": "tools/call",
     "params": { "name": "transcribe_reading", "arguments": { "audio_base64": "<base64 wav>", "language": "te" } } }
   ```
4. The MCP server ([`mcp/server.js`](mcp/server.js)) checks the language and audio format, then ([`mcp/wispr.js`](mcp/wispr.js)) exchanges the org key (`fl-…`) for a short-lived client token (`POST /api/v1/dash/generate_access_token`, cached until it expires) and calls
   `POST https://platform-api.wisprflow.ai/api/v1/dash/client_api` with:
   ```json
   { "audio": "<base64 wav>", "language": ["te"], "context": { "app": { "name": "Vaachak", "type": "other" }, "dictionary_context": [] } }
   ```
   The tool returns `{ "text", "detected_language", "processing_ms" }`.
5. **The passage text is never sent** (no dictionary words, no textbox or page content), so the transcript reflects what the child actually said.

If the recording is silent, the app says so and does not call the server. The backend limits the body size and rate-limits requests per IP.

### MCP tools

| Tool | Input | Output |
| --- | --- | --- |
| `transcribe_reading` | `audio_base64` (16 kHz WAV, base64), `language` (`hi`, `te` or `en`) | `text`, `detected_language`, `processing_ms` |
| `speech_service_status` | none | `ready`, `message` (used by `/api/health` and the app's warning banner) |

The server is hand-written (no SDK, still zero npm packages). It supports MCP protocol versions `2025-06-18`, `2025-03-26` and `2024-11-05`, and two transports:

- **Streamable HTTP** at `POST /mcp`, inside the web server. Every request needs `Authorization: Bearer <MCP_AUTH_TOKEN>`. If `MCP_AUTH_TOKEN` is empty, a random token is made at startup, so `/mcp` can only be used by the web app itself. Set the token to let other MCP clients connect.
- **stdio**, for clients that start a local process: `npm run mcp` (or `node mcp/stdio.js`). It reads `WISPR_API_KEY` from this folder's `.env`.

To run the MCP server apart from the web app (for example one MCP server shared by many schools' web apps), run Vaachak with `WISPR_API_KEY` and `MCP_AUTH_TOKEN` on the speech server, and set `MCP_SERVER_URL=https://<that host>/mcp` and the same `MCP_AUTH_TOKEN` on the web app. The web app then needs no Wispr key.

### Use the tools from Claude

Claude Code, over stdio:

```bash
claude mcp add vaachak -- node /full/path/to/vaachak/mcp/stdio.js
```

Claude Desktop (`claude_desktop_config.json`):

```json
{ "mcpServers": { "vaachak": { "command": "node", "args": ["C:/full/path/to/vaachak/mcp/stdio.js"] } } }
```

Over HTTP, with `MCP_AUTH_TOKEN` set in `.env`:

```bash
claude mcp add --transport http vaachak http://localhost:3000/mcp --header "Authorization: Bearer <MCP_AUTH_TOKEN>"
```

**Not the same as Wispr's own MCP server.** Wispr Flow also offers an MCP server (`https://api.wisprflow.ai/connect/mcp`), but it is read-only access to a user's Notetaker meetings, notes and calendar, signed in through the browser, and it has no tool that turns audio into text. Vaachak needs speech-to-text, so it runs its own MCP server around the Wispr Flow Voice Interface API.

## How scoring works (no AI)

All rules are in [`public/js/scoring.js`](public/js/scoring.js).

1. **Normalise** both the passage and the transcript: lower case, strip punctuation, turn digits into number words, and fold spelling and pronunciation variants so regional speech is not penalised. Examples: nukta (ज़/ज), chandrabindu and anusvara (हँ/हं), half-nasal and anusvara (हिन्दी/हिंदी), long and short vowels (ि/ी, ు/ూ, ె/ే), श/ष/स, ण/न, ళ/ల.
2. **Fuzzy match** words. Words of 4–6 characters may differ by 1 edit and longer words by 2. A single vowel-sign difference is accepted on short Hindi and Telugu words (సంత/సంతా).
3. **Align** passage words with spoken words using word-level edit distance. Each passage word is marked correct, wrong (misread), skipped, or *not reached* (after the last word the child read). Repeated or extra words are ignored.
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
server.js              web backend: static files, /api/transcribe and /api/health (MCP client), hosts /mcp
mcp/server.js          MCP server: tools, JSON-RPC handling, Streamable HTTP transport
mcp/stdio.js           MCP server over stdio (npm run mcp)
mcp/client.js          small MCP client used by the web backend
mcp/wispr.js           Wispr Flow Voice Interface API (only the MCP server uses it)
lib/http.js            JSON response and body helpers
public/index.html      app shell
public/css/style.css   mobile-first styles
public/js/app.js       screens and flow
public/js/audio.js     recording, 16 kHz WAV encoding, speech timing
public/js/scoring.js   normalisation, alignment, WCPM, accuracy, level
public/js/speech.js    browser text-to-speech
public/js/data.js      passages, questions, practice sets, sample students
public/js/storage.js   saves the class on the device (localStorage)
test/scoring.test.js   scoring unit tests (node --test)
test/mcp.test.js       MCP server, transport and client tests (Wispr is faked)
```

## Notes and limits

- Student data is stored only on the teacher’s phone (localStorage). Use **Download CSV** to keep a copy.
- Wispr Flow formats its transcripts (punctuation, capitals, digits), and the normaliser undoes this. Because it is a dictation tool, it may sometimes tidy a child’s small slips.
- Some phones have no Telugu or Hindi text-to-speech voice. The app then asks the teacher to read the question aloud.
