// Text for the three appendix policy pages. Replace the [brackets] with your contact details.
export const POLICY_META = {
  updated: "21 December 2026",
  contact: "https://github.com/Bocchi-Rock/lexicon/issues",
};

export const POLICIES = {
  "Terms of Service": {
    label: "Appendix I",
    subtitle: "Rules of the Notebook",
    summary: "Plain terms for using Lexicon to look up, study, and collect English words and phrases.",
    sections: [
      [
        "Using Lexicon",
        "Lexicon is a personal tool for looking up, organizing, and studying English vocabulary. By using it, you agree to these terms. Please use it respectfully and avoid flooding the dictionary or AI services with automated requests.",
      ],
      [
        "Dictionary & AI Explanations",
        "Single-word definitions, phonetics, and audio clips come from the Free Dictionary API (dictionaryapi.dev), largely based on Wiktionary and shared under CC BY-SA. Phrase explanations and highlighted **word** context notes are written by OpenAI and may occasionally be inaccurate or incomplete—always verify anything important.",
      ],
      [
        "Your Notes & Backups",
        "Words, meanings, custom notes, and mastery status are stored locally in backend/words.json. You can export JSON or CSV backups at any time from the ⋯ menu. Please keep copies of anything you don't want to lose.",
      ],
      [
        "No Warranty",
        "Lexicon is provided “as is,” without warranties of any kind. External lookup services may change or go offline, and local data can be lost if files are erased or modified. To the extent allowed by law, the owner is not liable for any resulting loss.",
      ],
      [
        "Updates & Contact",
        `These terms may be updated as Lexicon grows. Questions or concerns can be sent to ${POLICY_META.contact}.`,
      ],
    ],
  },
  "Privacy Policy": {
    label: "Appendix II",
    subtitle: "How Your Words Stay Yours",
    summary: "No accounts, no ads, no analytics. Your notebook lives on your own computer.",
    sections: [
      [
        "What Is Stored Locally",
        "Everything you save—words, definitions, personal notes, example sentences, and mastery stars—is written directly to words.json on the computer running the app. Lexicon does not create user accounts or send your collection to a central database.",
      ],
      [
        "What Leaves Your Computer",
        "When you look up a new single word, that word is sent to the Free Dictionary API. Multi-word phrases and sentences with **highlighted** words are sent to OpenAI (only if you configured an API key). Your browser also loads Google Fonts. Those services receive standard technical info such as your IP address.",
      ],
      [
        "Audio & Speech",
        "Clicking the pronunciation button plays a recorded clip from the dictionary service when available, or uses your browser's built-in speechSynthesis engine. Audio playback is not recorded or tracked by Lexicon.",
      ],
      [
        "Your Controls",
        "You can edit any entry inline, rub out individual words or clear all pages with the eraser (with Undo), or export/delete backend/words.json directly. Avoid typing private or sensitive personal details into the lookup bar.",
      ],
      [
        "Updates & Contact",
        `This policy may be revised as features change. Questions can be directed to ${POLICY_META.contact}.`,
      ],
    ],
  },
  "Cookie Policy": {
    label: "Appendix III",
    subtitle: "Small Crumbs & Preferences",
    summary: "Lexicon uses a single preference cookie to remember how your notebook looks.",
    sections: [
      [
        "The Theme Cookie",
        "A cookie named “theme” stores your chosen notebook color palette (classic, kraft, chalkboard, midnight, wisteria, tide, or sage) for up to one year with SameSite=Lax. It is never used for advertising or tracking.",
      ],
      [
        "Legacy Word Cookies",
        "Earlier versions stored saved words inside cookies starting with “w_”. On startup, Lexicon automatically migrates any remaining “w_” cookies into backend/words.json and deletes them afterward.",
      ],
      [
        "No Tracking Cookies",
        "Lexicon sets no analytics, marketing, or third-party tracking cookies. Your search terms, quiz progress, and current page URL (?page=n) are never stored in tracking cookies.",
      ],
      [
        "Managing Cookies",
        "You can clear or block cookies anytime in your browser settings. If you delete the “theme” cookie, Lexicon will simply open in the Classic theme on your next visit.",
      ],
      [
        "Updates & Contact",
        `If cookie usage ever changes, this appendix will be updated first. Reach out at ${POLICY_META.contact}.`,
      ],
    ],
  },
};
