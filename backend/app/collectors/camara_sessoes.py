import hashlib
import logging
import re
from datetime import date, datetime
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from app.database.database import SessionLocal
from app.ingestion.http import FonteBloqueada, SessaoEducada
from app.ingestion.resultado import ResultadoColeta
from app.models import models
from app.processors.documentos import extrair_texto_html, salvar_paginas

logger = logging.getLogger(__name__)


class CamaraSessoesCollector:
    LIST_URL = "https://sapl.jundiai.sp.leg.br/consultas/sessao_plenaria/sessao_plenaria_index_html?iframe=1"
    FONTE = "camara_sessoes"
    # Limite da rotina diaria; a carga historica percorre as paginas ate a data pedida.
    MAX_SESSIONS = 10
    MONTHS_PT = {
        "janeiro": 1,
        "fevereiro": 2,
        "março": 3,
        "marco": 3,
        "abril": 4,
        "maio": 5,
        "junho": 6,
        "julho": 7,
        "agosto": 8,
        "setembro": 9,
        "outubro": 10,
        "novembro": 11,
        "dezembro": 12,
    }

    def __init__(self, sessao=None):
        self.sessao = sessao or SessaoEducada()

    def _parse_publication_date(self, text):
        match = re.search(r"(\d{1,2})\s+de\s+([a-zç]+)\s+de\s+(\d{4})", text, re.I)
        if not match:
            return None

        day, month_name, year = match.groups()
        month = self.MONTHS_PT.get(month_name.lower())
        if not month:
            return None

        return datetime(int(year), month, int(day))

    def _clean_text(self, text):
        return re.sub(r"\s+", " ", text or "").strip()

    def _extract_sessions(self, html):
        soup = BeautifulSoup(html, "html.parser")
        sessions = []

        for item in soup.select("li.list-group-item"):
            title_tag = item.select_one("p.card-title")
            if not title_tag:
                continue

            link_tag = title_tag.find_parent("a")
            if not link_tag or not link_tag.get("href"):
                logger.info("Sessão sem página oficial detalhada ignorada: %s", self._clean_text(title_tag.get_text()))
                continue

            title = self._clean_text(title_tag.get_text()).title()
            detail_url = urljoin(self.LIST_URL, link_tag["href"])
            item_text = self._clean_text(item.get_text(" ", strip=True))
            publication_date = self._parse_publication_date(item_text)

            sessions.append({
                "title": title,
                "url": detail_url,
                "date": publication_date,
                "fallback_content": item_text,
            })

        return sessions

    def _tem_lista(self, html):
        return bool(BeautifulSoup(html, "html.parser").select_one("li.list-group-item p.card-title"))

    def _next_page_url(self, html):
        soup = BeautifulSoup(html, "html.parser")
        for link in soup.select("ul.pagination a.page-link"):
            label = self._clean_text(link.get_text())
            if label in {">>", "Próxima", "Proxima"} and link.get("href"):
                return urljoin(self.LIST_URL, link["href"])
        return None

    def _listar(self, desde, ate):
        """Sessoes da mais nova para a mais antiga, como o site lista."""
        page_url, visitadas, vistas = self.LIST_URL, set(), set()
        while page_url and page_url not in visitadas:
            visitadas.add(page_url)
            resposta = self.sessao.get(page_url)
            resposta.raise_for_status()
            if page_url == self.LIST_URL and not self._tem_lista(resposta.text):
                raise RuntimeError("o site respondeu, mas a página não trouxe nenhuma sessão; "
                                   "o formato pode ter mudado")
            sessoes = [s for s in self._extract_sessions(resposta.text) if s["url"] not in vistas]
            for sessao in sessoes:
                vistas.add(sessao["url"])
                dia = sessao["date"].date() if sessao["date"] else None
                if desde is None:
                    yield sessao
                    if len(vistas) >= self.MAX_SESSIONS:
                        return
                elif dia and desde <= dia <= ate:
                    yield sessao
            datas = [s["date"].date() for s in sessoes if s["date"]]
            if desde and datas and max(datas) < desde:
                return
            page_url = self._next_page_url(resposta.text)

    def collect(self, desde=None, ate=None) -> ResultadoColeta:
        resultado = ResultadoColeta(self.FONTE)
        db = SessionLocal()
        try:
            for sessao in self._listar(desde, ate or date.today()):
                titulo, url = sessao["title"], sessao["url"]
                if db.query(models.DocumentoBruto.id).filter_by(fonte=self.FONTE, url_origem=url).first():
                    continue
                try:
                    resposta = self.sessao.get(url)
                    resposta.raise_for_status()
                    content_hash = hashlib.sha256(resposta.content).hexdigest()
                    if db.query(models.DocumentoBruto.id).filter_by(hash_arquivo=content_hash).first():
                        continue
                    doc = models.DocumentoBruto(
                        fonte=self.FONTE,
                        tipo_documento="sessao_plenaria",
                        titulo=titulo[:255],
                        url_origem=url,
                        data_publicacao=sessao["date"],
                        formato="html",
                        hash_arquivo=content_hash,
                        tamanho_bytes=len(resposta.content),
                        status_processamento="coletado",
                    )
                    db.add(doc)
                    salvar_paginas(db, doc, [extrair_texto_html(resposta.text)])
                    db.commit()
                    resultado.novos += 1
                except FonteBloqueada:
                    raise
                except Exception as exc:
                    # Nada e salvo: a proxima rodada tenta de novo.
                    db.rollback()
                    logger.error("Falha na sessao %s: %s", titulo, exc)
                    resultado.falhou(f"{titulo}: {exc}")
        except FonteBloqueada as exc:
            db.rollback()
            resultado.falhou(exc, status="bloqueado")
        except Exception as exc:
            db.rollback()
            logger.exception("Erro na coleta das sessoes da Camara")
            resultado.falhou(exc, status="erro")
        finally:
            db.close()
        return resultado
