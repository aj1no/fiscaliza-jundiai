import hashlib
import os
import requests
import logging
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse

logger = logging.getLogger(__name__)

class Downloader:
    STORAGE_PATH = "storage/raw"
    
    def __init__(self):
        os.makedirs(self.STORAGE_PATH, exist_ok=True)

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

    def download_file(self, url, subfolder=""):
        try:
            response = requests.get(url, stream=True, timeout=30)
            response.raise_for_status()
            
            content = response.content
            file_hash = hashlib.sha256(content).hexdigest()
            
            content_type = response.headers.get("Content-Type")
            ext = self.infer_extension(url, content_type=content_type)
            filename = f"{file_hash}.{ext}"
            
            dest_dir = os.path.join(self.STORAGE_PATH, subfolder)
            os.makedirs(dest_dir, exist_ok=True)
            
            file_path = os.path.join(dest_dir, filename)
            
            with open(file_path, 'wb') as f:
                f.write(content)
                
            return {
                'path': file_path,
                'hash': file_hash,
                'formato': ext.upper(),
                'tamanho': len(content)
            }
        except Exception as e:
            logger.error(f"Erro ao baixar arquivo {url}: {e}")
            return None

class Deduplicator:
    @staticmethod
    def is_duplicate(db_session, model, file_hash):
        from ..models import models
        exists = db_session.query(model).filter(model.hash_arquivo == file_hash).first()
        return exists is not None
