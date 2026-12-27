"""Cruzamento local, somente leitura. Nenhum candidato equivale a aprovação."""
import argparse
import collections
import csv
from decimal import Decimal
from functools import lru_cache
import hashlib
import io
import json
from pathlib import Path
import re
import sqlite3
import unicodedata
from urllib.parse import urlsplit

from conferir_portal import atomic, encode, root

LIB = Path(__file__).with_name('equivalencias.json')
RULES = json.loads(LIB.read_text(encoding='utf8'))
VERSION = 1
KEY = re.compile(r'(?:(?:SEI\s+)?PMJ[.\s]*)?(\d+(?:\.\d{3})?)/(\d{4})', re.I)
PROCESS = re.compile(
    r'(?<!\w)(?:PROCESSO(?:\s+ADMINISTRATIVO)?(?:\s+SEI)?|PROC\.?(?:\s+SEI)?|SEI|PMJ)'
    r'[\s.:º°ª#-]*(?:PMJ[\s.:]*)?(?:N(?:[º°o.]+|[úu]mero)?\s*[.:]?\s*)?'
    r'(\d+(?:\.\d{3})?)\s*/\s*(\d{4})(?!\d)', re.I)
CASH = re.compile(r'R\$\s*(\d{1,3}(?:\.\d{3})+|\d+),(\d\d)(?!\d)', re.I)
BOUNDARY = re.compile(r'\b(?:ATO DE AUTORIZAÇÃO|EXTRATO (?:DE|DO) (?:CONTRATO|TERMO)|'
                      r'AVISO DE LICITAÇÃO|DESPACHO DE HOMOLOGAÇÃO|ERRATA|RETIFICAÇÃO)\b', re.I)
REFERENCE = re.compile(r'(?:\bCREDENCIAMENTO\s+(?:N[º°o.]?\s*)?\d+/\d{2,4}\s*,|'
                       r'\bCONFORME CONSTA DO)\s*$', re.I)
PUBLIC = 'https://imprensaoficial.jundiai.sp.gov.br/'


def clean(s):
    plain = unicodedata.normalize('NFKD', s.upper()).encode('ascii','ignore').decode()
    return ' '.join(re.findall('[A-Z0-9]+', plain))


@lru_cache(None)
def aliases(context):
    terms = {}
    for name, variants in RULES[context].items():
        for form in [name] + variants:
            word = clean(form)
            if not word or terms.setdefault(word, name) != name:
                raise ValueError('Equivalência ambígua: ' + word)
    return re.compile(r'\b(?:' + '|'.join(map(re.escape, sorted(terms, key=len, reverse=True))) + r')\b'), terms


def normalize(s, context):
    pattern, terms = aliases(context)
    return pattern.sub(lambda m: terms[m[0]], clean(s))


def identifiers(s):
    # NE e TA só valem como rótulos de documento quando seguidas de número.
    pattern, terms = aliases('documento')
    line = clean(s)
    for match in pattern.finditer(line):
        number = re.match(r' (?:N(?:O|UMERO)? )?(\d+)(?: (20\d\d))?\b', line[match.end():])
        if number:
            yield terms[match[0]], int(number[1]), number[2]


def process_key(raw):
    match = KEY.fullmatch((raw or '').strip())
    if match and int(match[1].replace('.', '')):
        return int(match[1].replace('.', '')), match[2]


def cents(value):
    if value is None:
        return None
    n = Decimal(str(value))*100
    if not n.is_finite() or n != int(n):
        raise ValueError('Valor monetário inválido')
    return int(n)


def supplier_match(name, passage):
    if not name:
        return ''
    raw = clean(name)
    canonical = normalize(raw, 'fornecedor')
    core = re.sub(r'\b(?:LIMITADA|SOCIEDADE ANONIMA|MICROEMPRESA|EMPRESA DE PEQUENO PORTE)\b','',canonical)
    if len(core.strip()) < 5:
        return ''
    if ' '+raw+' ' in ' '+clean(passage)+' ':
        return 'literal'
    if ' '+canonical+' ' in ' '+normalize(passage,'fornecedor')+' ':
        return 'equivalencia'
    return ''


