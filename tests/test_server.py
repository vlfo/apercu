import json
import sys
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import server


def make_question(index, **overrides):
    question = {
        "question": f"Question {index}?",
        "options": ["Alpha", "Beta", "Gamma", "Delta"],
        "answer_index": index % 4,
        "explanation": f"Explanation {index}."
    }
    question.update(overrides)
    return question


def make_reply(questions):
    return {
        "title": "Test guide",
        "summary": "A short summary.",
        "key_ideas": ["Key idea"],
        "takeaways": ["Takeaway"],
        "mnemonics": [{"concept": "c", "mnemonic": "m", "why_it_works": "w"}],
        "explanations": [{"concept": "c", "explanation": "e", "example": "x"}],
        "flashcards": [{"question": "q", "answer": "a"}],
        "quiz": questions,
        "sections": [{"title": "Extra", "body": "Body"}]
    }


class NormalizeKitTests(unittest.TestCase):
    def test_keeps_valid_question(self):
        kit = server.normalize_kit({"quiz": [make_question(0)]})
        self.assertEqual(len(kit["quiz"]), 1)
        self.assertEqual(kit["quiz"][0]["options"], ["Alpha", "Beta", "Gamma", "Delta"])
        self.assertEqual(kit["quiz"][0]["answer_index"], 0)

    def test_drops_question_with_fewer_than_four_options(self):
        for options in (["A", "B"], ["A", "B", "C"]):
            with self.subTest(options=options):
                kit = server.normalize_kit({"quiz": [make_question(0, options=options)]})
                self.assertEqual(kit["quiz"], [])

    def test_drops_question_with_more_than_four_options(self):
        kit = server.normalize_kit({
            "quiz": [make_question(0, options=["A", "B", "C", "D", "E"])]
        })
        self.assertEqual(kit["quiz"], [])

    def test_drops_invalid_answer_index_instead_of_defaulting_to_zero(self):
        for value in (None, "two", "", 1.5, 2.9, -1, 4, True, [0]):
            with self.subTest(value=value):
                kit = server.normalize_kit({"quiz": [make_question(0, answer_index=value)]})
                self.assertEqual(kit["quiz"], [])

    def test_missing_answer_index_is_dropped(self):
        question = make_question(0)
        del question["answer_index"]
        kit = server.normalize_kit({"quiz": [question]})
        self.assertEqual(kit["quiz"], [])

    def test_accepts_numeric_string_answer_index(self):
        kit = server.normalize_kit({"quiz": [make_question(0, answer_index="2")]})
        self.assertEqual(kit["quiz"][0]["answer_index"], 2)


class ParseModelJsonTests(unittest.TestCase):
    def test_rejects_fewer_than_ten_valid_questions(self):
        reply = make_reply([make_question(i) for i in range(9)])
        with self.assertRaises(server.GuideError):
            server.parse_model_json(json.dumps(reply))

    def test_invalid_questions_do_not_count_toward_the_minimum(self):
        questions = [make_question(i) for i in range(9)]
        questions.append(make_question(9, options=["Only", "Two"]))
        questions.append(make_question(10, answer_index=9))
        with self.assertRaises(server.GuideError):
            server.parse_model_json(json.dumps(make_reply(questions)))

    def test_accepts_ten_valid_questions_with_four_options(self):
        reply = make_reply([make_question(i) for i in range(10)])
        kit = server.parse_model_json(json.dumps(reply))
        self.assertEqual(len(kit["quiz"]), 10)
        for question in kit["quiz"]:
            self.assertEqual(len(question["options"]), 4)
            self.assertRegex(str(question["answer_index"]), r"^[0-3]$")

    def test_rejects_missing_required_key(self):
        reply = make_reply([make_question(i) for i in range(10)])
        del reply["quiz"]
        with self.assertRaises(server.GuideError):
            server.parse_model_json(json.dumps(reply))


class StaticAssetTests(unittest.TestCase):
    def test_content_types_cover_served_files(self):
        for suffix in (".css", ".js", ".svg", ".woff2", ".png", ".ico", ".html"):
            self.assertIn(suffix, server.CONTENT_TYPES)
        self.assertEqual(server.CONTENT_TYPES[".woff2"], "font/woff2")

    def test_document_readers_are_bundled(self):
        for name, minimum in (
            ("static/vendor/pdf.min.js", 100_000),
            ("static/vendor/pdf.worker.min.js", 500_000),
            ("static/vendor/mammoth.browser.min.js", 300_000)
        ):
            path = ROOT / name
            self.assertTrue(path.is_file(), name)
            self.assertGreaterEqual(path.stat().st_size, minimum, name)

    def test_fonts_are_bundled(self):
        for weight in (400, 500, 600):
            path = ROOT / "static" / "fonts" / f"clash-display-{weight}.woff2"
            self.assertTrue(path.is_file(), path.name)
            self.assertEqual(path.read_bytes()[:4], b"wOF2", path.name)

    def test_brand_images_are_bundled(self):
        for name in ("static/icons/icon-512.png", "static/og-image.png"):
            path = ROOT / name
            self.assertTrue(path.is_file(), name)
            self.assertGreater(path.stat().st_size, 0, name)


class QuietHandler(server.Handler):
    def log_message(self, fmt, *args):
        pass


class HttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.httpd = server.LimitedServer(("127.0.0.1", 0), QuietHandler)
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()
        host, port = cls.httpd.server_address
        cls.base = f"http://{host}:{port}"

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join(timeout=5)

    def request(self, path, method="GET", headers=None, body=None):
        request = Request(
            self.base + path,
            method=method,
            headers=headers or {},
            data=body
        )
        try:
            with urlopen(request, timeout=10) as response:
                return response.status, response.headers, response.read()
        except HTTPError as error:
            return error.code, error.headers, error.read()

    def test_health(self):
        status, _, body = self.request("/api/health")
        self.assertEqual(status, 200)
        payload = json.loads(body)
        self.assertTrue(payload["ok"])
        self.assertIn("model", payload)
        self.assertIn("has_key", payload)

    def test_home_page(self):
        status, headers, body = self.request("/")
        self.assertEqual(status, 200)
        self.assertIn("text/html", headers["Content-Type"])
        self.assertIn(b"Apercu", body)

    def test_font_has_woff2_type_and_long_cache(self):
        status, headers, body = self.request("/static/fonts/clash-display-400.woff2")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "font/woff2")
        self.assertIn("immutable", headers["Cache-Control"])
        self.assertEqual(body[:4], b"wOF2")

    def test_vendor_reader_is_served_as_javascript(self):
        status, headers, body = self.request("/static/vendor/pdf.min.js")
        self.assertEqual(status, 200)
        self.assertTrue(headers["Content-Type"].startswith("text/javascript"))
        self.assertGreater(len(body), 100_000)

    def test_generate_rejects_untrusted_request(self):
        body = json.dumps({
            "text": "x" * 80,
            "level": "Intermediate",
            "language": "English"
        }).encode("utf-8")
        status, _, _ = self.request(
            "/api/generate",
            method="POST",
            headers={"Content-Type": "application/json"},
            body=body
        )
        self.assertEqual(status, 403)


if __name__ == "__main__":
    unittest.main()
