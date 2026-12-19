import { useEffect, useRef, useState } from "react";
import { getCookies, setCookie, loadWords, removeWord } from "./cookies.js";
import { playFx } from "./themeFx.js";
import { POLICIES } from "./legal.js";
import {
  PER_PAGE,
  parsePageParam,
  resolveInitialPage,
  buildPageUrl,
  findSavedMatch,
  filterEntries,
  getDefinitionState,
  toCsv,
  parseImportedJson,
} from "./notebookUtils.js";

// theme name: colour of its round button
const THEMES = {
  classic: "#2f5d8c", kraft: "#a9743f", chalkboard: "#2e5443", midnight: "#3b2f5c",
  wisteria: "#9675df", tide: "#278da4", sage: "#719b65",
};

// Prefer natural-sounding voices (like "Microsoft ... Online (Natural)" in Edge
// or "Google UK English" in Chrome) in the right accent
function pickVoice(accent) {
  const voices = speechSynthesis.getVoices();
  const exact = voices.filter((v) => v.lang.replace("_", "-") === accent);
  const nice = /natural|online|neural|google|premium|enhanced/i;
  return (
    exact.find((v) => nice.test(v.name)) || exact[0] ||
    voices.find((v) => v.lang.startsWith("en") && nice.test(v.name)) ||
    voices.find((v) => v.lang.startsWith("en"))
  );
}

// Cut text into phrases at punctuation and before joining words, so the voice
// can pause where a person would: "a sharp knife, used as a weapon"
function toPhrases(text) {
  const clean = text.replace(/\s+/g, " ").replace(/[;:]/g, ",").trim();
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const phrases = [];
  sentences.forEach((sentence, i) => {
    const pieces = sentence.split(/(?<=,)\s+/).flatMap((piece) =>
      piece.split(" ").length > 8
        ? piece.split(/\s+(?=(?:and|or|but|which|that|who|where|when|especially|usually|such as|used to|in order to)\b)/)
        : [piece]
    );
    pieces.forEach((piece, j) => {
      const last = j === pieces.length - 1;
      phrases.push({ text: piece, pause: last ? (i < sentences.length - 1 ? 500 : 0) : 280 });
    });
  });
  return phrases;
}

// Talk to Python and turn problems into readable errors
async function api(url, options) {
  let response, data;
  try {
    response = await fetch(url, options);
    data = await response.json();
  } catch {
    throw new Error("Can't reach the Python server. Is app.py running?");
  }
  if (!response.ok) throw new Error(data.error || "Request failed.");
  return data;
}