def excerpts(text, key):
    # Uma página pode conter vários atos. Nunca atravessar a próxima identificação.
    matches = [m for m in PROCESS.finditer(text)
               if not REFERENCE.search(text[max(0,m.start()-75):m.start()])]
    for i, match in enumerate(matches):
        if (int(match[1].replace('.', '')), match[2]) != key:
            continue
        end = min(len(text), match.end()+1800, matches[i+1].start() if i+1<len(matches) else len(text))
        boundary = BOUNDARY.search(text, match.end(), end)
        end = boundary.start() if boundary else end
        yield match.start(), text[match.start():end]


def search(db, key):
    number, year = key
    forms = {str(number).zfill(i) for i in range(1,10)}
    if number >= 1000:
        forms.update(format(number,',').replace(',','.').zfill(i) for i in range(1,11))
    phrase = '('+' OR '.join('"'+x+'"' for x in sorted(forms))+') AND "'+year+'"'
    sql = """SELECT d.titulo,d.url_origem,d.data_publicacao,d.hash_arquivo,p.pagina,p.texto
        FROM documento_paginas_fts f JOIN documento_paginas p ON p.id=f.rowid
        JOIN documentos_brutos d ON d.id=p.documento_id
        WHERE documento_paginas_fts MATCH ? AND d.fonte='imprensa_oficial'
        AND d.status_processamento='processado' ORDER BY d.data_publicacao DESC,p.pagina,d.id"""
    for title,url,date,digest,page,text in db.execute(sql,(phrase,)):
        for pos, passage in excerpts(text,key):
            yield dict(title=title,url=url,date=(date or '')[:10],sha256=digest,page=page,
                       offset=pos, passage=passage)


def compare(contract, hit):
    passage = hit['passage']
    values = {int(m[1].replace('.',''))*100 + int(m[2]) for m in CASH.finditer(passage)}
    amount = cents(contract['valor_original'])
    same = bool(amount and amount>0 and amount in values)
    name = supplier_match(contract['nome'],passage)
    ids = list(identifiers(passage))
    exact = ('CONTRATO',contract['numero'],str(contract['ano'])) in ids
    other = any(k=='CONTRATO' and (n!=contract['numero'] or (y and y!=str(contract['ano']))) for k,n,y in ids)
    return dict(same=same,name=name,contract=exact,conflict=other,
                note=any(k=='EMPENHO' for k,_,_ in ids),
                aditivo=any(k=='ADITIVO' for k,_,_ in ids))


def candidate(flags):
    return bool(flags['name'] and flags['same'] and not flags['conflict'])


