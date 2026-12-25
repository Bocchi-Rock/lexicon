export const PER_PAGE = 6; // lines on one notebook page

/**
 * Parse ?page=n (1-based, optional quotes) from a URL query string.
 * Returns { status: "none" | "valid" | "invalid", pageIndex, requestedNumber, raw }.
 */
export function parsePageParam(search) {
  const params = new URLSearchParams(search || "");
  if (!params.has("page")) {
    return { status: "none", pageIndex: null, requestedNumber: null, raw: null };
  }

  const raw = params.get("page") ?? "";
  const cleaned = raw.trim().replace(/^["']|["']$/g, "");
  if (!/^\d+$/.test(cleaned)) {
    return { status: "invalid", pageIndex: null, requestedNumber: null, raw };
  }

  const num = Number.parseInt(cleaned, 10);
  if (num < 1) {
    return { status: "invalid", pageIndex: null, requestedNumber: num, raw };
  }

  return { status: "valid", pageIndex: num - 1, requestedNumber: num, raw };
}

/**
 * Decide which page to show when the notebook opens, whether to skip the cover,
 * and what notice (if any) to display for an invalid or out-of-range ?page= param.
 */
export function resolveInitialPage(wordsCount, search, perPage = PER_PAGE) {
  const maxPage = Math.floor(wordsCount / perPage);
  const lastWrittenPage = wordsCount > 0 ? Math.floor((wordsCount - 1) / perPage) : 0;
  const parsed = parsePageParam(search);

  if (parsed.status === "none") {
    return { page: lastWrittenPage, shouldOpenCover: false, notice: "" };
  }

  if (parsed.status === "invalid") {
    const label = parsed.raw === "" ? "(empty)" : `"${parsed.raw}"`;
    return {
      page: lastWrittenPage,
      shouldOpenCover: true,
      notice: `Invalid page ${label} — showing page ${lastWrittenPage + 1}.`,
    };
  }

  if (parsed.pageIndex > maxPage) {
    return {
      page: maxPage,
      shouldOpenCover: true,
      notice: `Page ${parsed.requestedNumber} doesn't exist — showing page ${maxPage + 1}.`,
    };
  }

  return { page: parsed.pageIndex, shouldOpenCover: true, notice: "" };
}

/**
 * Build an updated relative URL with ?page=<1-based page>.
 */
export function buildPageUrl(currentHref, pageIndex) {
  const url = new URL(currentHref, "http://localhost");
  url.searchParams.set("page", String(pageIndex + 1));
  return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Find an already-saved entry matching `rawInput` (exact, stripped of outer punctuation,
 * or stripped of a leading article/particle like "the Plague" -> "plague"),
 * unless the user highlighted a word inside a sentence with **...**.
 */
export function findSavedMatch(entries, rawInput) {
  const cleaned = (rawInput || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return -1;

  const highlights = [...cleaned.matchAll(/\*\*(.*?)\*\*/g)];
  if (highlights.length > 0) {
    const firstTarget = highlights[0][1].replace(/\s+/g, " ").trim();
    const sentence = cleaned.replace(/\*\*(.*?)\*\*/g, "$1").replace(/\s+/g, " ").trim();
    if (highlights.length > 1 || (firstTarget && sentence.toLowerCase() !== firstTarget.toLowerCase())) {
      return -1; // Sentence-context lookups go to the backend AI check
    }
    if (firstTarget) {
      return entries.findIndex((e) => e.word.toLowerCase() === firstTarget.toLowerCase());
    }
  }

  const exact = entries.findIndex((e) => e.word.toLowerCase() === cleaned.toLowerCase());
  if (exact >= 0) return exact;

  const stripped = cleaned.replace(/^[\s"'.,!?;:()]+|[\s"'.,!?;:()]+$/g, "");
  if (stripped) {
    const strippedIdx = entries.findIndex((e) => e.word.toLowerCase() === stripped.toLowerCase());
    if (strippedIdx >= 0) return strippedIdx;
  }

  const articleMatch = stripped.match(/^(?:the|a|an|to)\s+([^\s]+)$/i);
  if (articleMatch) {
    const base = articleMatch[1].replace(/^[\s"'.,!?;:()]+|[\s"'.,!?;:()]+$/g, "").toLowerCase();
    if (base) {
      return entries.findIndex((e) => e.word.toLowerCase() === base);
    }
  }

  return -1;
}

export function todayIso(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysIso(isoDate, days) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * Determine whether an entry is due for spaced-repetition review.
 */
export function isDueForReview(entry, today = todayIso()) {
  if (!entry) return false;
  if (!entry.next_review) return !entry.mastered;
  return entry.next_review <= today;
}

const SRS_INTERVALS = [1, 3, 7, 14, 30];

/**
 * Compute updated spaced-repetition & mastery fields after a quiz answer.
 */
export function computeNextReview(entry, remembered, today = todayIso()) {
  if (!remembered) {
    return {
      mastered: false,
      streak: 0,
      last_reviewed: today,
      next_review: today,
    };
  }
  const prevStreak = Number.isInteger(entry?.streak) ? entry.streak : 0;
  const nextStreak = prevStreak + 1;
  const days = SRS_INTERVALS[Math.min(nextStreak - 1, SRS_INTERVALS.length - 1)];
  return {
    mastered: nextStreak >= 2 ? true : Boolean(entry?.mastered),
    streak: nextStreak,
    last_reviewed: today,
    next_review: addDaysIso(today, days),
  };
}

/**
 * Parse a comma-separated tag input string into a clean, deduplicated array.
 */
export function parseTagsInput(raw) {
  const seen = new Set();
  const out = [];
  for (const part of String(raw || "").split(",")) {
    const clean = part.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(clean);
      if (out.length >= 8) break;
    }
  }
  return out;
}

/**
 * Collect sorted unique tags across all notebook entries.
 */
export function collectAllTags(entries) {
  const map = new Map();
  for (const entry of entries || []) {
    for (const tag of entry.tags || []) {
      const clean = String(tag || "").trim();
      if (clean && !map.has(clean.toLowerCase())) {
        map.set(clean.toLowerCase(), clean);
      }
    }
  }
  return [...map.values()].sort((a, b) => a.localeCompare(b));
}

/**
 * Deterministically pick a Word of the Day for `today`.
 */
export function pickWordOfTheDay(entries, today = todayIso()) {
  if (!entries || !entries.length) return null;
  const pool = entries.filter((e) => !e.mastered);
  const source = pool.length ? pool : entries;
  let hash = 0;
  for (let i = 0; i < today.length; i++) {
    hash = (hash * 31 + today.charCodeAt(i)) >>> 0;
  }
  return source[hash % source.length];
}

/**
 * Pick a random entry for quick review, prioritizing due/learning words.
 */
export function pickRandomReviewEntry(entries, excludeWord = "", today = todayIso(), rand = Math.random) {
  if (!entries || !entries.length) return null;
  const notCurrent = entries.filter((e) => e.word.toLowerCase() !== excludeWord.toLowerCase());
  const candidates = notCurrent.length ? notCurrent : entries;
  const duePool = candidates.filter((e) => isDueForReview(e, today));
  const pool = duePool.length ? duePool : candidates;
  const idx = Math.floor(rand() * pool.length);
  return pool[Math.min(idx, pool.length - 1)];
}

/**
 * Build a shuffled flashcard quiz deck for a focused study session.
 * scope: "auto" | "due" | "learning" | "all"
 */
export function buildQuizDeck(entries, scope = "auto", limit = 12, today = todayIso(), rand = Math.random) {
  if (!entries || !entries.length) return { scope: "all", words: [] };

  let resolvedScope = scope;
  let pool = entries;

  if (scope === "due" || scope === "auto") {
    const due = entries.filter((e) => isDueForReview(e, today));
    if (due.length > 0) {
      resolvedScope = "due";
      pool = due;
    } else if (scope === "due") {
      return { scope: "due", words: [] };
    } else {
      const learning = entries.filter((e) => !e.mastered);
      resolvedScope = learning.length ? "learning" : "all";
      pool = learning.length ? learning : entries;
    }
  } else if (scope === "learning") {
    pool = entries.filter((e) => !e.mastered);
  }

  const copy = [...pool];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return {
    scope: resolvedScope,
    words: copy.slice(0, Math.max(1, limit)).map((e) => e.word),
  };
}

/**
 * Filter saved entries by search query (word, meaning, note, tags, synonyms, example),
 * mastery/due status, and selected tag.
 */
export function filterEntries(entries, search, statusFilter = "all", tagFilter = "", today = todayIso()) {
  const query = (search || "").trim().toLowerCase();
  const tagNeedle = (tagFilter || "").trim().toLowerCase();
  return entries.filter((entry) => {
    if (statusFilter === "learning" && entry.mastered) return false;
    if (statusFilter === "mastered" && !entry.mastered) return false;
    if (statusFilter === "due" && !isDueForReview(entry, today)) return false;
    if (tagNeedle) {
      const hasTag = (entry.tags || []).some((t) => String(t).toLowerCase() === tagNeedle);
      if (!hasTag) return false;
    }
    if (!query) return true;
    const extras = [
      entry.word,
      entry.meaning,
      entry.note || "",
      entry.example || "",
      ...(entry.tags || []),
      ...(entry.synonyms || []),
      ...(entry.antonyms || []),
    ];
    return extras.join(" ").toLowerCase().includes(query);
  });
}

/**
 * Find the current definition index and the next definition when cycling meanings.
 */
export function getDefinitionState(entry) {
  const list = Array.isArray(entry.definitions) && entry.definitions.length > 0
    ? entry.definitions
    : [{ part_of_speech: entry.part_of_speech, meaning: entry.meaning }];

  const currentIdx = list.findIndex(
    (d) => d.meaning === entry.meaning && d.part_of_speech === entry.part_of_speech
  );
  const index = currentIdx >= 0 ? currentIdx : 0;
  const nextIndex = (index + 1) % list.length;
  return {
    index,
    total: list.length,
    next: list[nextIndex],
  };
}

/**
 * Escape a single CSV cell per RFC 4180.
 */
function csvCell(value) {
  const text = String(value ?? "");
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Serialize notebook entries to CSV text.
 */
export function toCsv(entries) {
  const header = ["word", "part_of_speech", "phonetic", "meaning", "example", "synonyms", "antonyms", "tags", "note", "mastered"];
  const rows = entries.map((e) => [
    e.word,
    e.part_of_speech,
    e.phonetic || "",
    e.meaning,
    e.example || "",
    (e.synonyms || []).join("; "),
    (e.antonyms || []).join("; "),
    (e.tags || []).join("; "),
    e.note || "",
    e.mastered ? "yes" : "no",
  ]);
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n");
}

/**
 * Parse and validate an imported JSON backup string.
 */
export function parseImportedJson(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Could not read that JSON file.");
  }
  const list = Array.isArray(data) ? data : data?.words;
  if (!Array.isArray(list)) {
    throw new Error("Expected a JSON array of word entries.");
  }
  const valid = list.filter(
    (item) =>
      item &&
      typeof item === "object" &&
      typeof item.word === "string" &&
      item.word.trim() &&
      typeof item.meaning === "string" &&
      item.meaning.trim()
  );
  if (!valid.length && list.length) {
    throw new Error("No valid word entries found in that file.");
  }
  return valid;
}
