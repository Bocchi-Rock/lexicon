# A tiny web server that looks up English words.
import json
import os
from pathlib import Path
from urllib.parse import quote

import requests
from dotenv import load_dotenv
from flask import Flask, jsonify, request

# Read settings (like your API key) from the file named .env in this folder
load_dotenv()

app = Flask(__name__)

DICTIONARY_URL = "https://api.dictionaryapi.dev/api/v2/entries/en/"

# Phrases are explained by OpenAI. The key is read from your .env file, so it
# never appears in the code or in the browser.
OPENAI_URL = os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1") + "/chat/completions"
OPENAI_MODEL = os.environ.get("OPENAI_MODEL", "gpt-6-luna")
MAX_PHRASE_LENGTH = 120


class LookupProblem(Exception):
    """A problem we can explain to the person using the notebook."""

    def __init__(self, message, status):
        super().__init__(message)
        self.message = message
        self.status = status


def look_up_word(word):
    """One word: ask the dictionary."""
    response = requests.get(DICTIONARY_URL + quote(word), timeout=10)
    if response.status_code == 404:
        raise LookupProblem(f'No meaning found for "{word}". Check the spelling.', 404)
    response.raise_for_status()
    data = response.json()

    definitions = []
    for m in data[0].get("meanings", []):
        pos = m.get("partOfSpeech", "")
        for d in m.get("definitions", []):
            text = d.get("definition")
            if text:
                definitions.append({"part_of_speech": pos, "meaning": text})

    first = definitions[0]
    entry = {
        "word": data[0]["word"],
        "part_of_speech": first["part_of_speech"],
        "meaning": first["meaning"],
    }
    if len(definitions) > 1:
        entry["definitions"] = definitions

    # The spelling of the sound, like /ˈdæɡ.ɚ/. Not every word has one.
    sounds = [data[0].get("phonetic")] + [p.get("text") for p in data[0].get("phonetics", [])]
    phonetic = next((text for text in sounds if text), None)
    if phonetic:
        entry["phonetic"] = phonetic

    audio = next((p.get("audio") for p in data[0].get("phonetics", []) if p.get("audio")), None)
    if audio:
        entry["audio"] = f"https:{audio}" if audio.startswith("//") else audio

    return entry


def explain_phrase(phrase):
    """Several words: ask OpenAI to explain what the phrase means."""
    key = os.environ.get("OPENAI_API_KEY")
    if not key:
        raise LookupProblem("Explaining phrases needs an OpenAI API key. See the README.", 501)
    if len(phrase) > MAX_PHRASE_LENGTH:
        raise LookupProblem(f"Keep phrases under {MAX_PHRASE_LENGTH} characters.", 400)

    response = requests.post(
        OPENAI_URL,
        headers={"Authorization": f"Bearer {key}"},
        json={
            "model": OPENAI_MODEL,
            "max_completion_tokens": 1500,  # these models "think" first, so leave room
            "messages": [
                {
                    "role": "system",
                    "content": "You explain English phrases for a vocabulary notebook. Reply with "
                               "only one or two plain sentences saying what the phrase means or "
                               "describes. Do not repeat the phrase and do not add an introduction.",
                },
                {"role": "user", "content": phrase},
            ],
        },
        timeout=60,
    )
    if response.status_code != 200:
        # OpenAI explains what went wrong, for example a wrong key or no credit left
        try:
            reason = response.json()["error"]["message"]
        except (ValueError, KeyError, TypeError):
            reason = f"status {response.status_code}"
        raise LookupProblem(f"OpenAI said: {reason}", 502)

    text = response.json()["choices"][0]["message"]["content"].strip()
    return {"word": phrase, "part_of_speech": "phrase", "meaning": text}


# Your words are saved in words.json, next to this file
WORDS_FILE = Path(__file__).with_name("words.json")


def load_words():
    """Read the saved list. An empty list if nothing is saved yet."""
    if not WORDS_FILE.exists():
        return []
    return json.loads(WORDS_FILE.read_text(encoding="utf-8"))


def save_words(words):
    """Write the whole list back to the file."""
    WORDS_FILE.write_text(json.dumps(words, indent=2, ensure_ascii=False), encoding="utf-8")


def find_word_index(words, target):
    """Locate a saved entry case-insensitively."""
    needle = target.strip().lower()
    return next((i for i, w in enumerate(words) if w.get("word", "").strip().lower() == needle), -1)


def sanitize_entry(raw):
    """Validate and normalize an imported or restored word entry."""
    if not isinstance(raw, dict):
        return None
    word = str(raw.get("word", "")).strip()
    meaning = str(raw.get("meaning", "")).strip()
    if not word or not meaning:
        return None

    entry = {
        "word": word,
        "part_of_speech": str(raw.get("part_of_speech", "")).strip() or "word",
        "meaning": meaning,
    }
    if raw.get("phonetic"):
        entry["phonetic"] = str(raw["phonetic"]).strip()
    if raw.get("audio"):
        audio = str(raw["audio"]).strip()
        entry["audio"] = f"https:{audio}" if audio.startswith("//") else audio
    if raw.get("note"):
        note = str(raw["note"]).strip()
        if note:
            entry["note"] = note
    if raw.get("mastered"):
        entry["mastered"] = True
    if isinstance(raw.get("definitions"), list):
        defs = [
            {
                "part_of_speech": str(d.get("part_of_speech", "")).strip(),
                "meaning": str(d.get("meaning", "")).strip(),
            }
            for d in raw["definitions"]
            if isinstance(d, dict) and str(d.get("meaning", "")).strip()
        ]
        if len(defs) > 1:
            entry["definitions"] = defs
    return entry


