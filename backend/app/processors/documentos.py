"""Tratamento de documentos: texto por pagina, tema, entidades e busca."""
import csv
import io
import json
import logging
import re
from datetime import date, datetime

from bs4 import BeautifulSoup
from sqlalchemy import text

from app.analytics.entity_extractor import extract_entities_for_document
from app.ingestion import conteudo_bruto
from app.models import models
from app.processors.text_classifier import TextClassifier

logger = logging.getLogger(__name__)

# A folha de pagamento ja vira linhas em servidores_remuneracao; indexar o CSV
# inteiro como texto so repetiria milhares de linhas por mes.
TIPOS_SEM_TEXTO = {"remuneracao_servidores"}


def extrair_texto_html(html: str) -> str:
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "nav", "footer", "header"]):
        tag.decompose()
    return soup.get_text(" ", strip=True)


def extrair_texto_csv(conteudo: bytes) -> str:
    texto = conteudo.decode("utf-8-sig", errors="ignore")
    try:
        dialect = csv.Sniffer().sniff(texto[:4096], delimiters=";,")
        reader = csv.DictReader(io.StringIO(texto), dialect=dialect)
    except csv.Error:
        reader = csv.DictReader(io.StringIO(texto), delimiter=";")
    return " ".join(
        f"{key}: {value}" for row in reader for key, value in row.items() if value not in (None, "")
    )


def extract_text_from_json(data: dict) -> str:
    ignored_keys = {
        "id",
        "hash",
        "hash_arquivo",
        "hash_texto",
        "metadata",
        "metadados",
        "conteudo_hash",
        "checksum",
    }
    preferred_sections = ("normalizado", "registro_bruto", "rastreabilidade")
    parts = []

    def walk(value, parent_key=None):
        key = str(parent_key or "").lower()
        if key in ignored_keys:
            return

        if isinstance(value, dict):
            for child_key, child_value in value.items():
                walk(child_value, child_key)
            return

        if isinstance(value, list):
            for item in value:
                walk(item, parent_key)
            return

        if value is None or isinstance(value, bool):
            return

        if isinstance(value, (int, float)):
            if key and key not in ignored_keys:
                parts.append(f"{parent_key}: {value}")
            return

        text = str(value).replace("\x00", "").strip()
        if not text:
            return

        if key:
            parts.append(f"{parent_key}: {text}")
        else:
            parts.append(text)

    if isinstance(data, dict):
        for section in preferred_sections:
            if section in data:
                walk(data[section], section)

        for key, value in data.items():
            if key not in preferred_sections:
                walk(value, key)

    return re.sub(r"\s+", " ", " ".join(parts)).strip()

def _limpar(texto: str) -> str:
    return re.sub(r"\s+", " ", (texto or "").replace("\x00", "")).strip()


def salvar_paginas(db, doc, paginas) -> None:
    """Substitui o texto do documento. Paginas vazias nao ocupam linha."""
    db.flush()
    db.query(models.DocumentoPagina).filter_by(documento_id=doc.id).delete()
    limpas = [_limpar(p) for p in paginas]
    for numero, texto in enumerate(limpas, 1):
        if texto:
            db.add(models.DocumentoPagina(documento_id=doc.id, pagina=numero, texto=texto))
    doc.paginas = len(limpas)
    doc.tem_texto = any(limpas)
    db.flush()


def texto_completo(db, documento_id) -> str:
    paginas = (
        db.query(models.DocumentoPagina.texto)
        .filter_by(documento_id=documento_id)
        .order_by(models.DocumentoPagina.pagina)
    )
    return " ".join(p.texto for p in paginas)


