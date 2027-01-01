"""Dados públicos para a busca e a leitura dos documentos no painel."""
import gzip
import json
import zlib

from sqlalchemy import and_

from app.models import models


# Somente campos legíveis do registro. Não enviar o arquivo bruto ou dados da folha.
CAMPOS = {
    "contrato": ("objeto", "fornecedor", "secretaria", "numero_contrato", "numero_empenho", "valor_atual_contrato"),
    "licitacao": ("objeto", "modalidade", "numero_licitacao"),
    "despesa_secretaria": ("secretaria", "valor_pago", "valor_empenhado", "valor_liquidado"),
    "receita_classificacao": ("descricao", "valor_arrecadado", "valor_orcado"),
}


def _detalhes(tipo, conteudo):
    if not conteudo or tipo not in CAMPOS:
        return {}
    try:
        registro = json.loads(gzip.decompress(conteudo))
    except (ValueError, OSError, EOFError, zlib.error):
        return {}
    campos = registro.get("normalizado") if isinstance(registro, dict) else None
    if not isinstance(campos, dict):
        return {}
    return {k: campos[k] for k in CAMPOS[tipo] if isinstance(campos.get(k), (str, int, float))}


def listar_catalogo(db, apos, limite):
    """Percorre por chave estável, inclusive quando a data de publicação é nula."""
    d = models.DocumentoBruto
    c = models.ConteudoBruto
    lote = (
        db.query(d.id, d.fonte, d.tipo_documento, d.titulo, d.ano_referencia,
                 d.data_publicacao, d.data_coleta, d.status_processamento, d.url_origem,
                 c.conteudo_gzip)
        .outerjoin(c, and_(c.referencia == d.caminho_arquivo, d.tipo_documento.in_(CAMPOS)))
        .filter(d.id > apos)
        .order_by(d.id)
        .limit(limite + 1)
        .all()
    )
    itens = []
    for linha in lote[:limite]:
        item = linha._asdict()
        item.update(_detalhes(item["tipo_documento"], item.pop("conteudo_gzip")))
        itens.append(item)
    return {"itens": itens, "proximo": itens[-1]["id"] if len(lote) > limite else None}
