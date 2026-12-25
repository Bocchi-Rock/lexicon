# A tiny web server that looks up English words.
import json
import os
import re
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
MAX_SENTENCE_LENGTH = 300


class LookupProblem(Exception):
    """A problem we can explain to the person using the notebook."""

    def __init__(self, message, status):
        super().__init__(message)
        self.message = message
        self.status = status


def clean_word_list(items, limit=6):
    """Deduplicate and trim a list of short string items (tags, synonyms, antonyms)."""
    if not isinstance(items, list):
        return []
    out = []
    seen = set()
    for raw in items:
        text = str(raw or "").strip()
        if not text:
            continue
        key = text.lower()
        if key not in seen:
            seen.add(key)
            out.append(text)
            if len(out) >= limit:
                break
    return out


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
        meaning_syns = m.get("synonyms") or []
        meaning_ants = m.get("antonyms") or []
        for d in m.get("definitions", []):
            text = d.get("definition")
            if text:
                item = {"part_of_speech": pos, "meaning": text}
                example = (d.get("example") or "").strip()
                if example:
                    item["example"] = example
                syns = clean_word_list((d.get("synonyms") or []) + meaning_syns, limit=5)
                if syns:
                    item["synonyms"] = syns
                ants = clean_word_list((d.get("antonyms") or []) + meaning_ants, limit=5)
                if ants:
                    item["antonyms"] = ants
                definitions.append(item)

    first = definitions[0]
    entry = {
        "word": data[0]["word"],
        "part_of_speech": first["part_of_speech"],
        "meaning": first["meaning"],
    }
    if first.get("example"):
        entry["example"] = first["example"]
    if first.get("synonyms"):
        entry["synonyms"] = first["synonyms"]
    if first.get("antonyms"):
        entry["antonyms"] = first["antonyms"]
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


def ask_openai(system_prompt, user_content, max_length, too_long_message):
    """Send a short prompt to OpenAI and return the trimmed text answer."""
    key = os.environ.get("OPENAI_API_KEY")
    if not key:
        raise LookupProblem("Explaining phrases needs an OpenAI API key. See the README.", 501)
    if len(user_content) > max_length:
        raise LookupProblem(too_long_message, 400)

    response = requests.post(
        OPENAI_URL,
        headers={"Authorization": f"Bearer {key}"},
        json={
            "model": OPENAI_MODEL,
            "max_completion_tokens": 1500,  # these models "think" first, so leave room
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_content},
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

    return response.json()["choices"][0]["message"]["content"].strip()


def explain_phrase(phrase):
    """Several words: ask OpenAI to explain what the phrase means."""
    text = ask_openai(
        "You explain English phrases for a vocabulary notebook. Reply with "
        "only one or two plain sentences saying what the phrase means or "
        "describes. Do not repeat the phrase and do not add an introduction.",
        phrase,
        MAX_PHRASE_LENGTH,
        f"Keep phrases under {MAX_PHRASE_LENGTH} characters.",
    )
    return {"word": phrase, "part_of_speech": "phrase", "meaning": text}


def explain_word_in_sentence(target, sentence):
    """Explain how a highlighted **word** is used and what it means in a sentence."""
    text = ask_openai(
        "You explain English words in context for a vocabulary notebook. "
        "Given a sentence and a highlighted word or phrase, reply with only one or two "
        "plain sentences explaining what the highlighted part means and how it works in that "
        "specific sentence. Do not repeat the whole sentence and do not add an introduction.",
        f'Highlighted: "{target}"\nSentence: {sentence}',
        MAX_SENTENCE_LENGTH + 80,
        f"Keep sentences under {MAX_SENTENCE_LENGTH} characters.",
    )
    return {
        "word": target,
        "part_of_speech": "in context",
        "meaning": text,
        "note": f'In: "{sentence}"',
    }


def explain_words_in_sentence(targets, sentence):
    """Explain one or more highlighted **words** in the context of `sentence`."""
    if len(targets) == 1:
        return [explain_word_in_sentence(targets[0], sentence)]

    numbered = "\n".join(f"{i + 1}. {t}" for i, t in enumerate(targets))
    raw = ask_openai(
        "You explain English words in context for a vocabulary notebook. "
        "Given a sentence and a numbered list of highlighted words or phrases, "
        "reply ONLY with a JSON array of objects, one per item in the same order: "
        '[{"word": "...", "meaning": "..."}]. '
        "Each meaning must be one or two plain sentences explaining what that highlighted "
        "part means and how it works in that specific sentence.",
        f"Sentence: {sentence}\nHighlighted:\n{numbered}",
        MAX_SENTENCE_LENGTH + 200,
        f"Keep sentences under {MAX_SENTENCE_LENGTH} characters.",
    )

    cleaned_json = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw.strip(), flags=re.IGNORECASE)
    parsed = None
    try:
        data = json.loads(cleaned_json)
        if isinstance(data, dict) and isinstance(data.get("items"), list):
            data = data["items"]
        if isinstance(data, list):
            parsed = data
    except ValueError:
        parsed = None

    if not parsed:
        # Fallback if the model didn't return strict JSON: explain each individually
        return [explain_word_in_sentence(t, sentence) for t in targets]

    entries = []
    for i, target in enumerate(targets):
        item = parsed[i] if i < len(parsed) and isinstance(parsed[i], dict) else {}
        meaning = str(item.get("meaning", "")).strip()
        if not meaning:
            entries.append(explain_word_in_sentence(target, sentence))
        else:
            entries.append({
                "word": target,
                "part_of_speech": "in context",
                "meaning": meaning,
                "note": f'In: "{sentence}"',
            })
    return entries


