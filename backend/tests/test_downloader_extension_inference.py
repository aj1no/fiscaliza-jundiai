import os
import sys
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from app.ingestion.downloader import Downloader


class DownloaderExtensionInferenceTestCase(unittest.TestCase):
    def test_url_with_normal_extension_pdf(self):
        ext = Downloader.infer_extension("https://site.gov.br/arquivo.pdf")
        self.assertEqual(ext, "pdf")

    def test_url_without_extension_uses_content_type_html(self):
        ext = Downloader.infer_extension(
            "https://site.gov.br/materia_mostrar_proc?id=123",
            content_type="text/html; charset=utf-8",
        )
        self.assertEqual(ext, "html")

    def test_url_without_extension_uses_content_type_pdf(self):
        ext = Downloader.infer_extension(
            "https://site.gov.br/materia_mostrar_proc?id=123",
            content_type="application/pdf",
        )
        self.assertEqual(ext, "pdf")

    def test_querystring_filename_is_not_used_as_extension(self):
        ext = Downloader.infer_extension(
            "https://site.gov.br/download?arquivo=teste.pdf",
            content_type=None,
        )
        self.assertEqual(ext, "html")

    def test_invalid_suffix_characters_do_not_enter_extension(self):
        urls = [
            "https://site.gov.br/arquivo.pdf:versao",
            r"https://site.gov.br/arquivo.pdf\versao",
            "https://site.gov.br/arquivo.pdf&v=1",
            "https://site.gov.br/arquivo.pdf=v1",
        ]
        for url in urls:
            with self.subTest(url=url):
                ext = Downloader.infer_extension(url, content_type="application/json")
                self.assertEqual(ext, "json")

    def test_unknown_content_type_falls_back_to_html(self):
        ext = Downloader.infer_extension(
            "https://site.gov.br/sem-extensao",
            content_type="application/octet-stream",
        )
        self.assertEqual(ext, "html")


if __name__ == "__main__":
    unittest.main()
