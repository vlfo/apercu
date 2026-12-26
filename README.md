# Apercu

Apercu turns notes, or a PDF, DOCX, TXT or MD file, into a study guide. One build gives an overview, key ideas, takeaways, mnemonics, explanations, flashcards, a quiz of 10 or more multiple-choice questions, and 2 to 4 extra sections written for the material. Guides are available in English, Finnish, Swedish, Spanish and German, at three explanation depths.

The app is one Python HTTP server and a static front-end. It needs no third-party Python packages, sets no cookies, and the browser makes no third-party requests.

## Features

- Paste notes, or upload a PDF, DOCX, TXT or MD file (up to 15 MB).
- PDF.js and Mammoth.js are bundled in `static/vendor/`, so PDF and DOCX uploads work without a CDN.
- Self-hosted fonts (`static/fonts/`) and brand images (`static/icons/`, `static/og-image.png`).
- Guide tabs: Overview, Mnemonics, Explanations, Flashcards, Quiz, plus 2 to 4 extra sections.
- Quiz with 10 or more questions. Every question has exactly four options, instant feedback, a progress bar and a final score.
- Download the whole guide as a Markdown file.
- Request size limits, rate limits and a same-origin guard on the API.
- Privacy policy and Terms of Use pages, plus `/robots.txt`, `/llms.txt`, `/agents.txt` and `/site.webmanifest`.

## Requirements