@app.route("/api/words")
def get_words():
    return jsonify(load_words())


@app.route("/api/words/<path:word>", methods=["PATCH"])
def update_word(word):
    data = request.get_json(silent=True) or {}
    words = load_words()
    index = find_word_index(words, word)
    if index < 0:
        return jsonify(error=f'"{word}" was not found.'), 404

    entry = dict(words[index])
    if "meaning" in data:
        meaning = str(data["meaning"]).strip()
        if not meaning:
            return jsonify(error="Meaning cannot be empty."), 400
        entry["meaning"] = meaning
    if "part_of_speech" in data:
        pos = str(data["part_of_speech"]).strip()
        if pos:
            entry["part_of_speech"] = pos
    if "note" in data:
        note = str(data["note"]).strip()
        if note:
            entry["note"] = note
        else:
            entry.pop("note", None)
    if "mastered" in data:
        if data["mastered"]:
            entry["mastered"] = True
        else:
            entry.pop("mastered", None)

    words[index] = entry
    save_words(words)
    return jsonify(words=words, entry=entry)


@app.route("/api/words/<path:word>", methods=["DELETE"])
def delete_word(word):
    needle = word.strip().lower()
    words = [w for w in load_words() if w.get("word", "").strip().lower() != needle]
    save_words(words)
    return jsonify(words)


@app.route("/api/words", methods=["DELETE"])
def delete_all():
    save_words([])
    return jsonify([])


@app.route("/api/words/restore", methods=["POST"])
def restore_words():
    data = request.get_json(silent=True) or {}
    raw_entries = data.get("entries")
    if not isinstance(raw_entries, list) or not raw_entries:
        return jsonify(error="Nothing to restore."), 400

    words = load_words()
    index = data.get("index")
    if len(raw_entries) == 1 and isinstance(index, int) and 0 <= index <= len(words):
        entry = sanitize_entry(raw_entries[0])
        if not entry:
            return jsonify(error="Invalid entry to restore."), 400
        if find_word_index(words, entry["word"]) < 0:
            words.insert(index, entry)
    else:
        for raw in raw_entries:
            entry = sanitize_entry(raw)
            if entry and find_word_index(words, entry["word"]) < 0:
                words.append(entry)

    save_words(words)
    return jsonify(words=words)


@app.route("/api/words/import", methods=["POST"])
def import_words():
    data = request.get_json(silent=True) or {}
    raw_entries = data.get("entries")
    mode = data.get("mode", "merge")
    if not isinstance(raw_entries, list):
        return jsonify(error="Expected a list of word entries."), 400
    if mode not in ("merge", "replace"):
        return jsonify(error="Import mode must be merge or replace."), 400

    cleaned = []
    seen = set()
    for raw in raw_entries:
        entry = sanitize_entry(raw)
        if not entry:
            continue
        key = entry["word"].lower()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(entry)

    if not cleaned and raw_entries:
        return jsonify(error="No valid word entries found in that file."), 400

    words = [] if mode == "replace" else load_words()
    added = 0
    for entry in cleaned:
        if find_word_index(words, entry["word"]) < 0:
            words.append(entry)
            added += 1

    save_words(words)
    return jsonify(words=words, added=added)


# When React asks for /api/define/apple, Flask runs this function
# and passes "apple" in as the variable `word`.
@app.route("/api/define/<path:word>")
def define(word):
    word = word.strip()
    try:
        # Check existing entries case-insensitively before making an external request
        words = load_words()
        existing_index = find_word_index(words, word)
        if existing_index >= 0:
            return jsonify(words=words, word=words[existing_index]["word"])

        # more than one word means a phrase
        if " " in word:
            print(f'[AI] "{word}" -> asking OpenAI ({OPENAI_MODEL})', flush=True)
            entry = explain_phrase(word)
        else:
            print(f'[Dictionary] "{word}" -> asking the free dictionary (no AI)', flush=True)
            entry = look_up_word(word)

        # Add it to the file, unless it is already there (case-insensitive)
        existing_index = find_word_index(words, entry["word"])
        if existing_index < 0:
            words.append(entry)
            save_words(words)
            saved_word = entry["word"]
        else:
            saved_word = words[existing_index]["word"]
        return jsonify(words=words, word=saved_word)

    except LookupProblem as problem:
        return jsonify(error=problem.message), problem.status
    except (requests.RequestException, ValueError, KeyError, IndexError, AttributeError):
        return jsonify(error="The lookup service didn't answer properly. Try again."), 502


if __name__ == "__main__":
    app.run(port=5000, debug=True)