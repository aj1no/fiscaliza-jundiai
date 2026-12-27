from pathlib import Path
from urllib.parse import urlparse


class Downloader:
    @staticmethod
    def infer_extension(url, content_type=None):
        path = urlparse(url or "").path
        suffix = Path(path).suffix.lower().lstrip(".")
        allowed = {"pdf", "html", "htm", "json", "csv", "txt", "xml"}

        invalid_chars = {"/", "\\", "?", "&", "=", ":"}
        if suffix and all(char not in suffix for char in invalid_chars) and suffix in allowed:
            return suffix

        normalized_content_type = (content_type or "").lower()
        if "application/pdf" in normalized_content_type:
            return "pdf"
        if "text/html" in normalized_content_type:
            return "html"
        if "application/json" in normalized_content_type:
            return "json"
        if "text/csv" in normalized_content_type:
            return "csv"
        if "xml" in normalized_content_type:
            return "xml"

        return "html"
