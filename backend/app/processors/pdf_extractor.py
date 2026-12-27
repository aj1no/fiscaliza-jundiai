import io
import logging

import pymupdf
import pdfplumber

logger = logging.getLogger(__name__)


class PDFExtractor:
    @staticmethod
    def extract_pages(conteudo: bytes) -> list[str]:
        """
        Texto de cada pagina, na ordem. Pagina sem texto (escaneada) vira "".
        PDF ilegivel gera excecao, para nao ser confundido com PDF escaneado.
        """
        if b"%PDF-" not in conteudo[:1024]:
            raise ValueError("O arquivo baixado nao e um PDF")
        with pymupdf.open(stream=conteudo, filetype="pdf") as pdf:
            paginas = [page.get_text("text") for page in pdf]
        if not paginas:
            raise ValueError("PDF sem paginas")
        if any(p.strip() for p in paginas):
            return paginas

        try:
            with pdfplumber.open(io.BytesIO(conteudo)) as pdf:
                return [page.extract_text() or "" for page in pdf.pages]
        except Exception as exc:
            logger.warning("pdfplumber tambem nao extraiu texto: %s", exc)
            return paginas