- Python 3.9 or newer (standard library only).
- A modern browser with JavaScript.
- An NVIDIA API key for the AI service (see [AI service](#ai-service)).

## Quick start

1. Create a local `.env` file from the example and add your NVIDIA API key:

   ```bash
   cp .env.example .env
   ```

   Edit `.env` and set `NVIDIA_API_KEY`. Never commit `.env`.
2. Start the server:

   ```bash
   python3 server.py
   ```
3. Open <http://127.0.0.1:8000>.
4. Paste notes (at least 40 characters) or choose a file, pick a depth and a language, then select **Build study guide**.

The first build can take 30 to 120 seconds. The server calls `NVIDIA_MODEL` first and tries `NVIDIA_FALLBACK_MODEL` when the first call fails.

## Configuration

Apercu reads these variables from the shell or from `.env`:

| Variable | Default | Purpose |
| --- | --- | --- |
| `NVIDIA_API_KEY` | (empty) | API key for the NVIDIA integrate API. Without it, `/api/health` reports `has_key: false` and builds return a clear error. |
| `NVIDIA_MODEL` | `thinkingmachines/inkling-2-mini` | Primary model. |
| `NVIDIA_FALLBACK_MODEL` | `nvidia/nemotron-3-nano-omni-30b-a3b-reasoning` | Model tried when the primary model fails. Set it equal to `NVIDIA_MODEL` to turn the fallback off. |
| `HOST` | `127.0.0.1` | Address the server listens on. |
| `PORT` | `8000` | Port the server listens on. |
| `SITE_URL` | (empty) | Public base URL, for example `https://apercu.example.com`. Used for canonical and social links. When empty, those link tags are removed. |
| `TRUST_PROXY` | `0` | Set it to `1` only when a reverse proxy you control sits in front of Apercu and sets `X-Forwarded-For`. |
| `GLOBAL_RATE_LIMIT` | `600` | Page and API requests per minute for all visitors together. |
| `PAGE_RATE_LIMIT` | `180` | Page requests per minute for each visitor address. |
| `GENERATE_RATE_LIMIT` | `5` | Study guide builds per minute for each visitor address. |
| `GENERATE_HOURLY_LIMIT` | `20` | Study guide builds per hour for each visitor address. |
| `MAX_CONCURRENT_GENERATES` | `3` | Study guide builds that run at the same time. |
| `MAX_CONCURRENT_CONNECTIONS` | `64` | Connections that stay open at the same time. |
| `REQUEST_READ_TIMEOUT` | `20` | Seconds a connection may take to send its request. |

## Tests

The test suite uses Python's standard `unittest` module. It needs no network access and no API key:

```bash
python3 -m unittest discover -s tests -t . -v
```

The tests cover:

- quiz validation: exactly four options per question, a valid answer index, and at least ten valid questions;
- guide JSON parsing and required keys;
- bundled static assets: PDF.js, Mammoth.js, fonts and brand images;
- HTTP content types and caching for fonts and document readers;
- the same-origin guard on `POST /api/generate`.

## API

### `GET /api/health`

Returns JSON with the active model names:

```json
{"ok": true, "model": "thinkingmachines/inkling-2-mini", "fallback_model": "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", "has_key": true}
```

### `POST /api/generate`

Headers: `Content-Type: application/json` and `X-Requested-With: apercu`.

Request body:

```json
{"text": "your notes, 40 to 50000 characters", "level": "Intermediate", "language": "English"}
```

`level` is one of `Beginner-friendly`, `Intermediate` or `Advanced`. `language` is one of `English`, `Finnish`, `Swedish`, `Spanish` or `German`.

A successful reply is JSON with `title`, `summary`, `key_ideas`, `takeaways`, `mnemonics`, `explanations`, `flashcards`, `quiz` and `sections`. Every quiz question has exactly four options, `answer_index` is an integer from 0 to 3, and the guide is rejected if fewer than ten valid questions remain. Invalid questions are dropped, never given a default answer.

## Project structure

| Path | Use |
| --- | --- |
| `server.py` | HTTP server, API routes, system prompt, validation and rate limits |
| `index.html`, `privacy.html`, `terms.html` | Pages |
| `static/app.js`, `static/styles.css` | Front-end logic, file parsing and styles |
| `static/vendor/` | Bundled PDF.js 3.11.174 and Mammoth.js 1.8.0 |
| `static/fonts/` | Bundled Clash Display WOFF2 subsets (weights 400, 500 and 600) |
| `static/icons/`, `static/og-image.png` | Icons and link preview image |
| `tests/` | Test suite |

## Deployment

- Run `python3 server.py` behind a reverse proxy that provides HTTPS.
- Set `SITE_URL` to the public origin, keep `HOST=127.0.0.1`, and set `TRUST_PROXY=1` only when the proxy sets `X-Forwarded-For`.
- Provide `NVIDIA_API_KEY` through the environment or a server-side `.env`. Do not put keys in the repository or under `static/`.
- The server has no database and no build step. Static files are served from `static/` directly.
- Rate limit counters live in process memory and reset when the server restarts.

## How to demo (for reviewers)

1. Start the server with a valid `NVIDIA_API_KEY` (see [Quick start](#quick-start)).
2. Open <http://127.0.0.1:8000> and paste notes, or upload a PDF or DOCX file to test the bundled document readers.
3. Select **Build study guide**. The guide appears in tabs: Overview, Mnemonics, Explanations, Flashcards, Quiz and extra sections.
4. Answer quiz questions. Each question has four options, shows feedback, and you get a score at the end.
5. Select **Download .md** to save the guide.
6. Optional: open `/api/health` to confirm the model names and that a key is loaded.

A hosted demo of the same app runs at <https://hackathon-yatizm-preview.freebuff.site/>. It allows 10 builds per minute and 60 builds per hour for each visitor address.

## AI service

- Apercu sends the submitted text to the NVIDIA integrate API at `https://integrate.api.nvidia.com/v1/chat/completions`. You need your own NVIDIA account and API key.
- Account access, pricing and terms are set by NVIDIA. Check <https://build.nvidia.com> and NVIDIA's terms before you rely on the service. This repository includes no API key and makes no claim that the API is free.
- The browser talks only to the Apercu server. The server forwards the text to NVIDIA only when the visitor selects **Build study guide**. See `privacy.html`.

## Limitations

- A build is one AI request. Long notes can take a minute or more, and the AI service can time out.
- The AI can make mistakes. Users should check important facts against their source.
- A guide needs at least 40 characters and at most 50000 characters of source text.

## Credits and licenses

- Fonts: Clash Display by Indian Type Foundry, from Fontshare. ITF Free Font License; see `static/fonts/README.txt`.
- PDF.js 3.11.174, Apache-2.0; Mammoth.js 1.8.0, BSD-2-Clause; see `static/vendor/README.txt`.
- Apercu is being built with the assistance of Deepseek V4.1 Flash and Solar Pro 4.
- Project license: MIT; see `LICENSE`.
