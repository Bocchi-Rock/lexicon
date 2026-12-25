import { useEffect, useRef, useState } from "react";
import { getCookies, setCookie, loadWords, removeWord } from "./cookies.js";
import { playFx } from "./themeFx.js";
import { POLICIES, POLICY_META } from "./legal.js";
import { isSfxEnabled, setSfxEnabled, playSfx, stopChargeSfx } from "./sfx.js";
import brandIcon from "./assets/icon.png";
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
  isDueForReview,
  computeNextReview,
  parseTagsInput,
  collectAllTags,
  pickWordOfTheDay,
  pickRandomReviewEntry,
  buildQuizDeck,
} from "./notebookUtils.js";

// theme name: colour of its round button
const THEMES = {
  classic: "#2f5d8c", kraft: "#a9743f", chalkboard: "#2e5443", midnight: "#3b2f5c",
  wisteria: "#9675df", tide: "#278da4", sage: "#719b65",
};

const KONAMI_CODE = [
  "ArrowUp", "ArrowUp", "ArrowDown", "ArrowDown",
  "ArrowLeft", "ArrowRight", "ArrowLeft", "ArrowRight",
  "b", "a",
];

const BOOK_QUOTES = [
  "“A room without books is like a body without a soul.” — Cicero",
  "“Words are, of course, the most potent drug used by mankind.” — Kipling",
  "“So many books, so little time.” — Frank Zappa",
  "“One glance at a book and you hear the voice of another person.” — Carl Sagan",
  "“There is no friend as loyal as a book.” — Hemingway",
  "“I declare after all there is no enjoyment like reading!” — Jane Austen",
  "“There is no frigate like a book to take us lands away.” — Emily Dickinson",
  "“Some books are to be tasted, others to be swallowed, and some few to be chewed and digested.” — Francis Bacon",
  "“Reading is to the mind what exercise is to the body.” — Joseph Addison",
  "“Books are the treasured wealth of the world.” — Henry David Thoreau",
  "“How many a man has dated a new era in his life from the reading of a book.” — Henry David Thoreau",
  "“The reading of all good books is like conversation with the finest minds of past centuries.” — René Descartes",
];

const CHARGE_SPARKS = [
  { x: "10%", y: "0%", fx: "-28px", fy: "-36px", delay: "0s" },
  { x: "32%", y: "0%", fx: "-10px", fy: "-42px", delay: ".14s" },
  { x: "54%", y: "0%", fx: "6px", fy: "-44px", delay: ".05s" },
  { x: "78%", y: "0%", fx: "18px", fy: "-38px", delay: ".22s" },
  { x: "96%", y: "18%", fx: "38px", fy: "-22px", delay: ".09s" },
  { x: "100%", y: "50%", fx: "48px", fy: "0px", delay: ".18s" },
  { x: "96%", y: "82%", fx: "38px", fy: "22px", delay: ".28s" },
  { x: "78%", y: "100%", fx: "18px", fy: "38px", delay: ".11s" },
  { x: "52%", y: "100%", fx: "0px", fy: "44px", delay: ".25s" },
  { x: "26%", y: "100%", fx: "-14px", fy: "40px", delay: ".04s" },
  { x: "4%", y: "82%", fx: "-38px", fy: "22px", delay: ".19s" },
  { x: "0%", y: "50%", fx: "-48px", fy: "0px", delay: ".08s" },
  { x: "4%", y: "18%", fx: "-38px", fy: "-22px", delay: ".27s" },
  { x: "66%", y: "100%", fx: "10px", fy: "42px", delay: ".32s" },
];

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

function renderLinkedText(text) {
  const parts = String(text).split(/(https?:\/\/[^\s]+?)(?=[.,;:!?)]*(?:\s|$))/g);
  return parts.map((part, i) =>
    /^https?:\/\//.test(part) ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer">
        {part}
      </a>
    ) : (
      part
    )
  );
}

