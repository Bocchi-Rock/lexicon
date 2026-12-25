import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

import app as notebook_app


class WordNotebookApiTests(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.words_path = Path(self.tmpdir.name) / "words.json"
        self.orig_words_file = notebook_app.WORDS_FILE
        notebook_app.WORDS_FILE = self.words_path
        notebook_app.app.testing = True
        self.client = notebook_app.app.test_client()

    def tearDown(self):
        notebook_app.WORDS_FILE = self.orig_words_file
        self.tmpdir.cleanup()

    def test_get_words_empty_initially(self):
        res = self.client.get("/api/words")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.get_json(), [])

    def test_define_word_extracts_definitions_audio_and_dedupes_case_insensitively(self):
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.json.return_value = [
            {
                "word": "Decree",
                "phonetic": "/dɪˈkriː/",
                "phonetics": [{"text": "/dɪˈkriː/", "audio": "//api.dictionaryapi.dev/media/decree.mp3"}],
                "meanings": [
                    {
                        "partOfSpeech": "noun",
                        "definitions": [{"definition": "An edict or law."}],
                    },
                    {
                        "partOfSpeech": "verb",
                        "definitions": [{"definition": "To command or order officially."}],
                    },
                ],
            }
        ]

        with patch("app.requests.get", return_value=mock_response) as mock_get:
            res = self.client.get("/api/define/Decree")
            self.assertEqual(res.status_code, 200)
            data = res.get_json()
            self.assertEqual(len(data["words"]), 1)
            entry = data["words"][0]
            self.assertEqual(entry["audio"], "https://api.dictionaryapi.dev/media/decree.mp3")
            self.assertEqual(len(entry["definitions"]), 2)

            # Second lookup with different casing should return existing entry without calling API
            res2 = self.client.get("/api/define/decree")
            self.assertEqual(res2.status_code, 200)
            self.assertEqual(len(res2.get_json()["words"]), 1)
            self.assertEqual(mock_get.call_count, 1)

    def test_patch_word_updates_meaning_note_and_mastered(self):
        self.words_path.write_text(
            json.dumps([{"word": "alley", "part_of_speech": "noun", "meaning": "Narrow street"}]),
            encoding="utf-8",
        )

        res = self.client.patch(
            "/api/words/ALLEY",
            json={"meaning": "A narrow passage", "note": "Walked down the alley", "mastered": True},
        )
        self.assertEqual(res.status_code, 200)
        entry = res.get_json()["entry"]
        self.assertEqual(entry["meaning"], "A narrow passage")
        self.assertEqual(entry["note"], "Walked down the alley")
        self.assertTrue(entry["mastered"])

        # Clear note and mastered flag
        res2 = self.client.patch("/api/words/alley", json={"note": "", "mastered": False})
        self.assertEqual(res2.status_code, 200)
        entry2 = res2.get_json()["entry"]
        self.assertNotIn("note", entry2)
        self.assertNotIn("mastered", entry2)

    def test_delete_and_restore_word(self):
        initial = [
            {"word": "one", "part_of_speech": "noun", "meaning": "1"},
            {"word": "two", "part_of_speech": "noun", "meaning": "2"},
        ]
        self.words_path.write_text(json.dumps(initial), encoding="utf-8")

        del_res = self.client.delete("/api/words/ONE")
        self.assertEqual(del_res.status_code, 200)
        self.assertEqual([w["word"] for w in del_res.get_json()], ["two"])

        restore_res = self.client.post(
            "/api/words/restore",
            json={"entries": [initial[0]], "index": 0},
        )
        self.assertEqual(restore_res.status_code, 200)
        self.assertEqual([w["word"] for w in restore_res.get_json()["words"]], ["one", "two"])

    def test_import_words_merge_and_replace(self):
        self.words_path.write_text(
            json.dumps([{"word": "awe", "part_of_speech": "noun", "meaning": "Wonder"}]),
            encoding="utf-8",
        )

        res = self.client.post(
            "/api/words/import",
            json={
                "entries": [
                    {"word": "AWE", "meaning": "Duplicate casing"},
                    {"word": "plague", "part_of_speech": "noun", "meaning": "Pestilence"},
                ],
                "mode": "merge",
            },
        )
        self.assertEqual(res.status_code, 200)
        data = res.get_json()
        self.assertEqual(data["added"], 1)
        self.assertEqual([w["word"] for w in data["words"]], ["awe", "plague"])

    def test_pre_ai_checks_for_leading_articles_and_dictionary_compounds(self):
        self.words_path.write_text(
            json.dumps([{"word": "plague", "part_of_speech": "noun", "meaning": "A pestilent disease."}]),
            encoding="utf-8",
        )

        # "the Plague" matches saved "plague" without calling dictionary or AI
        with patch("app.requests.get") as mock_get, patch("app.requests.post") as mock_post:
            res = self.client.post("/api/define", json={"query": "the Plague"})
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.get_json()["word"], "plague")
            self.assertEqual(res.get_json()["source"], "saved")
            mock_get.assert_not_called()
            mock_post.assert_not_called()

        # "the abyss" strips "the " and uses free dictionary (no AI)
        dict_resp = MagicMock()
        dict_resp.status_code = 200
        dict_resp.json.return_value = [
            {
                "word": "abyss",
                "meanings": [{"partOfSpeech": "noun", "definitions": [{"definition": "A deep chasm."}]}],
            }
        ]
        with patch("app.requests.get", return_value=dict_resp) as mock_get, patch("app.requests.post") as mock_post:
            res = self.client.post("/api/define", json={"query": "the abyss"})
            self.assertEqual(res.status_code, 200)
            self.assertEqual(res.get_json()["word"], "abyss")
            self.assertEqual(res.get_json()["source"], "dictionary")
            mock_get.assert_called_once()
            mock_post.assert_not_called()

    def test_highlighted_word_in_sentence_uses_ai_in_context(self):
        self.words_path.write_text(
            json.dumps([{"word": "plague", "part_of_speech": "noun", "meaning": "A pestilent disease."}]),
            encoding="utf-8",
        )
        ai_resp = MagicMock()
        ai_resp.status_code = 200
        ai_resp.json.return_value = {
            "choices": [{"message": {"content": "Here it means to continually trouble or torment someone."}}]
        }

        with patch.dict("os.environ", {"OPENAI_API_KEY": "test-key"}), patch(
            "app.requests.post", return_value=ai_resp
        ) as mock_post:
            res = self.client.post(
                "/api/define",
                json={"query": "Doubts began to **plague** her mind."},
            )
            self.assertEqual(res.status_code, 200)
            data = res.get_json()
            self.assertEqual(data["source"], "ai")
            self.assertEqual(data["word"], "plague (context)")
            saved_ctx = data["words"][-1]
            self.assertEqual(saved_ctx["part_of_speech"], "in context")
            self.assertEqual(saved_ctx["note"], 'In: "Doubts began to plague her mind."')
            mock_post.assert_called_once()

            # Re-submitting the same sentence reuses the saved contextual entry without calling AI again
            res2 = self.client.post(
                "/api/define",
                json={"query": "Doubts began to **plague** her mind."},
            )
            self.assertEqual(res2.status_code, 200)
            self.assertEqual(res2.get_json()["source"], "saved")
            self.assertEqual(mock_post.call_count, 1)

    def test_multiple_highlighted_words_in_sentence_batch_explained(self):
        self.words_path.write_text("[]", encoding="utf-8")
        ai_resp = MagicMock()
        ai_resp.status_code = 200
        ai_resp.json.return_value = {
            "choices": [
                {
                    "message": {
                        "content": json.dumps([
                            {"word": "decree", "meaning": "An official order issued by a ruler."},
                            {"word": "awe", "meaning": "A feeling of reverential respect mixed with fear."},
                        ])
                    }
                }
            ]
        }

        with patch.dict("os.environ", {"OPENAI_API_KEY": "test-key"}), patch(
            "app.requests.post", return_value=ai_resp
        ) as mock_post:
            res = self.client.post(
                "/api/define",
                json={"query": "The royal **decree** inspired **awe** across the city."},
            )
            self.assertEqual(res.status_code, 200)
            data = res.get_json()
            self.assertEqual(data["added_words"], ["decree", "awe"])
            self.assertEqual(len(data["words"]), 2)
            self.assertEqual(data["words"][0]["note"], 'In: "The royal decree inspired awe across the city."')
            self.assertEqual(data["words"][1]["note"], 'In: "The royal decree inspired awe across the city."')
            mock_post.assert_called_once()

    def test_dictionary_extracts_example_synonyms_antonyms_and_patch_tags_srs(self):
        mock_response = MagicMock()
        mock_response.status_code = 200
        mock_response.json.return_value = [
            {
                "word": "vivid",
                "meanings": [
                    {
                        "partOfSpeech": "adjective",
                        "synonyms": ["bright", "graphic"],
                        "antonyms": ["dull"],
                        "definitions": [
                            {
                                "definition": "Producing powerful feelings or strong, clear images.",
                                "example": "He had a vivid memory of the trip.",
                                "synonyms": ["lively"],
                            }
                        ],
                    }
                ],
            }
        ]
        with patch("app.requests.get", return_value=mock_response):
            res = self.client.get("/api/define/vivid")
            self.assertEqual(res.status_code, 200)
            entry = res.get_json()["words"][0]
            self.assertEqual(entry["example"], "He had a vivid memory of the trip.")
            self.assertEqual(entry["synonyms"], ["lively", "bright", "graphic"])
            self.assertEqual(entry["antonyms"], ["dull"])

        patch_res = self.client.patch(
            "/api/words/vivid",
            json={
                "tags": "literary, Descriptive, literary",
                "streak": 2,
                "next_review": "2026-12-28",
                "last_reviewed": "2026-12-25",
            },
        )
        self.assertEqual(patch_res.status_code, 200)
        updated = patch_res.get_json()["entry"]
        self.assertEqual(updated["tags"], ["literary", "Descriptive"])
        self.assertEqual(updated["streak"], 2)
        self.assertEqual(updated["next_review"], "2026-12-28")


if __name__ == "__main__":
    unittest.main()
