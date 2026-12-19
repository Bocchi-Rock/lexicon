// Each saved word gets its own cookie, named w_<word>
export const MAX_WORDS = 30; // cookies are small, and too many break the server

export function setCookie(name, value) {
  const oneYear = 60 * 60 * 24 * 365;
  document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${oneYear}; path=/; SameSite=Lax`;
}

export function getCookies() {
  return Object.fromEntries(
    document.cookie.split("; ").filter(Boolean).map((pair) => {
      const [name, ...rest] = pair.split("=");
      return [name, decodeURIComponent(rest.join("="))];
    })
  );
}

const cookieName = (word) => "w_" + encodeURIComponent(word);

export function saveWord(entry) {
  const short = { ...entry, meaning: entry.meaning.slice(0, 200), time: Date.now() };
  setCookie(cookieName(entry.word), JSON.stringify(short));
}

export function removeWord(word) {
  document.cookie = `${cookieName(word)}=; max-age=0; path=/`;
}

export function loadWords() {
  return Object.entries(getCookies())
    .filter(([name]) => name.startsWith("w_"))
    .map(([, value]) => JSON.parse(value))
    .sort((a, b) => a.time - b.time); // oldest first
}