def parse_highlighted_sentence(text):
    """Extract (targets_list, clean_sentence) when words/phrases are wrapped in **...**."""
    if "**" not in text:
        return None, None
    matches = re.findall(r"\*\*(.*?)\*\*", text)
    if not matches:
        return None, None

    targets = []
    seen = set()
    for raw in matches:
        item = re.sub(r"\s+", " ", raw).strip()
        if not item:
            raise LookupProblem("Put a word or phrase inside **...** to highlight it.", 400)
        key = item.lower()
        if key not in seen:
            seen.add(key)
            targets.append(item)

    clean_sentence = re.sub(r"\*\*(.*?)\*\*", lambda m: m.group(1), text)
    clean_sentence = re.sub(r"\s+", " ", clean_sentence).strip()
    return targets, clean_sentence


def strip_leading_article(text):
    """Return the single word after a leading article/particle (the, a, an, to), or None."""
    match = re.fullmatch(r"(?:the|a|an|to)\s+([^\s]+)", text, re.IGNORECASE)
    if not match:
        return None
    base = match.group(1).strip("\"'.,!?;:()")
    return base or None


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
    if raw.get("example"):
        example = str(raw["example"]).strip()
        if example:
            entry["example"] = example
    syns = clean_word_list(raw.get("synonyms"), limit=5)
    if syns:
        entry["synonyms"] = syns
    ants = clean_word_list(raw.get("antonyms"), limit=5)
    if ants:
        entry["antonyms"] = ants
    tags = clean_word_list(raw.get("tags"), limit=8)
    if tags:
        entry["tags"] = tags
    if isinstance(raw.get("streak"), int) and raw["streak"] > 0:
        entry["streak"] = raw["streak"]
    if raw.get("next_review"):
        entry["next_review"] = str(raw["next_review"]).strip()
    if raw.get("last_reviewed"):
        entry["last_reviewed"] = str(raw["last_reviewed"]).strip()
    if isinstance(raw.get("definitions"), list):
        defs = []
        for d in raw["definitions"]:
            if not isinstance(d, dict) or not str(d.get("meaning", "")).strip():
                continue
            item = {
                "part_of_speech": str(d.get("part_of_speech", "")).strip(),
                "meaning": str(d.get("meaning", "")).strip(),
            }
            if d.get("example"):
                ex = str(d["example"]).strip()
                if ex:
                    item["example"] = ex
            d_syns = clean_word_list(d.get("synonyms"), limit=5)
            if d_syns:
                item["synonyms"] = d_syns
            d_ants = clean_word_list(d.get("antonyms"), limit=5)
            if d_ants:
                item["antonyms"] = d_ants
            defs.append(item)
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
    if "example" in data:
        ex = str(data["example"] or "").strip()
        if ex:
            entry["example"] = ex
        else:
            entry.pop("example", None)
    if "synonyms" in data:
        syns = clean_word_list(data["synonyms"], limit=5)
        if syns:
            entry["synonyms"] = syns
        else:
            entry.pop("synonyms", None)
    if "antonyms" in data:
        ants = clean_word_list(data["antonyms"], limit=5)
        if ants:
            entry["antonyms"] = ants
        else:
            entry.pop("antonyms", None)
    if "tags" in data:
        raw_tags = data["tags"].split(",") if isinstance(data["tags"], str) else data["tags"]
        tags = clean_word_list(raw_tags, limit=8)
        if tags:
            entry["tags"] = tags
        else:
            entry.pop("tags", None)
    if "streak" in data:
        streak = data["streak"]
        if isinstance(streak, int) and streak > 0:
            entry["streak"] = streak
        else:
            entry.pop("streak", None)
    if "next_review" in data:
        nr = str(data["next_review"] or "").strip()
        if nr:
            entry["next_review"] = nr
        else:
            entry.pop("next_review", None)
    if "last_reviewed" in data:
        lr = str(data["last_reviewed"] or "").strip()
        if lr:
            entry["last_reviewed"] = lr
        else:
            entry.pop("last_reviewed", None)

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


def unique_context_word(words, target):
    """Avoid colliding with an existing standalone dictionary entry for `target`."""
    if find_word_index(words, target) < 0:
        return target
    candidate = f"{target} (context)"
    if find_word_index(words, candidate) < 0:
        return candidate
    suffix = 2
    while find_word_index(words, f"{target} (context {suffix})") >= 0:
        suffix += 1
    return f"{target} (context {suffix})"