def processar_documento(db, doc) -> None:
    """Extrai texto (se vier do Portal), classifica o tema e extrai entidades."""
    if doc.caminho_arquivo and doc.tipo_documento not in TIPOS_SEM_TEXTO:
        conteudo = conteudo_bruto.ler_de(doc)
        if conteudo is None:
            raise ValueError(f"Conteudo bruto nao encontrado: {doc.caminho_arquivo}")
        formato = (doc.formato or "").lower()
        if formato == "json":
            dados = json.loads(conteudo.decode("utf-8", errors="ignore"))
            if not isinstance(dados, dict):
                raise ValueError("JSON bruto nao e um objeto")
            texto = extract_text_from_json(dados)
        elif formato == "csv":
            texto = extrair_texto_csv(conteudo)
        else:
            raise ValueError(f"Formato nao suportado para processamento: {doc.formato}")
        salvar_paginas(db, doc, [texto])

    texto = texto_completo(db, doc.id)
    processado = db.query(models.DocumentoProcessado).filter_by(documento_bruto_id=doc.id).first()
    if processado is None:
        processado = models.DocumentoProcessado(documento_bruto_id=doc.id)
        db.add(processado)
    processado.tema_principal = TextClassifier().classify(texto)
    processado.confianca = 0.8 if texto else None
    processado.status = "processado"
    db.flush()

    extract_entities_for_document(db, processado, texto)

    doc.status_processamento = "processado"
    doc.erro_processamento = None
    doc.atualizado_em = datetime.utcnow()
    db.commit()


def processar_pendentes(db) -> dict:
    """Trata tudo o que ainda nao foi tratado, incluindo o que falhou antes."""
    ids = [
        row.id for row in db.query(models.DocumentoBruto.id)
        .filter(models.DocumentoBruto.status_processamento != "processado")
        .order_by(models.DocumentoBruto.id)
    ]
    stats = {"processados": 0, "erros": []}
    for doc_id in ids:
        try:
            processar_documento(db, db.get(models.DocumentoBruto, doc_id))
            stats["processados"] += 1
        except Exception as exc:
            db.rollback()
            logger.error("Erro ao processar documento %s: %s", doc_id, exc)
            doc = db.get(models.DocumentoBruto, doc_id)
            doc.status_processamento = "erro"
            doc.erro_processamento = str(exc)[:2000]
            db.commit()
            stats["erros"].append(f"documento {doc_id}: {exc}"[:500])
        db.expunge_all()
    return stats


def _consulta_fts(termo: str) -> str:
    """Palavras soltas exigem todas; trecho entre aspas exige a frase exata."""
    partes = re.findall(r'"([^"]+)"|(\S+)', termo.replace("\x00", ""))
    tokens = [frase or palavra.replace('"', "") for frase, palavra in partes]
    return " ".join(f'"{t}"' for t in tokens if re.search(r"\w", t))


def buscar(db, termo: str, *, limite=20, fonte=None, mandato=None, desde: date = None, ate: date = None) -> list[dict]:
    """Busca por pagina, com o trecho destacado entre [ e ]. Ignora acentos e maiusculas."""
    consulta = _consulta_fts(termo)
    if not consulta:
        return []
    filtros, params = "", {"q": consulta, "limite": limite}
    if fonte:
        filtros += " AND d.fonte = :fonte"
        params["fonte"] = fonte
    if mandato:
        filtros += " AND d.mandato = :mandato"
        params["mandato"] = mandato
    if desde:
        filtros += " AND coalesce(date(d.data_publicacao), d.ano_referencia || '-01-01') >= :desde"
        params["desde"] = desde.isoformat()
    if ate:
        filtros += " AND coalesce(date(d.data_publicacao), d.ano_referencia || '-01-01') <= :ate"
        params["ate"] = ate.isoformat()
    linhas = db.execute(text(f"""
        SELECT d.id AS documento_id, d.titulo, d.fonte, date(d.data_publicacao) AS data,
               d.ano_referencia AS ano,
               d.url_origem AS url, d.mandato, p.pagina,
               snippet(documento_paginas_fts, 0, '[', ']', '...', 32) AS trecho
        FROM documento_paginas_fts
        JOIN documento_paginas p ON p.id = documento_paginas_fts.rowid
        JOIN vw_documentos_mandato d ON d.id = p.documento_id
        WHERE documento_paginas_fts MATCH :q {filtros}
        ORDER BY bm25(documento_paginas_fts)
        LIMIT :limite
    """), params)
    return [dict(linha._mapping) for linha in linhas]
