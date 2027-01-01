"""Sugestões privadas de grafias de órgãos, sem escrita no acervo ou na biblioteca."""
import argparse
from datetime import datetime
import json
import hashlib
from pathlib import Path
import re
import sqlite3

from conferir_portal import atomic, encode
from referencias_revisao import additions
from cruzar_imprensa import LIB, PUBLIC, RULES, aliases, clean, normalize


def patterns(label):
    # Expandir apenas prefixos já aprovados. Preservar a denominação do órgão.
    if clean(label) in aliases('orgao')[1]:
        return
    tokens = re.findall(r'[^\W\d_]+\.?', label.upper())
    prefix = normalize(' '.join(tokens[:2]), 'orgao')
    if prefix == 'SECRETARIA MUNICIPAL':
        words = prefix.split() + tokens[2:]
    elif clean(label).startswith(('UNIDADE DE GESTAO ', 'UNIDADE GESTAO ')):
        words = tokens
    else:
        return
    if not any(w.endswith('.') and len(w) >= 4 for w in words):
        return
    query = ' + '.join('"'+clean(w)+'"'+('*' if w.endswith('.') else '') for w in words)
    return '"'+clean(label)+'"', query, words


def pages(db, query):
    sql = """SELECT snippet(documento_paginas_fts,0,char(1),char(2),' ',24),
        d.titulo,d.url_origem,d.hash_arquivo,p.pagina
        FROM documento_paginas_fts JOIN documento_paginas p ON p.id=documento_paginas_fts.rowid
        JOIN documentos_brutos d ON d.id=p.documento_id
        WHERE documento_paginas_fts MATCH ? AND d.fonte='imprensa_oficial'
        AND d.status_processamento='processado'"""
    for snippet,title,url,digest,page in db.execute(sql,(query,)):
        if not (url or '').startswith(PUBLIC) or not page or page < 1:
            continue
        for match in re.finditer('\x01([^\x02]+)\x02', snippet):
            phrase = match[1]
            if 'LTDA' in query and re.match(r'[\s.,/-]*(?:M\.?E|E\.?P\.?P|EIRELI)\b', snippet[match.end():], re.I):
                continue
            if re.fullmatch(r'[\w\s.,-]+', phrase):
                yield dict(text=' '.join(phrase.split()), title=title, url=url, sha256=digest, page=page)


def expanded(words, phrase):
    if phrase.upper().startswith('SECRETÁRIA '):
        return False
    actual = clean(phrase).split()
    if len(words) != len(actual) or re.search(r'\w\.', phrase):
        return False
    for w, token in zip(words, actual):
        if w.endswith('.'):
            if not token.startswith(clean(w)) or len(token) < len(clean(w))+2:
                return False
        elif clean(w) != token:
            return False
    return True


def collect(db):
    items = []
    for label, in db.execute('SELECT DISTINCT secretaria FROM despesas WHERE secretaria IS NOT NULL ORDER BY secretaria'):
        spec = patterns(label)
        if not spec:
            continue
        short, long, words = spec
        source = next((ref for ref in pages(db, short) if clean(ref['text']) == clean(label)), None)
        if not source:
            continue
        options = {}
        for ref in pages(db, long):
            if expanded(words, ref['text']):
                options.setdefault(clean(ref['text']), ref)
        for target, ref in options.items():
            if normalize(label, 'orgao') == normalize(target, 'orgao'):
                continue
            key = hashlib.sha256(('orgao|'+clean(label)+'|'+target).encode()).hexdigest()
            items.append(dict(id=key, group='Órgãos', domain='orgao', target=target,
                              label=label, short=source, full=ref, ambiguous=len(options)>1))
    return sorted(items, key=lambda item: (item['label'], item['id']))


def build_queue(database, folder):
    db = sqlite3.connect(database.resolve().as_uri()+'?mode=ro', uri=True)
    try:
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA query_only=ON')
        db.execute('BEGIN')
        items = collect(db) + additions(db, pages)
    finally:
        db.close()
    audit = folder.parent.parent/'tce'/'auditoria.json'
    if audit.is_file():
        refs = {}
        for record in json.loads(audit.read_text(encoding='utf8'))['records']:
            if record.get('cnpj'):
                refs[record['portal']] = record
        for item in items:
            if item['domain']=='fornecedor':
                item['check'] = refs.get(item['short']['url'])
    data = encode(dict(hasAudit=audit.with_suffix('.html').is_file(),
                       created=datetime.now().astimezone().isoformat(timespec='seconds'),
                       version=RULES['versao'], dictionaryHash=hashlib.sha256(LIB.read_bytes()).hexdigest(),
                       items=items))
    template = Path(__file__).with_suffix('.html').read_text(encoding='utf8')
    folder.mkdir(parents=True, exist_ok=True)
    atomic(folder/'fila.json', data)
    atomic(folder/'fila.html', template.replace('/*DATA*/', data))
    return len(items)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('banco', type=Path)
    parser.add_argument('pasta', type=Path)
    args = parser.parse_args()
    print(build_queue(args.banco, args.pasta))