def run(db):
    count = collections.Counter()
    editions,pages,first,last = db.execute("""SELECT count(*),sum(paginas),min(data_publicacao),max(data_publicacao)
        FROM documentos_brutos WHERE fonte='imprensa_oficial' AND status_processamento='processado'""").fetchone()
    if not editions or not last:
        raise ValueError('Acervo da Imprensa indisponível')
    contracts = db.execute("""SELECT c.id,c.ano,c.tipo,c.numero,c.processo_sei,c.valor_original,c.url_origem,
        f.nome FROM contratos c LEFT JOIN fornecedores f ON f.id=c.fornecedor_id
        ORDER BY c.ano DESC,c.numero,c.tipo""").fetchall()
    if not contracts:
        raise ValueError('Nenhum contrato disponível')
    # Reutilizar páginas quando vários contratos usam o mesmo processo.
    @lru_cache(maxsize=256)
    def find(key):
        return list(search(db,key))
    results=[]
    shared=collections.defaultdict(set)
    for c in contracts:
        count['contracts']+=1
        key=process_key(c['processo_sei'])
        if key:
            count['keys']+=1
        hits=find(key) if key else []
        matches=[(hit,compare(c,hit)) for hit in hits]
        if matches:
            count['process']+=1
        if any(flags['same'] for _,flags in matches):
            count['amount']+=1
        best=[(hit,flags) for hit,flags in matches if candidate(flags)]
        if best:
            count['triple']+=1
            count['literal' if any(f['name']=='literal' for _,f in best) else 'alias']+=1
        for hit,flags in best:
            shared[(hit['url'],hit['page'],hit['offset'])].add(c['id'])
        results.append((c,key,matches))
    public={}
    eligible=set()
    audit=[]
    for c,key,matches in results:
        for hit,flags in matches or [(None,{})]:
            if not hit:
                state='sem_processo_no_cadastro' if not key else 'nao_localizado'
            elif not candidate(flags):
                state='revisar'
            elif len(shared[(hit['url'],hit['page'],hit['offset'])])>1:
                state='trecho_compartilhado'
            else:
                state='candidato'
                eligible.add(c['id'])
            audit.append([c['id'],c['processo_sei'],cents(c['valor_original']),state,flags.get('same'),
                          flags.get('name'),flags.get('contract'),flags.get('conflict'),flags.get('note'),
                          flags.get('aditivo'),*([hit[x] for x in ['title','page','offset','url','sha256']] if hit else [None]*5),
                          c['url_origem']])
            if state!='candidato' or c['ano'] not in (2025,2026):
                continue
            if not (hit['url'] or '').startswith(PUBLIC) or urlsplit(hit['url']).hostname!='imprensaoficial.jundiai.sp.gov.br':
                continue
            record=public.setdefault(c['id'],dict(process=c['processo_sei'],original=cents(c['valor_original']),refs=[]))
            ref={k:hit[k] for k in ('title','page','url','date')}
            ref['alias']=flags['name']=='equivalencia'
            if ref not in record['refs']:
                record['refs'].append(ref)
    count['preview']=len(public)
    count['candidates']=len(eligible)
    metadata=dict(version=VERSION,dictionary=RULES['versao'],dictionaryHash=hashlib.sha256(LIB.read_bytes()).hexdigest(),
                  editions=editions,pages=pages,first=first[:10],last=last[:10],counts=dict(count))
    return dict(metadata=metadata,contracts=public),audit


def write_audit(folder,report,rows):
    folder.mkdir(parents=True,exist_ok=True)
    buffer=io.StringIO()
    writer=csv.writer(buffer,delimiter=';')
    writer.writerow(['contrato','processo','original_centavos','situacao','valor_no_trecho','fornecedor',
                     'numero_contrato','outro_contrato','mencao_empenho','mencao_aditivo',
                     'edicao','pagina','posicao_texto','pdf','sha256_pdf','portal'])
    for row in rows:
        writer.writerow(["'"+v if isinstance(v,str) and v.lstrip().startswith(('=','+','-','@')) else v for v in row])
    atomic(folder/'candidatos.csv','\ufeff'+buffer.getvalue())
    atomic(folder/'resumo.json',encode(report['metadata']))


def build(database,folder,frontend=False,preview=None):
    db=sqlite3.connect(database.resolve().as_uri()+'?mode=ro',uri=True)
    try:
        db.row_factory=sqlite3.Row
        db.execute('PRAGMA query_only=ON')
        db.execute('BEGIN')
        report,rows=run(db)
    finally:
        db.close()
    write_audit(folder,report,rows)
    script='const pressMatches = '+encode(report)+';\n'
    if preview:
        h=preview.read_text(encoding='utf8')
        a=h.index('<script>const pressMatches = ')+8
        h=h[:a]+script+h[h.index('</script>',a):]
    if frontend:
        atomic(root/'frontend/imprensa.js',script)
    if preview:
        atomic(preview,h)
    return report['metadata']


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('banco',type=Path)
    parser.add_argument('saida',type=Path)
    parser.add_argument('--frontend',action='store_true')
    parser.add_argument('--previa',type=Path)
    args=parser.parse_args()
    print(encode(build(args.banco,args.saida,args.frontend,args.previa)))
