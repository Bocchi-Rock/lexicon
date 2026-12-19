// Text for the three policy pages. Replace the [brackets] with your details.
const CONTACT = ["Contact", "[Your name], [your email]. Last updated: 12 December 2026."];

export const POLICIES = {
  "Terms of Service": [
    ["Using the app", "Lexicon is a free tool for looking up and saving English words. By using it you agree to these terms. Don't misuse it or flood the dictionary service with requests."],
    ["Definitions", "Phrase explanations are written by an AI and may be wrong. Meanings come from the Free Dictionary API (dictionaryapi.dev), largely based on Wiktionary and shared under CC BY-SA. They may be wrong or incomplete, so check anything important."],
    ["No warranty", "The app is provided as is. It may stop working, and saved words may be lost. As far as the law allows, the owner is not liable for resulting loss."],
    CONTACT,
  ],
  "Privacy Policy": [
    ["What is saved", "The words you look up and their meanings are saved in words.json on the computer running the app. There are no accounts, ads or analytics."],
    ["What is shared", "Each word you look up is sent to the Free Dictionary API. A phrase of several words is sent to OpenAI to be explained. Your browser loads fonts from Google Fonts. Both services receive technical details such as an IP address."],
    ["Your choices", "Use the eraser to delete one word or all of them. Don't type personal information into the lookup line."],
    CONTACT,
  ],
  "Cookie Policy": [
    ["Theme cookie", "A cookie named “theme” remembers your chosen colours for up to one year. It is not used for tracking."],
    ["Old word cookies", "An earlier version saved words in cookies starting with “w_”. The app moves them into words.json and then deletes them."],
    ["Removing cookies", "You can delete cookies in your browser settings. The app will go back to the Classic theme."],
    CONTACT,
  ],
};