export default function App() {
  const [input, setInput] = useState("");
  const [entries, setEntries] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [tagFilter, setTagFilter] = useState("");
  const [theme, setTheme] = useState(() => {
    const saved = getCookies().theme;
    return THEMES[saved] ? saved : "classic";
  });
  const [themeOpen, setThemeOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [sfxOn, setSfxOn] = useState(() => isSfxEnabled());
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
  const [quizSession, setQuizSession] = useState(null);
  const [spotlightWord, setSpotlightWord] = useState("");
  const spotlightTimer = useRef(null);
  const [fading, setFading] = useState([]);     // words being rubbed out
  const [restoring, setRestoring] = useState([]); // words magically restored
  const [magicBurst, setMagicBurst] = useState(false); // easter egg shimmer
  const [chargingNav, setChargingNav] = useState(""); // "prev" | "next" while holding
  const konamiRef = useRef([]);
  const titleClicksRef = useRef({ count: 0, timer: null, quoteIndex: 0 });
  const navHoldRef = useRef({ delayTimer: null, fireTimer: null, fired: false });
  const magicTimer = useRef(null);
  const [erasingMeaning, setErasingMeaning] = useState("");
  const [rewritingMeaning, setRewritingMeaning] = useState("");
  const [editingWord, setEditingWord] = useState("");
  const [editMeaning, setEditMeaning] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editTags, setEditTags] = useState("");
  const inputRef = useRef(null);
  const fileInputRef = useRef(null);
  const audioRef = useRef(null);
  const speakTurn = useRef(0); // counts read-aloud clicks
  const [policy, setPolicy] = useState(""); // which policy page is showing
  const coverRef = useRef(null);
  const policyRef = useRef(null);
  const closing = useRef(null); // the closing animation, while it runs

  const lifted = { transform: "rotateY(-110deg)" };
  const gentleLifted = { transform: "rotateY(-28deg)", opacity: 0 };
  const flat = { transform: "rotateY(0deg)" };
  const timing = { duration: 700, easing: "ease-in-out" };
  const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const flipTiming = () => (reduced() ? { duration: 320, easing: "ease-out" } : timing);
  const flipPose = () => (reduced() ? gentleLifted : { ...lifted, opacity: 0 });

  function dismissToast() {
    clearTimeout(toastTimer.current);
    clearTimeout(toastHideTimer.current);
    setToast((prev) => {
      if (!prev) return null;
      toastHideTimer.current = setTimeout(() => {
        setToast(null);
        setUndoData(null);
      }, reduced() ? 320 : 480);
      return { ...prev, closing: true };
    });
  }

  function showToast(text, { tone = "info", duration = 4500, silent = false } = {}) {
    clearTimeout(toastTimer.current);
    clearTimeout(toastHideTimer.current);
    if (!text) return dismissToast();
    if (!silent) playSfx("toast");
    setToast({ id: Date.now() + Math.random(), text, tone, closing: false });
    toastTimer.current = setTimeout(() => dismissToast(), duration);
  }

  function toggleSfx() {
    const next = !sfxOn;
    setSfxOn(next);
    setSfxEnabled(next);
    if (next) playSfx("starOn");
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
    playSfx("pageTurn");
    const target = coverRef.current || sheetRef.current;
    target.style.zIndex = 5;
    const animation = target.animate([reduced() ? gentleLifted : lifted, flat], flipTiming());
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
    playSfx("pageTurn");
    stopClosing();
    const top = policyRef.current || coverRef.current || sheetRef.current;
    if (name !== policy) {
      const copy = top.cloneNode(true);
      copy.classList.add("ghost");
      copy.setAttribute("aria-hidden", "true");
      Object.assign(copy.style, { position: "absolute", inset: "0", zIndex: 6, pointerEvents: "none" });
      top.parentNode.append(copy);
      copy.animate([flat, flipPose()], flipTiming()).onfinish = () => copy.remove();
    }
    setPolicy(name);
  }

  // While searching or filtering by status/tag, only matching words are shown
  const query = search.trim().toLowerCase();
  const isFiltering = Boolean(query || statusFilter !== "all" || tagFilter);
  const shown = filterEntries(entries, search, statusFilter, tagFilter);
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

  function triggerMagic(text) {
    clearTimeout(magicTimer.current);
    playSfx("restore");
    setMagicBurst(false);
    requestAnimationFrame(() => {
      setMagicBurst(true);
      magicTimer.current = setTimeout(() => setMagicBurst(false), reduced() ? 650 : 1200);
    });
    if (text) showToast(text, { duration: 5200, silent: true });
  }

  function handleTitleClick() {
    const tracker = titleClicksRef.current;
    clearTimeout(tracker.timer);
    tracker.count += 1;
    if (tracker.count >= 3) {
      tracker.count = 0;
      const quote = BOOK_QUOTES[tracker.quoteIndex % BOOK_QUOTES.length];
      tracker.quoteIndex += 1;
      triggerMagic(quote);
      return;
    }
    tracker.timer = setTimeout(() => { tracker.count = 0; }, 550);
  }

  // Keyboard shortcuts: Escape closes tools/dialogs; arrows & Home/End turn pages; Konami code!
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Escape") {
        setErasing(false);
        setEditingWord("");
        setMenuOpen(false);
        setJumping(false);
        setQuizSession(null);
        dismissToast();
        stopSpeaking();
        closePolicy();
        return;
      }

      const tag = event.target?.tagName;
      const typing = tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || event.target?.isContentEditable;

      if (!typing) {
        const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
        const seq = [...konamiRef.current, key].slice(-KONAMI_CODE.length);
        konamiRef.current = seq;
        if (seq.length === KONAMI_CODE.length && seq.every((k, i) => k === KONAMI_CODE[i])) {
          konamiRef.current = [];
          triggerMagic("✦ Secret library unlocked. Every page smells faintly of old parchment.");
          return;
        }
      }

      if (cover !== "open" || policy || editingWord || jumping || typing) return;

      if (quizSession) {
        const currentWord = quizSession.words[quizSession.index];
        const currentEntry = currentWord
          ? entries.find((e) => e.word.toLowerCase() === currentWord.toLowerCase())
          : null;
        if (currentEntry && (event.key === " " || event.key === "Enter") && !quizSession.flipped) {
          event.preventDefault();
          setQuizSession((prev) => (prev ? { ...prev, flipped: true } : prev));
        } else if (currentEntry && quizSession.flipped && (event.key === "1" || event.key === "ArrowLeft")) {
          event.preventDefault();
          answerQuizCard(currentEntry, false);
        } else if (currentEntry && quizSession.flipped && (event.key === "2" || event.key === "ArrowRight")) {
          event.preventDefault();
          answerQuizCard(currentEntry, true);
        }
        return;
      }

      if (event.key === "?") {
        event.preventDefault();
        triggerMagic("✦ Marginalia: Try ?page=n, Arrow keys, Home/End, or secret spells in the lookup line.");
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
  }, [cover, policy, editingWord, jumping, page, lastPage, quizSession, entries]);

  function openBook(event) {
    playSfx("coverOpen");
    if (event?.shiftKey) {
      setCover("open");
      triggerMagic("✦ Speed-reader mode: opened in a single bound!");
      return;
    }
    setCover("opening");
    setTimeout(() => setCover("open"), 1200); // same length as the animation
  }

  useEffect(() => {
    console.info(
      "%c❦ Lexicon%c — Curious reader? Try triple-clicking the title, pressing ?, the Konami code, or typing a spell like 'lumos' or 'nox'.",
      "font-weight:bold;color:#e0636b;font-size:13px;",
      "color:inherit;"
    );
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => () => {
    clearTimeout(timer.current);
    clearTimeout(toastTimer.current);
    clearTimeout(toastHideTimer.current);
    clearTimeout(restoreTimer.current);
    clearTimeout(magicTimer.current);
    clearTimeout(titleClicksRef.current.timer);
    clearTimeout(navHoldRef.current.delayTimer);
    clearTimeout(navHoldRef.current.fireTimer);
    clearTimeout(spotlightTimer.current);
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
    if (!sheet) return;
    sheet.parentNode.querySelectorAll(".ghost").forEach((old) => old.remove());

    const copy = sheet.cloneNode(true);
    copy.classList.add("ghost");
    copy.setAttribute("aria-hidden", "true");
    sheet.parentNode.append(copy);

    // next: the old page flips away. previous: the earlier page flips back on top
    copy.style.zIndex = forward ? 2 : 0;
    const animation = forward
      ? copy.animate([flat, flipPose()], flipTiming())
      : sheet.animate([reduced() ? gentleLifted : lifted, flat], flipTiming());
    animation.onfinish = () => copy.remove();
  }

  // High-speed riffle of multiple pages proportional to distance
  function rapidFlip(forward, pageCount = 6) {
    const sheet = sheetRef.current;
    if (!sheet) return;
    sheet.parentNode.querySelectorAll(".ghost").forEach((old) => old.remove());

    const isReduced = reduced();
    const maxPages = isReduced ? 4 : 8;
    const count = Math.min(Math.max(2, pageCount), maxPages);
    const stepMs = isReduced ? 55 : Math.max(32, Math.round(190 / count));
    const duration = isReduced ? 180 : 220;
    const endPose = isReduced ? gentleLifted : { transform: "rotateY(-118deg)", opacity: 0 };
    const startPose = isReduced ? gentleLifted : { transform: "rotateY(-118deg)", opacity: 0.2 };

    for (let i = 0; i < count; i++) {
      const copy = sheet.cloneNode(true);
      copy.classList.add("ghost");
      copy.setAttribute("aria-hidden", "true");
      copy.style.zIndex = forward ? count + 2 - i : i + 2;
      sheet.parentNode.append(copy);

      const anim = forward
        ? copy.animate([flat, endPose], { duration, delay: i * stepMs, easing: "cubic-bezier(.22, .61, .36, 1)", fill: "both" })
        : copy.animate([startPose, flat], { duration, delay: i * stepMs, easing: "cubic-bezier(.22, .61, .36, 1)", fill: "both" });
      anim.onfinish = () => copy.remove();
    }
  }

  function syncUrlPage(targetPage) {
    window.history.replaceState(null, "", buildPageUrl(window.location.href, targetPage));
  }

  function turnTo(next, { updateUrl = true, rapid = false } = {}) {
    clearTimeout(timer.current);
    setJumping(false);
    if (next === page) {
      if (updateUrl) syncUrlPage(next);
      return;
    }
    const distance = Math.abs(next - page);
    const useRapid = rapid || distance > 1;
    stopSpeaking();
    playSfx(useRapid ? "rapidTurn" : "pageTurn");
    if (useRapid) rapidFlip(next > page, distance);
    else flip(next > page);
    setPage(next);
    if (updateUrl) syncUrlPage(next);
  }

  function spotlightEntry(word) {
    clearTimeout(spotlightTimer.current);
    setSpotlightWord(word);
    spotlightTimer.current = setTimeout(() => setSpotlightWord(""), 2200);
  }

  async function lookUp(event) {
    if (event.key !== "Enter") return;
    const word = input.trim();
    if (!word || busy) return;

    clearTimeout(timer.current);
    setUndoData(null);
    dismissToast();

    // Secret easter-egg words (don't pollute words.json)
    const secret = word.toLowerCase();
    if (secret === "abracadabra" || secret === "lumos" || secret === "wingardium leviosa") {
      setInput("");
      return triggerMagic("✦ A soft golden lantern illuminates the margins of Lexicon.");
    }
    if (secret === "nox") {
      setInput("");
      if (theme !== "midnight") {
        setCookie("theme", "midnight");
        playFx("midnight", { x: window.innerWidth / 2, y: window.innerHeight / 2 }, () => setTheme("midnight"));
      }
      return triggerMagic("🌙 Nox! Switched to Midnight ink.");
    }
    if (secret === "alohomora") {
      setInput("");
      return triggerMagic("✦ A faint click echoes from the binding—every bookmark feels lighter.");
    }
    if (secret === "open sesame" || secret === "sesame") {
      setInput("");
      return triggerMagic("✦ Open, sesame! The treasury of words awaits.");
    }
    if (secret === "lorem ipsum") {
      setInput("");
      return triggerMagic("✦ Classical Latin filler detected. No actual definitions were harmed.");
    }
    if (secret === "hello world") {
      setInput("");
      return triggerMagic("👋 Hello, reader! Happy word collecting.");
    }
    if (secret === "xyzzy") {
      setInput("");
      return triggerMagic("Nothing happens… except a dusty breeze whispers through the pages.");
    }
    if (secret === "lexicon:stats") {
      const totalPages = Math.max(1, Math.ceil(entries.length / PER_PAGE));
      const mastered = entries.filter((e) => e.mastered).length;
      setInput("");
      return triggerMagic(`✦ Colophon: ${entries.length} words · ${mastered} mastered · ${totalPages} page${totalPages === 1 ? "" : "s"}.`);
    }

    // Already saved (including normalized matches like "the Plague" -> "plague")? Turn to its page & highlight
    let index = findSavedMatch(entries, word);
    if (index >= 0) {
      const matchedWord = entries[index].word;
      setInput("");
      if (matchedWord.toLowerCase() !== word.toLowerCase()) {
        showToast(`Already saved as "${matchedWord}".`);
      }
      turnTo(Math.floor(index / PER_PAGE));
      spotlightEntry(matchedWord);
      return;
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
      if (words.length > entries.length) playSfx("lookup");
      turnTo(wordPage);
      if (words.length === entries.length) {
        spotlightEntry(data.word);
        if (data.word.toLowerCase() !== word.toLowerCase()) {
          showToast(`Found "${data.word}" in your notebook.`);
        }
      }
      if (Array.isArray(data.added_words) && data.added_words.length > 1) {
        showToast(`Explained ${data.added_words.length} highlighted words in context.`);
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
    setQuizSession(null);
    stopSpeaking();
    const next = !erasing;
    if (next) playSfx("eraserPick");
    setErasing(next);
  }

  function startQuizDeck(scope = "auto", customWords = null) {
    clearTimeout(timer.current);
    setErasing(false);
    setEditingWord("");
    setUndoData(null);
    dismissToast();
    if (customWords && customWords.length) {
      setQuizSession({
        scope: "missed",
        words: customWords,
        index: 0,
        flipped: false,
        correct: 0,
        missed: [],
        streak: 0,
        bestStreak: 0,
      });
      return;
    }
    const deck = buildQuizDeck(entries, scope, 12);
    if (!deck.words.length) {
      showToast(scope === "due" ? "No words due right now — try Learning or All!" : "Add a word first to start a quiz!");
      return;
    }
    setQuizSession({
      scope: deck.scope,
      words: deck.words,
      index: 0,
      flipped: false,
      correct: 0,
      missed: [],
      streak: 0,
      bestStreak: 0,
    });
  }

  function toggleQuizMode() {
    if (quizSession) {
      setQuizSession(null);
      return;
    }
    startQuizDeck("auto");
  }

  async function answerQuizCard(entry, remembered) {
    const srs = computeNextReview(entry, remembered);
    const res = await patchEntry(entry.word, srs);
    if (!res) return;
    playSfx(remembered ? "starOn" : "starOff");
    setQuizSession((prev) => {
      if (!prev) return null;
      const nextStreak = remembered ? prev.streak + 1 : 0;
      return {
        ...prev,
        index: prev.index + 1,
        flipped: false,
        correct: prev.correct + (remembered ? 1 : 0),
        missed: remembered ? prev.missed : [...prev.missed, entry.word],
        streak: nextStreak,
        bestStreak: Math.max(prev.bestStreak, nextStreak),
      };
    });
  }

  function surpriseReview() {
    if (!entries.length) {
      return showToast("Add a word first to start reviewing!");
    }
    const pick = pickRandomReviewEntry(entries, spotlightWord);
    if (!pick) return;
    setSearch("");
    setStatusFilter("all");
    setTagFilter("");
    const idx = entries.findIndex((e) => e.word.toLowerCase() === pick.word.toLowerCase());
    if (idx >= 0) turnTo(Math.floor(idx / PER_PAGE));
    spotlightEntry(pick.word);
    playSfx("lookup");
    showToast(`🎲 Random review: "${pick.word}"`, { silent: true });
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
    const res = await patchEntry(entry.word, { mastered: nextState });
    if (res) playSfx(nextState ? "starOn" : "starOff");
  }

  async function cycleDefinition(entry) {
    if (busy || erasingMeaning) return;
    const { next } = getDefinitionState(entry);
    playSfx("erase");
    setErasingMeaning(entry.word);
    setRewritingMeaning("");
    const result = await patchEntry(
      entry.word,
      {
        part_of_speech: next.part_of_speech,
        meaning: next.meaning,
        example: next.example || "",
        synonyms: next.synonyms || [],
        antonyms: next.antonyms || [],
      },
      { minDurationMs: reduced() ? 280 : 420 }
    );
    setErasingMeaning("");
    if (result) {
      setRewritingMeaning(entry.word);
      setTimeout(() => {
        setRewritingMeaning((cur) => (cur === entry.word ? "" : cur));
      }, reduced() ? 320 : 520);
    }
  }

  function startEditing(entry) {
    setErasing(false);
    stopSpeaking();
    setEditingWord(entry.word);
    setEditMeaning(entry.meaning);
    setEditNote(entry.note || "");
    setEditTags((entry.tags || []).join(", "));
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
      tags: parseTagsInput(editTags),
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
    playSfx("erase");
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
      restoreTimer.current = setTimeout(() => setRestoring([]), reduced() ? 800 : 1200);
      playSfx("restore");
      showToast("✦ Restored.", { silent: true });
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
    if (num <= 0) {
      return triggerMagic("Page 0? Only the front cover lives there!");
    }
    if (num === 42 && lastPage + 1 < 42) {
      return triggerMagic("42 — The answer to life, the universe, and every word in Lexicon.");
    }
    if (num === 404 && lastPage + 1 < 404) {
      return triggerMagic("Page 404: This page was torn out by a mysterious scribe.");
    }
    if (num === 1337 && lastPage + 1 < 1337) {
      return triggerMagic("✦ Page 1337: Written in invisible ink.");
    }
    const clamped = Math.min(Math.max(1, num), lastPage + 1);
    turnTo(clamped - 1);
  }

  function cancelNavHold() {
    const hold = navHoldRef.current;
    clearTimeout(hold.delayTimer);
    clearTimeout(hold.fireTimer);
    stopChargeSfx();
    setChargingNav("");
  }

  function startNavHold(direction) {
    const targetPage = direction === "prev" ? 0 : lastPage;
    if ((direction === "prev" && page === 0) || (direction === "next" && page >= lastPage)) return;
    cancelNavHold();
    const hold = navHoldRef.current;
    hold.fired = false;
    hold.delayTimer = setTimeout(() => {
      setChargingNav(direction);
      playSfx("charge");
    }, 500);
    hold.fireTimer = setTimeout(() => {
      hold.fired = true;
      setChargingNav("");
      turnTo(targetPage, { rapid: true });
      showToast(direction === "prev" ? "⚡ Jumped to first page." : "⚡ Jumped to last page.", { duration: 2200 });
    }, 1200);
  }

  function handleNavClick(direction) {
    const hold = navHoldRef.current;
    cancelNavHold();
    if (hold.fired) {
      hold.fired = false;
      return;
    }
    turnTo(direction === "prev" ? page - 1 : page + 1);
  }

  function revealCard(word) {
    setRevealed((prev) => (prev.includes(word) ? prev : [...prev, word]));
  }

  const rows = shown.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
  const showInput = !isFiltering && page === lastPage && !quizSession;
  const blanks = Math.max(0, PER_PAGE - rows.length - (showInput ? 1 : 0));
  const masteredCount = entries.filter((e) => e.mastered).length;
  const learningCount = entries.length - masteredCount;
  const dueCount = entries.filter((e) => isDueForReview(e)).length;
  const allTags = collectAllTags(entries);
  const wordOfTheDay = pickWordOfTheDay(entries);

  function renderThemeSwitcher(extraClass = "") {
    return (
      <div className={`themes ${extraClass} ${themeOpen ? "open" : ""}`}>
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
    );
  }

  return (
    <>
    <main className={`book ${erasing ? "erasing-mode" : ""}`}>
      {cover !== "open" && (
        <div className={`cover ${cover}`} ref={coverRef}>
          <div className="cover-spine" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <div className="cover-hinge" aria-hidden="true" />
          <div className="cover-frame" aria-hidden="true" />
          <div className="cover-ribbon" aria-hidden="true" />
          <button
            className="open-book"
            onClick={openBook}
            disabled={cover === "opening"}
            title="Click to open (Shift + Click for instant open)"
            autoFocus
          >
            <div className="cover-foil">
              <span className="cover-edition">Volume I</span>
              <span className="title">Lexicon</span>
              <span className="cover-rule" aria-hidden="true" />
              <span className="cover-subtitle">A Personal Vocabulary Notebook</span>
            </div>

            <div className="cover-exlibris">
              <span className="exlibris-label">Ex Libris</span>
              <span className="cover-summary-line">
                {busy
                  ? "Opening archive…"
                  : `${entries.length} ${entries.length === 1 ? "word" : "words"}${masteredCount ? ` · ${masteredCount} mastered` : ""}${dueCount ? ` · ${dueCount} due` : ""}`}
              </span>
              {!busy && wordOfTheDay && (
                <div className="cover-wotd">
                  <span className="wotd-tag">Word of the Day</span>
                  <strong className="wotd-word">{wordOfTheDay.word}</strong>
                  <span className="wotd-meaning">{wordOfTheDay.meaning}</span>
                </div>
              )}
            </div>

            <span className="cover-prompt">Click to open</span>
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
      {policy && (() => {
        const policyNames = Object.keys(POLICIES);
        const policyIndex = policyNames.indexOf(policy);
        const current = POLICIES[policy];
        const romans = ["I", "II", "III", "IV", "V", "VI", "VII"];
        return (
          <section
            key={policy}
            ref={policyRef}
            className={`policy tone-${policyIndex}`}
            role="dialog"
            aria-label={policy}
          >
            <div className="policy-topbar">
              <button type="button" className="policy-back" onClick={closePolicy} autoFocus>
                ← Back to notebook
              </button>
              <span className="policy-badge">{current.label}</span>
            </div>

            <header className="policy-title">
              <h2>{policy}</h2>
              <p className="policy-subtitle">{current.subtitle}</p>
              <div className="policy-rule" aria-hidden="true" />
              <p className="policy-summary">{current.summary}</p>
            </header>

            <ol className="policy-ledger">
              {current.sections.map(([heading, text], i) => (
                <li key={heading} style={{ animationDelay: `${Math.min(i, 5) * 45}ms` }}>
                  <span className="policy-num" aria-hidden="true">{romans[i] || i + 1}</span>
                  <div className="policy-entry">
                    <h3>{heading}</h3>
                    <p>{renderLinkedText(text)}</p>
                  </div>
                </li>
              ))}
            </ol>

            <footer className="policy-footer">
              <span>Lexicon · {current.label}</span>
              <span>Last updated {POLICY_META.updated}</span>
            </footer>
          </section>
        );
      })()}
      <div className={`page ${magicBurst ? "magic-shimmer" : ""}`} ref={sheetRef}>
        <header>
          <h1 className="brand-title" onClick={handleTitleClick}>
            <img src={brandIcon} alt="" className="brand-logo" />
            <span>Lexicon</span>
          </h1>
          {renderThemeSwitcher("themes-mobile")}
          <div className="tools" role="toolbar" aria-label="Notebook tools">
            <div className="tool-group">
              <button
                type="button"
                className="tool-btn"
                onClick={surpriseReview}
                disabled={!entries.length || Boolean(quizSession)}
                title="Random word review (prefers due & learning words)"
                aria-label="Random word review"
              >
                <span aria-hidden="true">🎲</span>
                <span className="tool-label">Random</span>
              </button>
              <button
                type="button"
                className={`tool-btn ${quizSession ? "is-active" : ""}`}
                onClick={toggleQuizMode}
                aria-pressed={Boolean(quizSession)}
                aria-label="Quiz mode"
                title="Focused flashcard quiz session"
              >
                <span aria-hidden="true">✦</span>
                <span className="tool-label">{quizSession ? "Exit Quiz" : "Quiz"}</span>
              </button>
            </div>

            <div className={`panel ${erasing ? "open" : ""}`}>
              <button type="button" className="tool-btn" onClick={() => setErasing(false)}>Cancel</button>
              <button type="button" className="tool-btn erase-all-btn" onClick={() => erase()} disabled={busy || !entries.length}>Erase all</button>
            </div>

            <div className="tool-group">
              <button
                type="button"
                className="tool-btn"
                onClick={toggleSfx}
                aria-pressed={sfxOn}
                aria-label={sfxOn ? "Mute sound effects" : "Enable sound effects"}
                title={sfxOn ? "Sound effects on (click to mute)" : "Sound effects muted (click to enable)"}
              >
                <span aria-hidden="true">{sfxOn ? "🔊" : "🔇"}</span>
              </button>
              <button
                type="button"
                className="tool-btn"
                onClick={pickUpEraser}
                aria-pressed={erasing}
                aria-label="Eraser"
                title="Eraser"
              >
                <svg width="20" height="20" viewBox="0 0 32 32" aria-hidden="true">
                  <path d="M4 21 19 6l9 9-13 13H10z" fill="#f28b9b" stroke="#1d2b53" strokeWidth="2" />
                  <path d="M4 21 10 15l9 9-4 4h-5z" fill="#fff" stroke="#1d2b53" strokeWidth="2" />
                </svg>
              </button>
              <div className="data-menu-wrap">
                <button
                  type="button"
                  className="tool-btn"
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
                    <button role="menuitem" onClick={printNotebook} disabled={!entries.length}>Print / Save PDF</button>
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
          </div>
        </header>

        {!quizSession ? (
          <>
            <div className="controls-bar">
              <input
                type="search"
                className="search"
                value={search}
                onChange={(e) => { setSearch(e.target.value); turnTo(0, { updateUrl: false }); }}
                placeholder="Search saved words, tags, or notes"
                aria-label="Search your saved words"
              />
              <div className="filter-pills" role="group" aria-label="Filter by mastery status">
                {[
                  ["all", `All (${entries.length})`],
                  ["learning", `Learning (${learningCount})`],
                  ["mastered", `Mastered (${masteredCount})`],
                  ...(dueCount > 0 ? [["due", `Due (${dueCount})`]] : []),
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
                {allTags.length > 0 && (
                  <select
                    className="tag-filter-select"
                    value={tagFilter}
                    onChange={(e) => { setTagFilter(e.target.value); turnTo(0, { updateUrl: false }); }}
                    aria-label="Filter by tag"
                  >
                    <option value="">All tags</option>
                    {allTags.map((t) => (
                      <option key={t} value={t}>#{t}</option>
                    ))}
                  </select>
                )}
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
                    <td colSpan={2}>
                      {query === "waldo"
                        ? "Still hiding between pages…"
                        : query === "easter egg" || query === "easter eggs"
                          ? "🥚 You found one! Try triple-clicking the title, pressing ?, or typing a spell."
                          : query === "invisible ink"
                            ? "Look closely… nothing is written here (or is it?)."
                            : "No saved word matches that."}
                    </td>
                  </tr>
                )}
                {rows.map((e) => {
                  const defState = getDefinitionState(e);
                  const isEditing = editingWord === e.word;
                  return (
                    <tr
                      key={e.word}
                      className={`filled ${fading.includes(e.word) ? "rubbing" : ""} ${restoring.includes(e.word.toLowerCase()) ? "restoring" : ""} ${spotlightWord.toLowerCase() === e.word.toLowerCase() ? "spotlight" : ""} ${e.mastered ? "is-mastered" : ""}`}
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
                        {Array.isArray(e.tags) && e.tags.length > 0 && (
                          <div className="entry-tags">
                            {e.tags.map((tag) => (
                              <button
                                key={tag}
                                type="button"
                                className={`tag-chip ${tagFilter.toLowerCase() === tag.toLowerCase() ? "active" : ""}`}
                                onClick={(ev) => {
                                  ev.stopPropagation();
                                  setTagFilter((cur) => (cur.toLowerCase() === tag.toLowerCase() ? "" : tag));
                                  turnTo(0, { updateUrl: false });
                                }}
                                title={`Filter by #${tag}`}
                              >
                                #{tag}
                              </button>
                            ))}
                          </div>
                        )}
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
                            <input
                              value={editTags}
                              onChange={(ev) => setEditTags(ev.target.value)}
                              placeholder="Tags (comma separated, e.g. literary, work)"
                              aria-label="Word tags"
                            />
                            <div className="edit-actions">
                              <button type="submit" className="mini-btn" disabled={busy}>Save</button>
                              <button type="button" className="mini-btn" onClick={() => setEditingWord("")}>Cancel</button>
                            </div>
                          </form>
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
                                <button
                                  type="button"
                                  className="icon-btn"
                                  tabIndex={erasing ? -1 : undefined}
                                  onClick={() => startEditing(e)}
                                  title="Edit meaning, note, or tags"
                                  aria-label={`Edit ${e.word}`}
                                >
                                  ✎
                                </button>
                              </span>
                            </div>
                            {e.example && <div className="entry-example">“{e.example}”</div>}
                            {(e.synonyms?.length > 0 || e.antonyms?.length > 0) && (
                              <div className="entry-relations">
                                {e.synonyms?.length > 0 && (
                                  <span><strong>Syn:</strong> {e.synonyms.join(", ")}</span>
                                )}
                                {e.antonyms?.length > 0 && (
                                  <span><strong>Ant:</strong> {e.antonyms.join(", ")}</span>
                                )}
                              </div>
                            )}
                            {e.note && <div className="entry-note">Note: {e.note}</div>}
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
          </>
        ) : (
          <section className="quiz-deck" aria-label="Flashcard Quiz Session">
            <div className="quiz-deck-top">
              <div className="quiz-scopes" role="group" aria-label="Quiz deck source">
                {[
                  ["due", `Due (${dueCount})`],
                  ["learning", `Learning (${learningCount})`],
                  ["all", `All (${entries.length})`],
                ].map(([scopeKey, label]) => (
                  <button
                    key={scopeKey}
                    type="button"
                    className={`pill ${quizSession.scope === scopeKey ? "active" : ""}`}
                    onClick={() => startQuizDeck(scopeKey)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="quiz-progress-text">
                {Math.min(quizSession.index + 1, quizSession.words.length)} / {quizSession.words.length}
                {" · "}Score {quizSession.correct}/{quizSession.index}
                {quizSession.streak > 1 ? ` · 🔥${quizSession.streak}` : ""}
              </span>
            </div>

            <div className="quiz-progress-track" aria-hidden="true">
              <div
                className="quiz-progress-fill"
                style={{ width: `${(quizSession.index / Math.max(1, quizSession.words.length)) * 100}%` }}
              />
            </div>

            {quizSession.index >= quizSession.words.length ? (
              <div className="quiz-card quiz-summary">
                <span className="quiz-summary-badge">Session Complete</span>
                <h2>
                  {quizSession.correct} / {quizSession.words.length} recalled (
                  {Math.round((quizSession.correct / Math.max(1, quizSession.words.length)) * 100)}%)
                </h2>
                <p>
                  Best streak: {quizSession.bestStreak}🔥
                  {quizSession.missed.length === 0
                    ? " · Clean sweep!"
                    : ` · ${quizSession.missed.length} to review again`}
                </p>
                <div className="quiz-summary-actions">
                  {quizSession.missed.length > 0 && (
                    <button type="button" onClick={() => startQuizDeck("missed", quizSession.missed)}>
                      Review missed ({quizSession.missed.length})
                    </button>
                  )}
                  <button type="button" onClick={() => startQuizDeck(quizSession.scope === "missed" ? "auto" : quizSession.scope)}>
                    New round
                  </button>
                  <button type="button" onClick={() => setQuizSession(null)}>
                    Back to notebook
                  </button>
                </div>
              </div>
            ) : (() => {
              const currentWord = quizSession.words[quizSession.index];
              const card = entries.find((e) => e.word.toLowerCase() === currentWord.toLowerCase());
              if (!card) return null;
              return (
                <div key={card.word} className="quiz-card">
                  <div className="quiz-card-front">
                    <div className="quiz-card-head">
                      <span className="quiz-pos">{card.part_of_speech}</span>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => pronounceEntry(card)}
                        title="Pronounce word"
                        aria-label={`Pronounce ${card.word}`}
                      >
                        🔊
                      </button>
                    </div>
                    <h2 className="quiz-card-word">{card.word}</h2>
                    {card.phonetic && <div className="quiz-card-ipa">{card.phonetic}</div>}
                    {card.tags?.length > 0 && (
                      <div className="quiz-card-tags">
                        {card.tags.map((t) => (
                          <span key={t} className="tag-chip">#{t}</span>
                        ))}
                      </div>
                    )}
                  </div>

                  {!quizSession.flipped ? (
                    <button
                      type="button"
                      className="quiz-reveal-btn"
                      onClick={() => setQuizSession((prev) => (prev ? { ...prev, flipped: true } : prev))}
                      autoFocus
                    >
                      Reveal meaning (Space)
                    </button>
                  ) : (
                    <div className="quiz-card-back">
                      <p className="quiz-card-meaning">{card.meaning}</p>
                      {card.example && <p className="entry-example">“{card.example}”</p>}
                      {(card.synonyms?.length > 0 || card.antonyms?.length > 0) && (
                        <div className="entry-relations">
                          {card.synonyms?.length > 0 && (
                            <span><strong>Syn:</strong> {card.synonyms.join(", ")}</span>
                          )}
                          {card.antonyms?.length > 0 && (
                            <span><strong>Ant:</strong> {card.antonyms.join(", ")}</span>
                          )}
                        </div>
                      )}
                      {card.note && <p className="entry-note">Note: {card.note}</p>}
                      <div className="quiz-card-actions">
                        <button
                          type="button"
                          className="quiz-miss-btn"
                          onClick={() => answerQuizCard(card, false)}
                          disabled={busy}
                        >
                          Still learning (1)
                        </button>
                        <button
                          type="button"
                          className="quiz-hit-btn"
                          onClick={() => answerQuizCard(card, true)}
                          disabled={busy}
                        >
                          Got it ✓ (2)
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </section>
        )}

        {!quizSession && <nav>
          <button
            type="button"
            className={`nav-btn nav-prev ${chargingNav === "prev" ? "charging" : ""}`}
            onPointerDown={() => startNavHold("prev")}
            onPointerUp={cancelNavHold}
            onPointerLeave={cancelNavHold}
            onPointerCancel={cancelNavHold}
            onClick={() => handleNavClick("prev")}
            disabled={page === 0}
            title="Click for previous page · Hold to jump to first"
          >
            <span>Previous page</span>
            {chargingNav === "prev" && (
              <span className="charge-sparks" aria-hidden="true">
                {CHARGE_SPARKS.map((s, i) => (
                  <i
                    key={i}
                    className="charge-spark"
                    style={{ left: s.x, top: s.y, "--fx": s.fx, "--fy": s.fy, "--d": s.delay }}
                  />
                ))}
              </span>
            )}
          </button>
          {jumping ? (
            <form className="page-jump-form" noValidate onSubmit={submitJump}>
              <label>
                Page{" "}
                <input
                  type="number"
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
          <button
            type="button"
            className={`nav-btn nav-next ${chargingNav === "next" ? "charging" : ""}`}
            onPointerDown={() => startNavHold("next")}
            onPointerUp={cancelNavHold}
            onPointerLeave={cancelNavHold}
            onPointerCancel={cancelNavHold}
            onClick={() => handleNavClick("next")}
            disabled={page >= lastPage}
            title="Click for next page · Hold to jump to last"
          >
            <span>Next page</span>
            {chargingNav === "next" && (
              <span className="charge-sparks" aria-hidden="true">
                {CHARGE_SPARKS.map((s, i) => (
                  <i
                    key={i}
                    className="charge-spark"
                    style={{ left: s.x, top: s.y, "--fx": s.fx, "--fy": s.fy, "--d": s.delay }}
                  />
                ))}
              </span>
            )}
          </button>
        </nav>}
      </div>

    </main>

      <section className="print-only" aria-hidden="true">
        {(() => {
          const printMastered = shown.filter((e) => e.mastered).length;
          const printLearning = shown.length - printMastered;
          const masteryPct = shown.length ? Math.round((printMastered / shown.length) * 100) : 0;
          return (
            <>
              <header className="print-header">
                <div className="print-brand">
                  <img src={brandIcon} alt="" className="print-logo" />
                  <div>
                    <h1>Lexicon</h1>
                    <p className="print-subtitle">Personal Vocabulary &amp; Phrase Collection</p>
                  </div>
                </div>
                <div className="print-progress-wrap">
                  <div className="print-progress-label">
                    <span>Mastery</span>
                    <span>{masteryPct}% ({printMastered}/{shown.length})</span>
                  </div>
                  <div className="print-progress-bar">
                    <div className="print-progress-fill" style={{ width: `${masteryPct}%` }} />
                  </div>
                </div>
                <div className="print-meta">
                  <span className="print-chip">{shown.length} {shown.length === 1 ? "entry" : "entries"}</span>
                  <span className="print-chip is-mastered">★ {printMastered} mastered</span>
                  <span className="print-chip">☆ {printLearning} learning</span>
                  {statusFilter !== "all" && <span className="print-chip">Filter: {statusFilter}</span>}
                  {query && <span className="print-chip">Search: “{search.trim()}”</span>}
                  <span className="print-chip">{new Date().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}</span>
                </div>
              </header>

              <table className="print-table">
                <thead>
                  <tr>
                    <th>Word &amp; Phonetics</th>
                    <th>Meaning &amp; Personal Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((e, i) => (
                    <tr key={e.word} className={e.mastered ? "print-row-mastered" : ""}>
                      <td className="print-word-col">
                        <div className="print-word-line">
                          <span className="print-num">{String(i + 1).padStart(2, "0")}</span>
                          <strong>{e.word}</strong>
                          <span className={`print-status ${e.mastered ? "mastered" : ""}`}>
                            {e.mastered ? "★" : "☆"}
                          </span>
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
                <span className="print-footer-brand">
                  <img src={brandIcon} alt="" className="print-footer-logo" />
                  Lexicon · Printed Edition
                </span>
                <span>{shown.length} {shown.length === 1 ? "word" : "words"} · {printMastered} mastered</span>
              </footer>
            </>
          );
        })()}
      </section>

      {renderThemeSwitcher("themes-desktop")}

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
