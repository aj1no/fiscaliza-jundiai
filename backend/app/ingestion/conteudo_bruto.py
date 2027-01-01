"""Guarda e le conteudo bruto (JSON/CSV do Portal) compactado dentro do banco."""
import gzip
import os

from sqlalchemy.orm import object_session

from app.models import models

PREFIXO = "db:"


def guardar(db, content_hash: str, conteudo: bytes, extensao: str) -> str:
    """Grava na transacao atual e devolve a referencia. Nao duplica conteudo ja guardado."""
    referencia = f"{PREFIXO}{content_hash}.{extensao}"
    if db.get(models.ConteudoBruto, referencia) is None:
        db.add(models.ConteudoBruto(
            referencia=referencia,
            conteudo_gzip=gzip.compress(conteudo, mtime=0),
            tamanho_original=len(conteudo),
        ))
        db.flush()
    return referencia


def ler(db, referencia) -> bytes | None:
    """Le uma referencia "db:..." ou, para dados importados por fora, um arquivo local."""
    if not referencia:
        return None
    if referencia.startswith(PREFIXO):
        item = db.get(models.ConteudoBruto, referencia) if db is not None else None
        return gzip.decompress(item.conteudo_gzip) if item else None
    if os.path.exists(referencia):
        with open(referencia, "rb") as arquivo:
            return arquivo.read()
    return None


def ler_de(registro) -> bytes | None:
    """Le o conteudo de um DocumentoBruto ou RawPortalResponse ligado a uma sessao."""
    return ler(object_session(registro), registro.caminho_arquivo)


def remover_se_orfao(db, referencia) -> None:
    if not referencia or not referencia.startswith(PREFIXO):
        return
    db.flush()
    em_uso = (
        db.query(models.DocumentoBruto.id).filter_by(caminho_arquivo=referencia).first()
        or db.query(models.RawPortalResponse.id).filter_by(caminho_arquivo=referencia).first()
    )
    if not em_uso:
        db.query(models.ConteudoBruto).filter_by(referencia=referencia).delete()
