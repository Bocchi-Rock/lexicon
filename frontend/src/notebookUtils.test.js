import test from "node:test";
import assert from "node:assert/strict";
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

test("parsePageParam handles missing, quoted, unquoted, and invalid values", () => {
  assert.deepEqual(parsePageParam(""), {
    status: "none",
    pageIndex: null,
    requestedNumber: null,
    raw: null,
  });
  assert.deepEqual(parsePageParam("?page=2"), {
    status: "valid",
    pageIndex: 1,
    requestedNumber: 2,
    raw: "2",
  });
  assert.deepEqual(parsePageParam('?page="3"'), {
    status: "valid",
    pageIndex: 2,
    requestedNumber: 3,
    raw: '"3"',
  });
  assert.equal(parsePageParam("?page=0").status, "invalid");
  assert.equal(parsePageParam("?page=-2").status, "invalid");
  assert.equal(parsePageParam("?page=abc").status, "invalid");
});

test("resolveInitialPage opens last written page by default and respects ?page=", () => {
  // 0 words -> page 0, cover closed
  assert.deepEqual(resolveInitialPage(0, "", PER_PAGE), {
    page: 0,
    shouldOpenCover: false,
    notice: "",
  });

  // 6 words (1 full page + 1 empty page) -> last written page is 0 (Page 1)
  assert.deepEqual(resolveInitialPage(6, "", PER_PAGE), {
    page: 0,
    shouldOpenCover: false,
    notice: "",
  });

  // 7 words -> last written page is 1 (Page 2)
  assert.deepEqual(resolveInitialPage(7, "", PER_PAGE), {
    page: 1,
    shouldOpenCover: false,
    notice: "",
  });

  // Explicit ?page=1 skips cover and goes to page 0
  assert.deepEqual(resolveInitialPage(12, "?page=1", PER_PAGE), {
    page: 0,
    shouldOpenCover: true,
    notice: "",
  });

  // Out-of-range ?page=99 clamps to maxPage and sets a notice
  const outOfRange = resolveInitialPage(7, "?page=99", PER_PAGE);
  assert.equal(outOfRange.page, 1);
  assert.equal(outOfRange.shouldOpenCover, true);
  assert.match(outOfRange.notice, /Page 99 doesn't exist/);

  // Invalid ?page=foo falls back to last written page and sets a notice
  const invalid = resolveInitialPage(7, "?page=foo", PER_PAGE);
  assert.equal(invalid.page, 1);
  assert.equal(invalid.shouldOpenCover, true);
  assert.match(invalid.notice, /Invalid page/);
});

test("buildPageUrl preserves path/other params and sets 1-based page", () => {
  assert.equal(buildPageUrl("http://localhost:5173/?foo=1", 2), "/?foo=1&page=3");
  assert.equal(buildPageUrl("http://localhost:5173/?page=1", 0), "/?page=1");
});

test("filterEntries filters by status and search across word, meaning, and note", () => {
  const entries = [
    { word: "decree", meaning: "An edict", note: "Royal decree", mastered: true },
    { word: "alley", meaning: "A narrow street", mastered: false },
  ];
  assert.equal(filterEntries(entries, "", "all").length, 2);
  assert.deepEqual(
    filterEntries(entries, "", "mastered").map((e) => e.word),
    ["decree"]
  );
  assert.deepEqual(
    filterEntries(entries, "", "learning").map((e) => e.word),
    ["alley"]
  );
  assert.deepEqual(
    filterEntries(entries, "royal", "all").map((e) => e.word),
    ["decree"]
  );
});

test("getDefinitionState cycles through available definitions", () => {
  const entry = {
    word: "bounding",
    part_of_speech: "verb",
    meaning: "First",
    definitions: [
      { part_of_speech: "verb", meaning: "First" },
      { part_of_speech: "noun", meaning: "Second" },
    ],
  };
  const state = getDefinitionState(entry);
  assert.equal(state.index, 0);
  assert.equal(state.total, 2);
  assert.deepEqual(state.next, { part_of_speech: "noun", meaning: "Second" });
});

test("toCsv and parseImportedJson round-trip safely", () => {
  const csv = toCsv([
    { word: "awe", part_of_speech: "noun", meaning: 'A "great" feeling, yes', mastered: true },
  ]);
  assert.match(csv, /^word,part_of_speech,phonetic,meaning,note,mastered/);
  assert.match(csv, /"A ""great"" feeling, yes"/);

  const imported = parseImportedJson(JSON.stringify([{ word: "awe", meaning: "Wonder" }]));
  assert.equal(imported.length, 1);
  assert.throws(() => parseImportedJson("{bad json"));
  assert.throws(() => parseImportedJson(JSON.stringify({ nope: true })));
});

test("findSavedMatch catches leading articles like 'the Plague' and defers **word** sentences", () => {
  const entries = [
    { word: "plague", meaning: "Pestilent disease" },
    { word: "decree", meaning: "An edict or law" },
  ];
  assert.equal(findSavedMatch(entries, "Plague"), 0);
  assert.equal(findSavedMatch(entries, "the Plague"), 0);
  assert.equal(findSavedMatch(entries, "a decree."), 1);
  assert.equal(findSavedMatch(entries, "**plague**"), 0);
  assert.equal(findSavedMatch(entries, "The **plague** spread quickly."), -1);
  assert.equal(findSavedMatch(entries, "The **decree** stopped the **plague**."), -1);
});
