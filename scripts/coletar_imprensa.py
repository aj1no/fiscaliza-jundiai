"""Executado com o Python do coletor local, antes de recriar o índice público."""
import os
from pathlib import Path
import sys


def collect(database):
    backend = database.parent.parent
    if not database.is_file() or not (backend/'app/collectors/imprensa_oficial.py').is_file():
        raise FileNotFoundError('Coletor ou banco ausente')
    os.environ['DATABASE_URL'] = 'sqlite:///' + database.as_posix()
    sys.path.insert(0, str(backend))
    from app.collectors.imprensa_oficial import ImprensaOficialCollector
    from app.database.database import SessionLocal
    from app.models.models import DocumentoBruto
    from app.processors.documentos import processar_documento

    result = ImprensaOficialCollector().collect()
    if result.status != 'sucesso':
        raise RuntimeError(result.erros)
    with SessionLocal() as db:
        docs = db.query(DocumentoBruto).filter_by(fonte='imprensa_oficial')
        pending = docs.filter(DocumentoBruto.status_processamento != 'processado').all()
        for doc in pending:
            processar_documento(db, doc)
        db.commit()
        latest = docs.order_by(DocumentoBruto.data_publicacao.desc()).first()
        if not latest:
            raise ValueError('Imprensa sem edições')
        print('Novas:', result.novos, 'Processadas:', len(pending), 'Última:', latest.titulo, latest.data_publicacao)


if __name__ == '__main__':
    collect(Path(sys.argv[1]).resolve())
