"""Índice público de edições e sessões. Não exporta textos, atas ou dados de pessoas."""
import re
import sqlite3
from contextlib import closing
from datetime import date
from conferir_portal import atomic, encode, root

PRESS = 'imprensa_oficial'
COUNCIL = 'camara_sessoes'


def validate(rows):
    urls = set()
    totals = {PRESS: 0, COUNCIL: 0}
    for row in rows:
        source = row['fonte']
        url = row['url_origem']
        date.fromisoformat(row['data_publicacao'])
        if not row['titulo'] or url in urls:
            raise ValueError('Título ausente ou URL duplicada no acervo')
        if source == PRESS:
            if not (url.startswith('https://imprensaoficial.jundiai.sp.gov.br/')
                    and url.lower().endswith('.pdf')
                    and re.fullmatch('[0-9a-fA-F]{64}', row['sha256'])
                    and row['tipo_documento'] == 'edicao_imprensa_oficial'):
                raise ValueError('Referência de edição inválida')
        elif source != COUNCIL or row['tipo_documento'] != 'sessao_plenaria' or not url.startswith(
                'https://sapl.jundiai.sp.leg.br/consultas/sessao_plenaria/'):
            raise ValueError('Referência de sessão inválida')
        urls.add(url)
        totals[source] += 1
    if not all(totals.values()):
        raise ValueError('Acervo sem edições ou sessões')
    return totals


def collect(db):
    rows = [dict(fonte=PRESS, tipo_documento='edicao_imprensa_oficial', titulo=title,
                 url_origem=url, data_publicacao=day, data_coleta=collected, sha256=digest)
            for title, url, day, collected, digest in db.execute("""
                SELECT titulo,url_origem,date(data_publicacao),date(data_coleta),hash_arquivo
                FROM documentos_brutos WHERE fonte='imprensa_oficial'
                AND tipo_documento='edicao_imprensa_oficial' AND status_processamento='processado'
                ORDER BY data_publicacao DESC,id DESC""")]
    rows.extend(dict(fonte=COUNCIL, tipo_documento='sessao_plenaria', titulo=title,
                     url_origem=url, data_publicacao=day)
                for title, url, day in db.execute("""
                    SELECT titulo,url_origem,date(data) FROM sessoes
                    WHERE completa=1 ORDER BY data DESC,id DESC"""))
    validate(rows)
    return rows


def refresh(database, preview=None):
    with closing(sqlite3.connect(database.resolve().as_uri()+'?mode=ro', uri=True)) as db:
        rows = collect(db)
    anchor = 'const archiveDocs = '
    script = anchor + encode(rows).replace('<', '\\u003c') + ';\n'
    if preview:
        html = preview.read_text(encoding='utf8')
        start = html.index(anchor)
        updated = html[:start] + script + html[html.index(';\n', start)+2:]
        atomic(preview, updated)
    atomic(root/'frontend'/'acervo.js', script)
