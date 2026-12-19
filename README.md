# Lexicon

**Lexicon** is a personal vocabulary and phrase notebook styled like a physical ruled notebook. Type any English word to look up its definition, phonetic spelling, and audio pronunciation automatically—or enter a multi-word phrase to get an AI-written explanation—and save everything locally to your own collection.

## Features

- **Instant word & phrase lookup**:
  - Single words are fetched from the [Free Dictionary API](https://dictionaryapi.dev/) with IPA phonetics, audio pronunciation (when available), and all returned definitions.
  - Multi-word phrases (up to 120 characters) can be explained via OpenAI.
  - Duplicate lookups are matched case-insensitively and jump straight to the saved word's page.
- **Tactile notebook UI**:
  - Opening cover animation, 3D page-turn flips, and 7 selectable color themes (`classic`, `kraft`, `chalkboard`, `midnight`, `wisteria`, `tide`, `sage`) saved in a cookie.
  - Scroll-style pop-up toast notifications and reduced-motion accessibility support.
- **Smart page navigation**:
  - Automatically opens to your last written page on launch.
  - Deep-link to any page with `?page=n` (e.g., `http://localhost:5173/?page=2`), skipping the cover and syncing `?page=` as you turn pages.
  - Click `Page X of Y` to jump to a specific page, or use keyboard shortcuts (`ArrowLeft` / `ArrowRight`, `Home` / `End`, and `Escape`).
- **Study & editing tools**:
  - **Pronounce (`🔊`)**: Plays the dictionary audio clip if available, falling back to browser text-to-speech (`speechSynthesis`).
  - **Cycle definitions (`1/N ↻`)**: Switch between multiple dictionary meanings with an erase-and-rewrite animation.
  - **Inline edit (`✎`)**: Customize any meaning and add personal notes or example sentences.
  - **Mastery tracking (`☆` / `★`)**: Mark words as *Learning* or *Mastered* and filter with the status pills or search bar (searches words, meanings, and notes).
  - **Quiz mode**: Hide meanings behind tap-to-reveal cards with `Reveal all` / `Hide all` and quick `Got it ✓` / `Still learning` actions.
  - **Eraser & Undo**: Rub out single words or clear all pages, with an **Undo** button in the scroll toast to restore deleted entries.
- **Import, Export & Print / PDF**:
  - Download your collection as **JSON** (`lexicon.json`) or **CSV** (`lexicon.csv`), import JSON backups (merging new entries), or print / save a formatted A4 PDF via the `⋯` menu.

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
│       ├── cookies.js          # Theme persistence & legacy word cookie migration
│       ├── legal.js            # Policy bookmark pages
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
   - `OPENAI_MODEL` (defaults to `gpt-5-nano`)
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