def save_or_reuse(words, entry, source):
    """Save `entry` unless an identical word already exists, then return the response payload."""
    existing_index = find_word_index(words, entry["word"])
    if existing_index < 0:
        words.append(entry)
        save_words(words)
        return jsonify(words=words, word=entry["word"], source=source)
    return jsonify(words=words, word=words[existing_index]["word"], source="saved")


def resolve_define(raw_query):
    """Check saved words and the free dictionary before falling back to AI."""
    query = re.sub(r"\s+", " ", (raw_query or "")).strip()
    if not query:
        raise LookupProblem("Type a word or phrase to look up.", 400)

    words = load_words()

    # 1. Exact saved match
    existing_index = find_word_index(words, query)
    if existing_index >= 0:
        return jsonify(words=words, word=words[existing_index]["word"], source="saved")

    # 2. Sentence with **highlighted** word(s)/phrase(s) -> AI explains each in context
    targets, sentence = parse_highlighted_sentence(query)
    if targets is not None:
        if len(targets) > 1 or sentence.lower() != targets[0].lower():
            if len(sentence) > MAX_SENTENCE_LENGTH:
                raise LookupProblem(f"Keep sentences under {MAX_SENTENCE_LENGTH} characters.", 400)
            note_text = f'In: "{sentence}"'

            missing = []
            already_saved = []
            for t in targets:
                existing_ctx = next(
                    (
                        w
                        for w in words
                        if (w.get("note") or "").strip().lower() == note_text.lower()
                        and w.get("word", "").lower().startswith(t.lower())
                    ),
                    None,
                )
                if existing_ctx:
                    already_saved.append(existing_ctx["word"])
                else:
                    missing.append(t)

            if not missing:
                return jsonify(words=words, word=already_saved[0], source="saved")

            print(f'[AI Context] {missing} in "{sentence}" -> asking OpenAI ({OPENAI_MODEL})', flush=True)
            generated = explain_words_in_sentence(missing, sentence)
            added_words = []
            for entry in generated:
                entry["word"] = unique_context_word(words, entry["word"])
                words.append(entry)
                added_words.append(entry["word"])
            save_words(words)
            return jsonify(words=words, word=added_words[0], added_words=added_words, source="ai")

        # User only typed **word** with no surrounding sentence -> normalize and continue
        query = targets[0]

    # 3. Normalized saved & dictionary checks before calling AI
    stripped = query.strip(" \t\n\r\"'.,!?;:()") or query
    existing_index = find_word_index(words, stripped)
    if existing_index >= 0:
        return jsonify(words=words, word=words[existing_index]["word"], source="saved")

    article_base = strip_leading_article(stripped)
    if article_base:
        base_index = find_word_index(words, article_base)
        if base_index >= 0:
            return jsonify(words=words, word=words[base_index]["word"], source="saved")
        try:
            print(f'[Dictionary] "{article_base}" (from "{query}") -> asking the free dictionary (no AI)', flush=True)
            entry = look_up_word(article_base)
            return save_or_reuse(words, entry, "dictionary")
        except LookupProblem as problem:
            if problem.status != 404:
                raise
            # Proper nouns or idioms like "the Bronx" / "a lot" fall back to AI
            print(f'[AI] "{query}" -> asking OpenAI ({OPENAI_MODEL})', flush=True)
            return save_or_reuse(words, explain_phrase(query), "ai")

    parts = stripped.split()
    if len(parts) == 1:
        print(f'[Dictionary] "{stripped}" -> asking the free dictionary (no AI)', flush=True)
        return save_or_reuse(words, look_up_word(stripped), "dictionary")

    if len(parts) == 2:
        try:
            print(f'[Dictionary] "{stripped}" -> checking the free dictionary before AI', flush=True)
            entry = look_up_word(stripped)
            return save_or_reuse(words, entry, "dictionary")
        except LookupProblem as problem:
            if problem.status != 404:
                raise

    print(f'[AI] "{query}" -> asking OpenAI ({OPENAI_MODEL})', flush=True)
    return save_or_reuse(words, explain_phrase(query), "ai")


@app.route("/api/define", methods=["POST"])
def define_post():
    data = request.get_json(silent=True) or {}
    try:
        return resolve_define(data.get("query", ""))
    except LookupProblem as problem:
        return jsonify(error=problem.message), problem.status
    except (requests.RequestException, ValueError, KeyError, IndexError, AttributeError):
        return jsonify(error="The lookup service didn't answer properly. Try again."), 502


# When React asks for /api/define/apple, Flask runs this function
# and passes "apple" in as the variable `word`.
@app.route("/api/define/<path:word>")
def define(word):
    try:
        return resolve_define(word)
    except LookupProblem as problem:
        return jsonify(error=problem.message), problem.status
    except (requests.RequestException, ValueError, KeyError, IndexError, AttributeError):
        return jsonify(error="The lookup service didn't answer properly. Try again."), 502


if __name__ == "__main__":
    app.run(port=5000, debug=True)