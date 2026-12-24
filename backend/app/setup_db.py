"""Cria as tabelas e registra a versao do schema."""
import json
from datetime import date
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.analytics import contratos
from app.analytics.entity_extractor import seed_reference_data
from app.database.database import engine as engine_padrao
from app.models import models

SCHEMA_VERSAO = 3
ARQUIVO_MANDATOS = Path(__file__).parent / "dados" / "mandatos.json"


def _sincronizar_mandatos(db) -> None:
    """O arquivo do repositorio e a fonte da verdade; a tabela e so uma copia."""
    db.query(models.Mandato).delete()
    for item in json.loads(ARQUIVO_MANDATOS.read_text(encoding="utf-8")):
        db.add(models.Mandato(
            inicio=date.fromisoformat(item["inicio"]),
            fim=date.fromisoformat(item["fim"]),
            prefeito=item["prefeito"],
            legislatura=item["legislatura"],
        ))


def _migrar_1_para_2(db) -> None:
    """Contratos saem de "despesas", onde se repetiam por empenho, e ganham tabelas proprias."""
    de_contrato = db.query(models.DocumentoBruto.id).filter_by(tipo_documento="contrato")
    db.query(models.Despesa).filter(
        models.Despesa.fonte_documento_id.in_(de_contrato)
    ).delete(synchronize_session=False)
    db.query(models.SchemaVersao).update({"versao": 2})
    contratos.reconstruir(db)


def _migrar_2_para_3(db) -> None:
    """A lista fixa de vereadores e as mencoes por nome dao lugar aos dados oficiais da Camara."""
    db.execute(text("DROP TABLE IF EXISTS atuacoes_vereadores"))
    db.execute(text("DROP TABLE vereadores"))
    models.Vereador.__table__.create(db.connection())
    db.query(models.SchemaVersao).update({"versao": 3})
    db.commit()


MIGRACOES = {1: _migrar_1_para_2, 2: _migrar_2_para_3}


def init_db(engine=None) -> None:
    engine = engine or engine_padrao
    models.Base.metadata.create_all(bind=engine)
    with Session(engine) as db:
        atual = db.query(models.SchemaVersao).first()
        if atual is None:
            db.add(models.SchemaVersao(versao=SCHEMA_VERSAO))
            db.commit()
        while atual and atual.versao in MIGRACOES:
            MIGRACOES[atual.versao](db)
            atual = db.query(models.SchemaVersao).first()
        if atual and atual.versao != SCHEMA_VERSAO:
            raise RuntimeError(
                f"O banco esta na versao {atual.versao} do schema e o codigo espera a {SCHEMA_VERSAO}. "
                "E preciso migrar o banco antes de continuar."
            )
        _sincronizar_mandatos(db)
        seed_reference_data(db)
        db.commit()


if __name__ == "__main__":
    init_db()
