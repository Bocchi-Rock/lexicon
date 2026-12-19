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
 * Filter saved entries by search query (word, meaning, note) and mastery status.
 */
export function filterEntries(entries, search, statusFilter = "all") {
  const query = (search || "").trim().toLowerCase();
  return entries.filter((entry) => {
    if (statusFilter === "learning" && entry.mastered) return false;
    if (statusFilter === "mastered" && !entry.mastered) return false;
    if (!query) return true;
    const haystack = `${entry.word} ${entry.meaning} ${entry.note || ""}`.toLowerCase();
    return haystack.includes(query);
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
  const header = ["word", "part_of_speech", "phonetic", "meaning", "note", "mastered"];
  const rows = entries.map((e) => [
    e.word,
    e.part_of_speech,
    e.phonetic || "",
    e.meaning,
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
