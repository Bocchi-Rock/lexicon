# Lexicon

**Lexicon** is a personal vocabulary and phrase notebook styled like a physical ruled notebook. Type any English word to look up its definition, phonetic spelling, and audio pronunciation automatically—or enter a multi-word phrase to get an AI-written explanation—and save everything locally to your own collection.

## Features

- **Instant word & phrase lookup**:
  - Single words—and expressions with leading articles/particles like `the Plague` or `a decree`—are checked against your saved words and the [Free Dictionary API](https://dictionaryapi.dev/) first (fetching IPA phonetics, audio pronunciation, example sentences, synonyms, antonyms, and all definitions) before ever calling AI.
  - Multi-word phrases (up to 120 characters) are explained via OpenAI.
  - **Sentence context (`**word**`)**: Enter a full sentence with a word or phrase wrapped in `**...**` (e.g., `Doubts began to **plague** her mind.`) to have OpenAI explain what that word means and how it works in that sentence.
  - Duplicate lookups are matched case-insensitively and jump straight to the saved word's page.
- **Tactile notebook UI & SFX**:
  - Theme-matched hardcover front cover with ribbed spine, highlighter-styled title, Ex Libris bookplate, Word of the Day preview, and 3D opening animation (`Shift + Click` for instant open).
  - 3D page-turn flips, rapid multi-page riffle when jumping to the first/last page, and 7 selectable color themes (`classic`, `kraft`, `chalkboard`, `midnight`, `wisteria`, `tide`, `sage`) saved in a cookie.
  - Procedural **Web Audio SFX** (cover open, paper page flips, rapid riffle, eraser brush, nuclear radiation hold-to-jump charge, magical restore chime, mastered star ping, and scroll toast) with a toolbar mute/unmute toggle (`🔊` / `🔇`, saved in the `sfx` cookie).
  - Scroll-style pop-up toast notifications and reduced-motion accessibility support (toning down motion while keeping the notebook feel).
- **Smart page navigation**:
  - Automatically opens to your last written page on launch.
  - Deep-link to any page with `?page=n` (e.g., `http://localhost:5173/?page=2`), skipping the cover and syncing `?page=` as you turn pages.
  - Hold **Previous page** or **Next page** (for `0.5s`+) to charge up with inward-attracted particles and riffle straight to the first or last page.
  - Click `Page X of Y` to jump to a specific page, or use keyboard shortcuts (`ArrowLeft` / `ArrowRight`, `Home` / `End`, `?`, and `Escape`).
- **Study, tags, spaced repetition & editing tools**:
  - **Pronounce (`🔊`)**: Plays the dictionary audio clip if available, falling back to browser text-to-speech (`speechSynthesis`).
  - **Cycle definitions (`1/N ↻`)**: Switch between multiple dictionary meanings (updating example sentences, synonyms, and antonyms) with an erase-and-rewrite animation.
  - **Inline edit (`✎`)**: Customize any meaning, add personal notes/example sentences, and assign comma-separated **tags** (`#literary`, `#work`).
  - **Mastery, Due & Tag filters**: Mark words as *Learning* or *Mastered* (`☆` / `★`), filter by `All`, `Learning`, `Mastered`, `Due`, or `#tag`, and search across words, meanings, examples, synonyms, tags, and notes.
  - **Random Review (`🎲`) & Word of the Day**: Jump directly to a random due/learning word for quick review, or preview the daily pick on the front cover.
  - **Quiz mode & Spaced Repetition**: Focused flashcard study session (`Due`, `Learning`, or `All` decks) with keyboard shortcuts (`Space`/`Enter` to reveal, `1`/`2` or `ArrowLeft`/`ArrowRight` to grade), live score & streak progress bar, end-of-round summary with *Review missed*, and spaced-repetition scheduling (`1d → 3d → 7d → 14d → 30d`).
  - **Eraser & Undo**: Rub out single words or clear all pages, with an **Undo** button in the scroll toast to restore deleted entries.
- **Import, Export & Print / PDF**:
  - Download your collection as **JSON** (`lexicon.json`) or **CSV** (`lexicon.csv`), import JSON backups (merging new entries), or print / save a formatted A4 PDF via the `⋯` menu.

---

## Architecture

Lexicon pairs a lightweight **React + Vite** notebook interface with a **Flask** backend that orchestrates dictionary lookups, optional AI phrase explanations, and local JSON persistence.

```mermaid
flowchart LR
  User["Browser (React + Vite :5173)"] -->|"/api/* (Vite proxy)"| API["Flask Server (app.py :5000)"]
  API -->|"Single word"| Dict["Free Dictionary API (dictionaryapi.dev)"]
  API -->|"Multi-word phrase"| AI["OpenAI Chat Completions"]
  API <-->|"Read / Write"| Store[("backend/words.json")]
  User <-->|"Theme cookie"| Browser["Browser Cookies & Web Speech / Audio"]
```

### Lookup & Pagination Flow

```mermaid
sequenceDiagram
  participant U as User / Browser
  participant R as React App
  participant F as Flask Backend
  participant E as Dictionary / OpenAI
  participant J as words.json

  U->>R: Open Lexicon (or ?page=n)
  R->>F: GET /api/words
  F->>J: load_words()
  F-->>R: Saved entries
  Note over R: Opens ?page=n (or last written page)

  U->>R: Type word or phrase + Enter
  R->>F: GET /api/define/<word>
  F->>J: Check case-insensitive duplicates
  alt Not saved yet
    F->>E: look_up_word() or explain_phrase()
    E-->>F: Meaning, POS, IPA, audio, definitions
    F->>J: save_words()
  end
  F-->>R: Updated words + target word
  R-->>U: Flip to word's page (auto-turns if page full)
```

### Notebook Features & Study Loop

```mermaid
flowchart TD
  Cover["Book Cover (skipped with ?page=n)"] --> Page["Ruled Notebook Page (6 rows/page)"]
  Page --> Search["Search & Filter (All / Learning / Mastered)"]
  Page --> Study["Row Actions"]
  Study --> Audio["Pronounce (Dictionary Audio / TTS)"]
  Study --> Cycle["Cycle Meanings (1/N Erase & Rewrite)"]
  Study --> Edit["Inline Edit (Meaning & Personal Note)"]
  Study --> Star["Toggle Mastered (☆ / ★)"]
  Page --> Quiz["Quiz Mode (Tap-to-Reveal Cards)"]
  Page --> Erase["Eraser + Scroll Toast Undo (Magical Restore)"]
  Page --> Data["⋯ Menu (Export JSON / CSV, Import JSON, A4 PDF)"]
```

---

## Keyboard Shortcuts & URL Params

| Shortcut / Param | Action |
| --- | --- |
| `?page=n` | Open directly to page `n` (1-based) and skip the cover |
| `ArrowLeft` / `ArrowRight` | Turn to the previous or next page |
| `Home` / `End` | Jump to the first or last page |
| `Escape` | Close eraser, edit form, page jumper, menu, or toast |

---

## Project Structure

```text
├── backend/
│   ├── app.py              # Flask API server & dictionary/OpenAI integration
│   ├── test_app.py         # Backend unit tests
│   ├── requirements.txt    # Python dependencies (flask, requests, python-dotenv)
│   ├── .env.example        # Sample environment config for OpenAI
│   └── words.json          # Local vocabulary storage (gitignored)
├── frontend/
│   ├── index.html          # HTML entry point & Google Fonts
│   ├── package.json        # React + Vite scripts and dependencies
│   ├── vite.config.js      # Proxies /api requests to Flask on port 5000
│   └── src/
│       ├── App.jsx             # Main notebook interface
│       ├── App.css             # Notebook, animations, themes, and print/PDF styles
│       ├── notebookUtils.js    # URL page parsing, filtering, CSV & JSON helpers
│       ├── notebookUtils.test.js # Frontend unit tests
│       ├── cookies.js          # Theme, SFX & legacy word cookie helpers
│       ├── legal.js            # Policy appendix pages
│       ├── sfx.js              # Procedural Web Audio API sound effects
│       └── themeFx.js          # Theme transition canvas effects
└── README.md
```

---

## Getting Started

You need **Python 3** and **Node.js 18+** (run the backend and frontend in two terminals).

### 1. Backend (Flask)

```bash
cd backend
pip install -r requirements.txt
python app.py
```

The API server runs at `http://127.0.0.1:5000` and saves entries to `backend/words.json`.

### 2. Frontend (React + Vite)

```bash
cd frontend
npm install
npm run dev
```

Open the URL printed by Vite (typically `http://localhost:5173`). Vite automatically proxies `/api/*` requests to `http://127.0.0.1:5000`.

### 3. Explaining Phrases with OpenAI (Optional)

Single-word definitions work out of the box without any API key. To enable phrase explanations:

1. Create an API key at <https://platform.openai.com/api-keys>.
2. Copy `backend/.env.example` to `backend/.env` and set your key:
   ```env
   OPENAI_API_KEY=your_api_key_here
   ```
   Optional environment variables supported by `backend/app.py`:
   - `OPENAI_MODEL` (defaults to `gpt-6-luna`)
   - `OPENAI_BASE_URL` (defaults to `https://api.openai.com/v1`)
3. Restart `python app.py`.

> Keep `backend/.env` private—`.gitignore` already excludes `.env` and `words.json`.

---

## Backend API Overview

- `GET /api/words` — List all saved entries.
- `GET /api/define/<word>` — Look up a word or phrase and append it if not already saved.
- `PATCH /api/words/<word>` — Update `meaning`, `part_of_speech`, `note`, or `mastered`.
- `DELETE /api/words/<word>` — Remove a single entry (case-insensitive).
- `DELETE /api/words` — Clear all saved entries.
- `POST /api/words/restore` — Restore deleted entries (used by Undo).
- `POST /api/words/import` — Import entries in `merge` or `replace` mode.

---

## Production Hosting (Wispbyte)

To host Lexicon as a single **Flask** app serving the built React frontend:

1. **Build the frontend locally:**
   ```bash
   cd frontend
   npm install
   npm run build
   ```
   This outputs the static production bundle to `frontend/dist/`.

2. **Serve `dist/` from `backend/app.py`:**
   Configure Flask with `static_folder="dist"`, a catch-all route serving `index.html` for non-`/api/*` paths, and bind to `0.0.0.0` using the `PORT` / `SERVER_PORT` environment variable (with `debug=False`).

3. **Upload to Wispbyte:**
   Place `app.py`, `requirements.txt`, `dist/`, and optional `.env` / `words.json` in the server root, install `requirements.txt`, and start with `python app.py` (or `gunicorn -w 1 --threads 4 -b 0.0.0.0:$PORT app:app`).

---

## Running Tests

**Frontend tests:**
```bash
cd frontend
npm test
```

**Backend tests:**
```bash
cd backend
python -m unittest test_app.py
```

---

## License

Lexicon's original source code is licensed under the MIT License.

You are free to use, modify, distribute, and commercially
use the original code, subject to the MIT License terms.

Third-party dictionary content, audio, fonts, and other
resources are not covered by this license and remain
subject to their respective licensing terms.

See [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)
for details.