function downloadText(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export default function App() {
  const [input, setInput] = useState("");
  const [entries, setEntries] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [theme, setTheme] = useState(() => {
    const saved = getCookies().theme;
    return THEMES[saved] ? saved : "classic";
  });
  const [themeOpen, setThemeOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [undoData, setUndoData] = useState(null);
  const [busy, setBusy] = useState(true);
  const [page, setPage] = useState(0);          // 0 is the first page
  const [jumping, setJumping] = useState(false);
  const [jumpInput, setJumpInput] = useState("");
  const sheetRef = useRef(null);                // the page you can see
  const timer = useRef(null);                   // waits before auto-turning
  const toastTimer = useRef(null);
  const toastHideTimer = useRef(null);
  const restoreTimer = useRef(null);
  const [cover, setCover] = useState(() =>
    parsePageParam(window.location.search).status !== "none" ? "open" : "closed"
  ); // closed, opening or open
  const [erasing, setErasing] = useState(false); // is the eraser picked up?
  const [quizMode, setQuizMode] = useState(false);
  const [revealed, setRevealed] = useState([]);
  const [fading, setFading] = useState([]);     // words being rubbed out
  const [restoring, setRestoring] = useState([]); // words magically restored
  const [erasingMeaning, setErasingMeaning] = useState("");
  const [rewritingMeaning, setRewritingMeaning] = useState("");
  const [editingWord, setEditingWord] = useState("");
  const [editMeaning, setEditMeaning] = useState("");
  const [editNote, setEditNote] = useState("");
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const audioRef = useRef(null);
  const speakTurn = useRef(0); // counts read-aloud clicks
  const [policy, setPolicy] = useState(""); // which policy page is showing
  const coverRef = useRef(null);
  const policyRef = useRef(null);
  const closing = useRef(null); // the closing animation, while it runs

  const lifted = { transform: "rotateY(-110deg)" };
  const flat = { transform: "rotateY(0deg)" };
  const timing = { duration: 700, easing: "ease-in-out" };
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  function dismissToast() {
    clearTimeout(toastTimer.current);
    clearTimeout(toastHideTimer.current);
    setToast((prev) => {
      if (!prev) return null;
      if (reduced()) {
        setUndoData(null);
        return null;
      }
      toastHideTimer.current = setTimeout(() => {
        setToast(null);
        setUndoData(null);
      }, 480);
      return { ...prev, closing: true };
    });
  }

  function showToast(text, { tone = "info", duration = 4500 } = {}) {
    clearTimeout(toastTimer.current);
    clearTimeout(toastHideTimer.current);
    if (!text) return dismissToast();
    setToast({ id: Date.now() + Math.random(), text, tone, closing: false });
    toastTimer.current = setTimeout(() => dismissToast(), duration);
  }

  function stopClosing() {
    if (!closing.current) return;
    closing.current.animation.cancel();
    closing.current.target.style.zIndex = "";
    closing.current = null;
  }

  // Like "previous page": the notebook swings back over the policy
  function closePolicy() {
    if (!policyRef.current || closing.current) return;
    if (reduced()) return setPolicy("");
    const target = coverRef.current || sheetRef.current;
    target.style.zIndex = 5;
    const animation = target.animate([lifted, flat], timing);
    closing.current = { animation, target };
    animation.onfinish = () => {
      target.style.zIndex = "";
      closing.current = null;
      setPolicy("");
    };
  }

  // Like "next page": a copy of what you see flips away, revealing the policy
  function openBookmark(name) {
    if (name === policy && !closing.current) return closePolicy();
    stopClosing();
    const top = policyRef.current || coverRef.current || sheetRef.current;
    if (name !== policy && !reduced()) {
      const copy = top.cloneNode(true);
      copy.classList.add("ghost");
      copy.setAttribute("aria-hidden", "true");
      Object.assign(copy.style, { position: "absolute", inset: "0", zIndex: 6, pointerEvents: "none" });
      top.parentNode.append(copy);
      copy.animate([flat, { ...lifted, opacity: 0 }], timing).onfinish = () => copy.remove();
    }
    setPolicy(name);
  }

  // While searching or filtering by status, only matching words are shown
  const query = search.trim().toLowerCase();
  const isFiltering = Boolean(query || statusFilter !== "all");
  const shown = filterEntries(entries, search, statusFilter);
  const lastPage = isFiltering
    ? Math.max(0, Math.ceil(shown.length / PER_PAGE) - 1)
    : Math.floor(entries.length / PER_PAGE); // a full page adds an empty one

  // Put the typing cursor on the line when the book is ready
  useEffect(() => {
    // (not on touch screens, where it would keep opening the keyboard)
    const touch = matchMedia("(pointer: coarse)").matches;
    if (cover === "open" && !erasing && !editingWord && !jumping && !touch) {
      inputRef.current?.focus();
    }
  }, [cover, erasing, editingWord, jumping, page, busy]);

  // Browsers load their voices a moment after the page opens
  useEffect(() => {
    if ("speechSynthesis" in window) speechSynthesis.getVoices();
  }, []);

  // Keyboard shortcuts: Escape closes tools/dialogs; arrows & Home/End turn pages
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") {
        setErasing(false);
        setEditingWord("");
        setMenuOpen(false);
        setJumping(false);
        dismissToast();
        stopSpeaking();
        closePolicy();
        return;
      }

      if (cover !== "open" || policy || editingWord || jumping) return;
      const tag = event.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || event.target?.isContentEditable) {
        return;
      }

      if (event.key === "ArrowLeft" && page > 0) {
        event.preventDefault();
        turnTo(page - 1);
      } else if (event.key === "ArrowRight" && page < lastPage) {
        event.preventDefault();
        turnTo(page + 1);
      } else if (event.key === "Home" && page > 0) {
        event.preventDefault();
        turnTo(0);
      } else if (event.key === "End" && page < lastPage) {
        event.preventDefault();
        turnTo(lastPage);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cover, policy, editingWord, jumping, page, lastPage]);

  function openBook() {
    setCover("opening");
    setTimeout(() => setCover("open"), 1200); // same length as the animation
  }

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => () => {
    clearTimeout(timer.current);
    clearTimeout(toastTimer.current);
    clearTimeout(toastHideTimer.current);
    clearTimeout(restoreTimer.current);
    stopSpeaking();
  }, []);

  // Load words.json once. Words still in cookies are moved into it first.
  useEffect(() => {
    async function load() {
      try {
        for (const old of loadWords()) {
          await api(`/api/define/${encodeURIComponent(old.word)}`);
          removeWord(old.word);
        }
        const words = await api("/api/words");
        setEntries(words);
        const initial = resolveInitialPage(words.length, window.location.search, PER_PAGE);
        setPage(initial.page);
        if (initial.shouldOpenCover) {
          setCover("open");
          window.history.replaceState(null, "", buildPageUrl(window.location.href, initial.page));
        }
        if (initial.notice) showToast(initial.notice);
      } catch (error) {
        showToast(error.message, { tone: "error", duration: 5500 });
      } finally {
        setBusy(false);
      }
    }
    load();
  }, []);

  function changeTheme(name, event) {
    if (name === theme) return;
    const box = event.currentTarget.getBoundingClientRect();
    setCookie("theme", name);
    playFx(name, { x: box.left, y: box.top }, () => setTheme(name));
  }

  // Photocopy the page before it changes, so the writing stays visible
  function flip(forward) {
    const sheet = sheetRef.current;
    if (!sheet || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    sheet.parentNode.querySelectorAll(".ghost").forEach((old) => old.remove());

    const copy = sheet.cloneNode(true);
    copy.classList.add("ghost");
    copy.setAttribute("aria-hidden", "true");
    sheet.parentNode.append(copy);

    // next: the old page flips away. previous: the earlier page flips back on top
    copy.style.zIndex = forward ? 2 : 0;
    const animation = forward
      ? copy.animate([flat, { ...lifted, opacity: 0 }], timing)
      : sheet.animate([lifted, flat], timing);
    animation.onfinish = () => copy.remove();
  }

  function syncUrlPage(targetPage) {
    window.history.replaceState(null, "", buildPageUrl(window.location.href, targetPage));
  }

  function turnTo(next, { updateUrl = true } = {}) {
    clearTimeout(timer.current);
    setJumping(false);
    if (next === page) {
      if (updateUrl) syncUrlPage(next);
      return;
    }
    stopSpeaking();
    flip(next > page);
    setPage(next);
    if (updateUrl) syncUrlPage(next);
  }

  async function lookUp(event) {
    if (event.key !== "Enter") return;
    const word = input.trim();
    if (!word || busy) return;

    clearTimeout(timer.current);
    setUndoData(null);
    dismissToast();

    // Already saved (including normalized matches like "the Plague" -> "plague")? Just turn to its page
    let index = findSavedMatch(entries, word);
    if (index >= 0) {
      setInput("");
      if (entries[index].word.toLowerCase() !== word.toLowerCase()) {
        showToast(`Already saved as "${entries[index].word}".`);
      }
      return turnTo(Math.floor(index / PER_PAGE));
    }
    setBusy(true);
    try {
      const data = await api("/api/define", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: word }),
      });
      const words = data.words;
      index = words.findIndex((e) => e.word.toLowerCase() === data.word.toLowerCase());
      const wordPage = Math.max(0, Math.floor(index / PER_PAGE));
      setEntries(words);
      setInput("");
      turnTo(wordPage);
      if (Array.isArray(data.added_words) && data.added_words.length > 1) {
        showToast(`Explained ${data.added_words.length} highlighted words in context.`);
      } else if (words.length === entries.length && data.word.toLowerCase() !== word.toLowerCase()) {
        showToast(`Found "${data.word}" in your notebook.`);
      }

      // If that word filled the page, give time to read it, then turn
      if (words.length > entries.length && words.length % PER_PAGE === 0) {
        showToast("Page full. Turning to a new one…", { duration: 3000 });
        timer.current = setTimeout(() => {
          flip(true);
          setPage(wordPage + 1);
          syncUrlPage(wordPage + 1);
        }, 3000);
      }
    } catch (error) {
      showToast(error.message, { tone: "error", duration: 5500 });
    } finally {
      setBusy(false);
    }
  }

  // Read text out loud in the English accent from your browser's language
  // (en-GB, en-US...). Other languages fall back to American English.
  // The text is cut into short phrases with small pauses, so it sounds less flat.
  async function speak(text) {
    if (!("speechSynthesis" in window)) {
      return showToast("Your browser can't read aloud.", { tone: "error" });
    }
    const accent = navigator.language.startsWith("en-") ? navigator.language : "en-US";
    const voice = pickVoice(accent);
    const turn = ++speakTurn.current; // a newer click cancels this one
    speechSynthesis.cancel();

    const parts = toPhrases(text);
    for (const [i, part] of parts.entries()) {
      if (turn !== speakTurn.current) return;
      const speech = new SpeechSynthesisUtterance(part.text);
      speech.lang = accent;
      if (voice) speech.voice = voice;
      speech.rate = parts.length === 1 && !text.includes(" ") ? 0.8 : 0.88;
      speech.pitch = i === parts.length - 1 ? 0.95 : 1.05; // sound finished at the end
      await new Promise((done) => {
        speech.onend = speech.onerror = done;
        speechSynthesis.speak(speech);
      });
      await new Promise((done) => setTimeout(done, part.pause)); // a breath between phrases
    }
  }

  // Prefer the recorded dictionary pronunciation when available, otherwise use speechSynthesis
  function pronounceEntry(entry) {
    stopSpeaking();
    if (entry.audio && typeof Audio !== "undefined") {
      const clip = new Audio(entry.audio);
      audioRef.current = clip;
      clip.onended = () => {
        if (audioRef.current === clip) {
          audioRef.current = null;
        }
      };
      clip.onerror = () => {
        if (audioRef.current === clip) audioRef.current = null;
        speak(entry.word);
      };
      clip.play().catch(() => {
        if (audioRef.current === clip) audioRef.current = null;
        speak(entry.word);
      });
      return;
    }
    speak(entry.word);
  }

  function pickUpEraser() {
    clearTimeout(timer.current);
    dismissToast();
    setUndoData(null);
    setEditingWord("");
    setQuizMode(false);
    stopSpeaking();
    setErasing(!erasing);
  }

  function toggleQuizMode() {
    clearTimeout(timer.current);
    const next = !quizMode;
    setErasing(false);
    setEditingWord("");
    setRevealed([]);
    setQuizMode(next);
    setUndoData(null);
    if (next) showToast("Quiz mode: tap a card to reveal its meaning.");
    else dismissToast();
  }

  function stopSpeaking() {
    speakTurn.current++; // stops a reading in progress
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if ("speechSynthesis" in window) speechSynthesis.cancel();
  }

  // Update a saved entry via PATCH /api/words/<word>
  async function patchEntry(word, updates, { minDurationMs = 0 } = {}) {
    if (busy) return null;
    setBusy(true);
    try {
      const request = api(`/api/words/${encodeURIComponent(word)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updates),
      });
      const [data] = minDurationMs
        ? await Promise.all([request, new Promise((done) => setTimeout(done, minDurationMs))])
        : [await request];
      setEntries(data.words);
      return data;
    } catch (error) {
      showToast(error.message, { tone: "error", duration: 5500 });
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function toggleMastered(entry, forceState) {
    const nextState = typeof forceState === "boolean" ? forceState : !entry.mastered;
    await patchEntry(entry.word, { mastered: nextState });
  }

  async function cycleDefinition(entry) {
    if (busy || erasingMeaning) return;
    const { next } = getDefinitionState(entry);
    setErasingMeaning(entry.word);
    setRewritingMeaning("");
    const result = await patchEntry(
      entry.word,
      { part_of_speech: next.part_of_speech, meaning: next.meaning },
      { minDurationMs: reduced() ? 0 : 420 }
    );
    setErasingMeaning("");
    if (result) {
      setRewritingMeaning(entry.word);
      setTimeout(() => {
        setRewritingMeaning((cur) => (cur === entry.word ? "" : cur));
      }, 520);
    }
  }

  function startEditing(entry) {
    setErasing(false);
    stopSpeaking();
    setEditingWord(entry.word);
    setEditMeaning(entry.meaning);
    setEditNote(entry.note || "");
  }

  async function saveEdit(event) {
    event.preventDefault();
    const trimmed = editMeaning.trim();
    if (!trimmed) {
      showToast("Meaning cannot be empty.", { tone: "error" });
      return;
    }
    const result = await patchEntry(editingWord, {
      meaning: trimmed,
      note: editNote.trim(),
    });
    if (result) setEditingWord("");
  }

  // Erase one word, or everything when no word is given (with Undo support)
  async function erase(word) {
    if (busy) return;
    stopSpeaking();
    if (!word && !window.confirm("Erase every page? You can still undo right after.")) return;

    const snapshot = word
      ? (() => {
          const index = entries.findIndex((e) => e.word.toLowerCase() === word.toLowerCase());
          return index >= 0
            ? { entries: [entries[index]], index, label: `Erased "${entries[index].word}".` }
            : null;
        })()
      : { entries: [...entries], index: null, label: "Erased all words." };

    setBusy(true);
    dismissToast();
    setUndoData(null);
    setFading(word ? [word] : entries.map((e) => e.word));
    try {
      const target = word ? `/api/words/${encodeURIComponent(word)}` : "/api/words";
      const [words] = await Promise.all([
        api(target, { method: "DELETE" }),
        new Promise((done) => setTimeout(done, 700)), // wait for the rub-out animation
      ]);
      setEntries(words);
      if (!words.length) setErasing(false);
      const nextPage = word ? Math.min(page, Math.floor(words.length / PER_PAGE)) : 0;
      turnTo(nextPage);
      if (snapshot && snapshot.entries.length) {
        setUndoData(snapshot);
        showToast(snapshot.label, { duration: 7500 });
      }
    } catch (error) {
      showToast(error.message, { tone: "error", duration: 5500 });
    } finally {
      setFading([]);
      setBusy(false);
    }
  }

  async function undoErase() {
    if (!undoData || busy) return;
    setBusy(true);
    clearTimeout(restoreTimer.current);
    const pending = undoData;
    try {
      const data = await api("/api/words/restore", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: pending.entries, index: pending.index }),
      });
      setEntries(data.words);
      setUndoData(null);
      if (pending.entries.length === 1) {
        const idx = data.words.findIndex(
          (e) => e.word.toLowerCase() === pending.entries[0].word.toLowerCase()
        );
        if (idx >= 0) turnTo(Math.floor(idx / PER_PAGE));
      }
      setRestoring(pending.entries.map((e) => e.word.toLowerCase()));
      restoreTimer.current = setTimeout(() => setRestoring([]), reduced() ? 0 : 1200);
      showToast("✦ Restored.");
    } catch (error) {
      showToast(error.message, { tone: "error", duration: 5500 });
    } finally {
      setBusy(false);
    }
  }

  function exportJson() {
    setMenuOpen(false);
    downloadText("lexicon.json", JSON.stringify(entries, null, 2), "application/json");
  }

  function exportCsv() {
    setMenuOpen(false);
    downloadText("lexicon.csv", toCsv(entries), "text/csv;charset=utf-8");
  }

  function printNotebook() {
    setMenuOpen(false);
    setTimeout(() => window.print(), 50);
  }

  async function handleImportFile(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    setMenuOpen(false);
    if (!file || busy) return;

    setBusy(true);
    setUndoData(null);
    dismissToast();
    try {
      const text = await file.text();
      const parsed = parseImportedJson(text);
      const data = await api("/api/words/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ entries: parsed, mode: "merge" }),
      });
      setEntries(data.words);
      showToast(`Imported ${data.added} new word${data.added === 1 ? "" : "s"}.`);
    } catch (error) {
      showToast(error.message, { tone: "error", duration: 5500 });
    } finally {
      setBusy(false);
    }
  }

  function submitJump(event) {
    event.preventDefault();
    const num = Number.parseInt(jumpInput, 10);
    setJumping(false);
    if (Number.isNaN(num)) return;
    const clamped = Math.min(Math.max(1, num), lastPage + 1);
    turnTo(clamped - 1);
  }

  function revealCard(word) {
    setRevealed((prev) => (prev.includes(word) ? prev : [...prev, word]));
  }

  const rows = shown.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
  const showInput = !isFiltering && page === lastPage && !quizMode;
  const blanks = Math.max(0, PER_PAGE - rows.length - (showInput ? 1 : 0));
  const masteredCount = entries.filter((e) => e.mastered).length;
  const learningCount = entries.length - masteredCount;
  const allRowWordsRevealed = rows.length > 0 && rows.every((r) => revealed.includes(r.word));

  return (
    <>
    <main className={`book ${erasing ? "erasing-mode" : ""}`}>
      {cover !== "open" && (
        <div className={`cover ${cover}`} ref={coverRef}>
          <button className="open-book" onClick={openBook} disabled={cover === "opening"} autoFocus>
            <span className="title">Lexicon</span>
            <span>Click to open</span>
          </button>
        </div>
      )}
      <nav className="bookmarks" aria-label="Policies">
        {Object.keys(POLICIES).map((name, i) => (
          <button key={name} className={`tone-${i}`} onClick={() => openBookmark(name)} aria-expanded={policy === name}>
            {name}
          </button>
        ))}
      </nav>
      {policy && (
        <section key={policy} ref={policyRef} className={`policy tone-${Object.keys(POLICIES).indexOf(policy)}`} role="dialog" aria-label={policy}>
          <button onClick={closePolicy} autoFocus>Close page</button>
          <header className="policy-title">
            <span aria-hidden="true">❦</span>
            <h2>{policy}</h2>
            <p>Lexicon</p>
          </header>
          <ol>
            {POLICIES[policy].map(([heading, text]) => (
              <li key={heading}>
                <h3>{heading}</h3>
                <p>{text}</p>
              </li>
            ))}
          </ol>
        </section>
      )}
      <div className="page" ref={sheetRef}>
        <header>
          <h1>Lexicon</h1>
          <div className="tools">
            {quizMode && rows.length > 0 && (
              <button
                type="button"
                className="mini-btn quiz-reveal-all"
                onClick={() => setRevealed(allRowWordsRevealed ? [] : rows.map((r) => r.word))}
              >
                {allRowWordsRevealed ? "Hide all" : "Reveal all"}
              </button>
            )}
            <button
              className="quiz-toggle"
              onClick={toggleQuizMode}
              aria-pressed={quizMode}
              aria-label="Quiz mode"
              title="Quiz / Flashcard mode"
            >
              Quiz
            </button>
            <div className={`panel ${erasing ? "open" : ""}`}>
                <button onClick={() => setErasing(false)}>Cancel</button>
                <button onClick={() => erase()} disabled={busy || !entries.length}>Erase all</button>
            </div>
            <button onClick={pickUpEraser} aria-pressed={erasing} aria-label="Eraser" title="Eraser">
              <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
                <path d="M4 21 19 6l9 9-13 13H10z" fill="#f28b9b" stroke="#1d2b53" strokeWidth="2" />
                <path d="M4 21 10 15l9 9-4 4h-5z" fill="#fff" stroke="#1d2b53" strokeWidth="2" />
              </svg>
            </button>
            <div className="data-menu-wrap">
              <button
                onClick={() => setMenuOpen(!menuOpen)}
                aria-expanded={menuOpen}
                aria-label="Import, export, and print"
                title="Import, export, and print"
              >
                ⋯
              </button>
              {menuOpen && (
                <div className="data-menu" role="menu">
                  <button role="menuitem" onClick={exportJson} disabled={!entries.length}>Export JSON</button>
                  <button role="menuitem" onClick={exportCsv} disabled={!entries.length}>Export CSV</button>
                  <button role="menuitem" onClick={() => fileInputRef.current?.click()} disabled={busy}>Import JSON</button>
                  <button role="menuitem" onClick={printNotebook} disabled={!entries.length}>Print</button>
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleImportFile}
                hidden
              />
            </div>
          </div>
        </header>

        <div className="controls-bar">
          <input
            type="search"
            className="search"
            value={search}
            onChange={(e) => { setSearch(e.target.value); turnTo(0, { updateUrl: false }); }}
            placeholder="Search saved words or notes"
            aria-label="Search your saved words"
          />
          <div className="filter-pills" role="group" aria-label="Filter by mastery status">
            {[
              ["all", `All (${entries.length})`],
              ["learning", `Learning (${learningCount})`],
              ["mastered", `Mastered (${masteredCount})`],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={`pill ${statusFilter === key ? "active" : ""}`}
                aria-pressed={statusFilter === key}
                onClick={() => { setStatusFilter(key); turnTo(0, { updateUrl: false }); }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="sheet">
        <table>
          <thead>
            <tr><th>Word</th><th>Meaning</th></tr>
          </thead>
          <tbody>
            {isFiltering && !shown.length && (
              <tr className="empty-filter">
                <td colSpan={2}>No saved word matches that.</td>
              </tr>
            )}
            {rows.map((e) => {
              const defState = getDefinitionState(e);
              const isEditing = editingWord === e.word;
              const isRevealed = !quizMode || revealed.includes(e.word);
              return (
                <tr
                  key={e.word}
                  className={`filled ${fading.includes(e.word) ? "rubbing" : ""} ${restoring.includes(e.word.toLowerCase()) ? "restoring" : ""} ${e.mastered ? "is-mastered" : ""}`}
                  onClick={erasing ? () => erase(e.word) : undefined}
                  onKeyDown={erasing ? (event) => event.key === "Enter" && erase(e.word) : undefined}
                  tabIndex={erasing ? 0 : undefined}
                >
                  <td>
                    <div className="word-row">
                      <span>{e.word}</span>
                      <span className="row-actions" aria-hidden={erasing}>
                        <button
                          type="button"
                          className="icon-btn"
                          tabIndex={erasing ? -1 : undefined}
                          onClick={(ev) => { ev.stopPropagation(); pronounceEntry(e); }}
                          title={e.audio ? "Play pronunciation" : "Read word aloud"}
                          aria-label={`Pronounce ${e.word}`}
                        >
                          🔊
                        </button>
                        <button
                          type="button"
                          className={`icon-btn star-btn ${e.mastered ? "mastered" : ""}`}
                          tabIndex={erasing ? -1 : undefined}
                          onClick={(ev) => { ev.stopPropagation(); toggleMastered(e); }}
                          aria-pressed={!!e.mastered}
                          title={e.mastered ? "Mastered (click to mark learning)" : "Mark as mastered"}
                          aria-label={`Toggle mastered for ${e.word}`}
                        >
                          {e.mastered ? "★" : "☆"}
                        </button>
                      </span>
                    </div>
                    {e.phonetic && <small className="ipa">{e.phonetic}</small>}
                  </td>
                  <td>
                    {isEditing ? (
                      <form className="edit-form" onSubmit={saveEdit}>
                        <input
                          value={editMeaning}
                          onChange={(ev) => setEditMeaning(ev.target.value)}
                          placeholder="Meaning"
                          aria-label="Edit meaning"
                          autoFocus
                        />
                        <input
                          value={editNote}
                          onChange={(ev) => setEditNote(ev.target.value)}
                          placeholder="Personal note or example sentence…"
                          aria-label="Personal note or example sentence"
                        />
                        <div className="edit-actions">
                          <button type="submit" className="mini-btn" disabled={busy}>Save</button>
                          <button type="button" className="mini-btn" onClick={() => setEditingWord("")}>Cancel</button>
                        </div>
                      </form>
                    ) : !isRevealed ? (
                      <button
                        type="button"
                        className="quiz-veil"
                        onClick={() => revealCard(e.word)}
                      >
                        Tap to reveal meaning
                      </button>
                    ) : (
                      <div className="meaning-cell">
                        <div className="meaning-main">
                          <span
                            key={`${e.meaning}-${e.part_of_speech}`}
                            className={`meaning-text ${erasingMeaning === e.word ? "meaning-erasing" : ""} ${rewritingMeaning === e.word ? "meaning-rewriting" : ""}`}
                          >
                            {e.meaning} <small>({e.part_of_speech})</small>
                          </span>
                          <span className="row-actions" aria-hidden={erasing}>
                            {defState.total > 1 && (
                              <button
                                type="button"
                                className="mini-btn"
                                tabIndex={erasing ? -1 : undefined}
                                onClick={() => cycleDefinition(e)}
                                disabled={busy}
                                title="Cycle dictionary definitions"
                              >
                                {defState.index + 1}/{defState.total} ↻
                              </button>
                            )}
                            {!quizMode && (
                              <button
                                type="button"
                                className="icon-btn"
                                tabIndex={erasing ? -1 : undefined}
                                onClick={() => startEditing(e)}
                                title="Edit meaning or note"
                                aria-label={`Edit ${e.word}`}
                              >
                                ✎
                              </button>
                            )}
                          </span>
                        </div>
                        {e.note && <div className="entry-note">Note: {e.note}</div>}
                        {quizMode && (
                          <div className="quiz-actions">
                            <button
                              type="button"
                              className="mini-btn"
                              onClick={() => toggleMastered(e, true)}
                              disabled={busy || e.mastered}
                            >
                              Got it ✓
                            </button>
                            <button
                              type="button"
                              className="mini-btn"
                              onClick={() => toggleMastered(e, false)}
                              disabled={busy || !e.mastered}
                            >
                              Still learning
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
            {showInput && (
              <tr>
                <td>
                  <input
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={lookUp}
                    ref={inputRef}
                    enterKeyHint="search"
                    readOnly={busy || erasing}
                    placeholder="Type here…"
                    title="Type a word, a phrase, or a sentence with **word** highlighted"
                    aria-label="English word, phrase, or sentence with **word** highlighted, then press Enter"
                  />
                </td>
                <td className="hint">
                  {busy
                    ? "Looking up…"
                    : (() => {
                        const hits = input.match(/\*\*.+?\*\*/g);
                        if (!hits) return input && "Press Enter";
                        return hits.length > 1
                          ? `Press Enter · explain ${hits.length} highlighted words in sentence`
                          : "Press Enter · explain highlighted word in sentence";
                      })()}
                </td>
              </tr>
            )}
            {Array.from({ length: blanks }, (_, i) => (
              <tr key={`blank-${i}`}><td>&nbsp;</td><td></td></tr>
            ))}
          </tbody>
        </table>
        </div>

        <nav>
          <button onClick={() => turnTo(page - 1)} disabled={page === 0}>Previous page</button>
          {jumping ? (
            <form className="page-jump-form" onSubmit={submitJump}>
              <label>
                Page{" "}
                <input
                  type="number"
                  min={1}
                  max={lastPage + 1}
                  value={jumpInput}
                  onChange={(e) => setJumpInput(e.target.value)}
                  onKeyDown={(e) => e.key === "Escape" && setJumping(false)}
                  autoFocus
                  aria-label="Jump to page number"
                />
              </label>
              <span>of {lastPage + 1}</span>
              <button type="submit" className="mini-btn">Go</button>
            </form>
          ) : (
            <button
              type="button"
              className="page-jump-btn"
              onClick={() => { setJumpInput(String(page + 1)); setJumping(true); }}
              title="Click to jump to a page"
            >
              Page {page + 1} of {lastPage + 1}
            </button>
          )}
          <button onClick={() => turnTo(page + 1)} disabled={page >= lastPage}>Next page</button>
        </nav>
      </div>

    </main>

      <section className="print-only" aria-hidden="true">
        <header className="print-header">
          <div className="print-crest" aria-hidden="true">❦</div>
          <h1>Lexicon</h1>
          <p className="print-subtitle">Personal Vocabulary &amp; Phrase Collection</p>
          <div className="print-meta">
            <span>{shown.length} {shown.length === 1 ? "entry" : "entries"}</span>
            <span>★ {shown.filter((e) => e.mastered).length} mastered</span>
            <span>☆ {shown.filter((e) => !e.mastered).length} learning</span>
            {statusFilter !== "all" && <span>Filter: {statusFilter}</span>}
            {query && <span>Search: “{search.trim()}”</span>}
            <span>{new Date().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</span>
          </div>
        </header>

        <table className="print-table">
          <thead>
            <tr>
              <th>Word</th>
              <th>Meaning &amp; Notes</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((e, i) => (
              <tr key={e.word}>
                <td className="print-word-col">
                  <div className="print-word-line">
                    <span className="print-num">{i + 1}.</span>
                    <strong>{e.word}</strong>
                    {e.mastered && <span className="print-star" title="Mastered">★</span>}
                  </div>
                  <div className="print-word-meta">
                    {e.phonetic && <span className="print-ipa">{e.phonetic}</span>}
                    <span className="print-pos">{e.part_of_speech}</span>
                  </div>
                </td>
                <td className="print-meaning-col">
                  <p className="print-meaning">{e.meaning}</p>
                  {e.note && <p className="print-note"><span>Note:</span> {e.note}</p>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <footer className="print-footer">
          <span>❦</span>
          <span>Lexicon · {shown.length} {shown.length === 1 ? "word" : "words"}</span>
        </footer>
      </section>

      <div className={`themes ${themeOpen ? "open" : ""}`}>
        <div className="swatches">
          {Object.entries(THEMES).map(([name, color]) => (
            <button
              key={name}
              style={{ background: color }}
              aria-label={`${name} theme`}
              aria-pressed={theme === name}
              title={name}
              onClick={(event) => changeTheme(name, event)}
            />
          ))}
        </div>
        <button className="theme-tab" onClick={() => setThemeOpen(!themeOpen)} aria-expanded={themeOpen} aria-label="Change theme">
          <span style={{ background: THEMES[theme] }} />
        </button>
      </div>

      {toast && (
        <aside
          key={toast.id}
          className={`book-toast ${toast.tone === "error" ? "is-error" : ""} ${toast.closing ? "closing" : ""}`}
          role="status"
          aria-live="polite"
        >
          <span className="scroll-rod left" aria-hidden="true" />
          <div className="scroll-paper">
            <div className="scroll-content">
              <span className="book-toast-text">{toast.text}</span>
              {undoData && (
                <button type="button" className="mini-btn undo-btn" onClick={undoErase} disabled={busy}>
                  Undo
                </button>
              )}
              <button
                type="button"
                className="icon-btn toast-close"
                onClick={dismissToast}
                aria-label="Dismiss notification"
                title="Dismiss"
              >
                ×
              </button>
            </div>
          </div>
          <span className="scroll-rod right" aria-hidden="true" />
        </aside>
      )}
    </>
  );
}
