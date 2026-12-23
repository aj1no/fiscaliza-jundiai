"""
Coletor da Imprensa Oficial.

Usa a API publica do WordPress do site, que informa data, titulo e conteudo de cada
edicao e permite consultar qualquer periodo. O PDF e lido em memoria e descartado:
ficam o texto por pagina, o hash, o tamanho e o link oficial.
"""
import hashlib
import html
import logging
import re
from datetime import date, datetime, timedelta
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from app.database.database import SessionLocal
from app.ingestion.http import FonteBloqueada, SessaoEducada
from app.ingestion.resultado import ResultadoColeta
from app.models import models
from app.processors.documentos import salvar_paginas
from app.processors.pdf_extractor import PDFExtractor

logger = logging.getLogger(__name__)


class ImprensaOficialCollector:
    BASE_URL = "https://imprensaoficial.jundiai.sp.gov.br/"
    API_URL = BASE_URL + "wp-json/wp/v2/posts"
    FONTE = "imprensa_oficial"
    POR_PAGINA = 50
    # Na rotina diaria, revisita alguns dias para pegar edicoes que falharam ou sairam depois.
    DIAS_REVISITA = 10
    DIAS_PRIMEIRA_COLETA = 30

    def __init__(self, sessao=None):
        self.sessao = sessao or SessaoEducada()

    def _periodo_padrao(self, db):
        ultima = (
            db.query(models.DocumentoBruto.data_publicacao)
            .filter(models.DocumentoBruto.fonte == self.FONTE,
                    models.DocumentoBruto.data_publicacao.isnot(None))
            .order_by(models.DocumentoBruto.data_publicacao.desc())
            .first()
        )
        hoje = date.today()
        if ultima:
            return ultima[0].date() - timedelta(days=self.DIAS_REVISITA), hoje
        return hoje - timedelta(days=self.DIAS_PRIMEIRA_COLETA), hoje

    def _listar(self, desde, ate):
        """Edicoes do periodo, da mais antiga para a mais nova."""
        pagina = 1
        while True:
            resposta = self.sessao.get(self.API_URL, params={
                # after/before sao exclusivos na API.
                "after": f"{desde - timedelta(days=1)}T23:59:59",
                "before": f"{ate + timedelta(days=1)}T00:00:00",
                "per_page": self.POR_PAGINA,
                "page": pagina,
                "orderby": "date",
                "order": "asc",
                "_fields": "date,link,title,content",
            })
            resposta.raise_for_status()
            yield from resposta.json()
            if pagina >= int(resposta.headers.get("X-WP-TotalPages", 1)):
                return
            pagina += 1

    @staticmethod
    def _links_pdf(post):
        soup = BeautifulSoup(post["content"]["rendered"], "html.parser")
        links = [urljoin(post["link"], a["href"]) for a in soup.find_all("a", href=True)
                 if re.search(r"\.pdf($|\?)", a["href"], re.I)]
        # As edicoes antigas ainda apontam para http.
        links = [re.sub(r"^http://", "https://", link) for link in links]
        return list(dict.fromkeys(links))

    def _pdf_na_pagina(self, link):
        resposta = self.sessao.get(link)
        resposta.raise_for_status()
        return self._links_pdf({"link": link, "content": {"rendered": resposta.text}})

    def _coletar_pdf(self, db, post, pdf_url, titulo):
        """Devolve True se salvou um documento novo."""
        resposta = self.sessao.get(pdf_url, timeout=180)
        resposta.raise_for_status()
        conteudo = resposta.content
        content_hash = hashlib.sha256(conteudo).hexdigest()
        if db.query(models.DocumentoBruto.id).filter_by(hash_arquivo=content_hash).first():
            return False
        paginas = PDFExtractor.extract_pages(conteudo)
        doc = models.DocumentoBruto(
            fonte=self.FONTE,
            tipo_documento="edicao_imprensa_oficial",
            titulo=titulo[:255],
            url_origem=pdf_url,
            data_publicacao=datetime.fromisoformat(post["date"]),
            formato="PDF",
            hash_arquivo=content_hash,
            tamanho_bytes=len(conteudo),
            status_processamento="coletado",
        )
        db.add(doc)
        salvar_paginas(db, doc, paginas)
        db.commit()
        return True

    def collect(self, desde=None, ate=None) -> ResultadoColeta:
        resultado = ResultadoColeta(self.FONTE)
        db = SessionLocal()
        try:
            if desde is None:
                desde, ate = self._periodo_padrao(db)
            ate = ate or date.today()
            for post in self._listar(desde, ate):
                titulo = "Imprensa Oficial - " + html.unescape(post["title"]["rendered"]).strip()
                try:
                    links = self._links_pdf(post) or self._pdf_na_pagina(post["link"])
                    if not links:
                        resultado.falhou(f"{titulo}: nenhum PDF encontrado em {post['link']}")
                    # A mesma edicao pode ter um link quebrado e outro bom: so ha falha se nenhum serve.
                    obtidos, falhas = 0, []
                    for pdf_url in links:
                        if db.query(models.DocumentoBruto.id).filter_by(
                            fonte=self.FONTE, url_origem=pdf_url
                        ).first():
                            obtidos += 1
                            continue
                        try:
                            novo = self._coletar_pdf(db, post, pdf_url, titulo)
                        except FonteBloqueada:
                            raise
                        except Exception as exc:
                            db.rollback()
                            logger.warning("Link com falha em %s: %s", titulo, exc)
                            falhas.append(exc)
                            continue
                        obtidos += 1
                        if novo:
                            resultado.novos += 1
                            logger.info("Salvo: %s", titulo)
                    if falhas and not obtidos:
                        resultado.falhou(f"{titulo}: {falhas[0]}")
                except FonteBloqueada:
                    raise
                except Exception as exc:
                    db.rollback()
                    logger.error("Falha em %s: %s", titulo, exc)
                    resultado.falhou(f"{titulo}: {exc}")
        except FonteBloqueada as exc:
            db.rollback()
            resultado.falhou(exc, status="bloqueado")
        except Exception as exc:
            db.rollback()
            logger.exception("Erro na coleta da Imprensa Oficial")
            resultado.falhou(exc, status="erro")
        finally:
            db.close()
        return resultado
