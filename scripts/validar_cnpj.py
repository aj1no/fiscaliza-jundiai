"""Validação local do dígito e conciliação de empenhos. Não consulta a situação cadastral."""
from collections import Counter, defaultdict
from datetime import datetime
import hashlib
import re
import sqlite3
import sys
from pathlib import Path

from coletar_tce import CACHE, BASE, validate, money, summarize
from conferir_portal import atomic, encode, root
from cruzar_imprensa import cents, clean, normalize, search, process_key, compare, candidate, PUBLIC

CITY = 'PREFEITURA MUNICIPAL DE JUNDIAI'
PRINTED = re.compile(r'\bCNPJ[\s.:(-]*(?:N[º°o.]?\s*)?([A-Z0-9]{2}\.?[A-Z0-9]{3}\.?[A-Z0-9]{3}/?[A-Z0-9]{4}-?[0-9]{2})\b',re.I)


def adjacent(text,name,code):
    marks = list(PRINTED.finditer(text))
    if len(marks)!=1 or cnpj(marks[0][1])!=code or not name:
        return False
    before = normalize(text[:marks[0].start()], 'fornecedor')
    return (' '+before).endswith(' '+normalize(name,'fornecedor'))


def corroborate(db, records):
    evidence = {}
    for item in records:
        code = item.get('cnpj')
        if not code:
            continue
        ident = item['contract']
        if ident not in evidence:
            evidence[ident] = None
            contract = db.execute("""SELECT c.*,f.nome FROM contratos c JOIN fornecedores f
                ON f.id=c.fornecedor_id WHERE c.id=?""",(ident,)).fetchone()
            key = process_key(contract['processo_sei'])
            if not key:
                continue
            for hit in search(db,key):
                if ((hit['url'] or '').startswith(PUBLIC) and candidate(compare(contract,hit))
                        and adjacent(hit['passage'],contract['nome'],code)):
                    evidence[ident] = {k:hit[k] for k in ['title','page','url','offset','sha256']}
                    break
        if evidence[ident]:
            item['press'] = evidence[ident]


def cnpj(raw):
    text = str(raw or '').strip()
    if not re.fullmatch(r'(?:[A-Za-z0-9]{12}|[A-Za-z0-9]{2}\.[A-Za-z0-9]{3}\.[A-Za-z0-9]{3}/[A-Za-z0-9]{4}-)[0-9]{2}', text):
        return None
    code = re.sub(r'[./-]', '', text.upper())
    if len(set(code))==1 or code[:12]=='0'*12:
        return None
    for n in (12,13):
        mod = sum((ord(c)-48)*(2+i%8) for i,c in enumerate(reversed(code[:n]))) % 11
        if int(code[n]) != (0 if mod<2 else 11-mod):
            return None
    return code


def match(row, emp):
    raw = row['id_fornecedor']
    if not raw.startswith('CNPJ - '):
        return 'sem_cnpj',None
    code = cnpj(raw.split(' - ')[-1])
    if not code:
        return 'digitos_invalidos',None
    if not emp['nome'] or normalize(row['nm_fornecedor'] or '', 'fornecedor')!=normalize(emp['nome'],'fornecedor'):
        return 'nome_divergente',None
    if money(row['vl_despesa'])!=cents(emp['valor']) or emp['data']!=datetime.strptime(row['dt_emissao_despesa'],'%d/%m/%Y').date().isoformat():
        return 'valor_ou_data_divergente',None
    return 'coincidente',code


def audit(db, year, months, folder=CACHE):
    monthly = []
    index = defaultdict(list)
    totals = Counter()
    for month in months:
        raw = (folder/f'{year}-{month:02}.json').read_bytes()
        rows = validate(raw,year,month)
        url = f'{BASE}{year}/{month}'
        sums,counts = summarize(rows)
        for pos,row in enumerate(rows,1):
            org = clean(row['orgao'])
            if org==CITY and row['evento']=='Empenhado':
                index[row['nr_empenho']].append((row,url,pos))
            if row['id_fornecedor'].startswith('CNPJ - '):
                totals['linhas_cnpj']+=1
                totals['digitos_validos']+=int(bool(cnpj(row['id_fornecedor'].split(' - ')[-1])))
        monthly.append(dict(month=month,url=url,sha256=hashlib.sha256(raw).hexdigest(),
                            rows=len(rows),paid=dict(sums),counts=dict(counts)))
    records = []
    sql = """SELECT e.numero,e.ano,e.valor,e.data,c.id,c.url_origem,f.nome
        FROM empenhos e JOIN contratos c ON c.id=e.contrato_id
        LEFT JOIN fornecedores f ON f.id=c.fornecedor_id WHERE e.ano=? ORDER BY e.numero"""
    for emp in db.execute(sql,(year,)):
        if not emp['data'] or int(emp['data'][5:7]) not in months:
            continue
        key = f"{emp['numero']}-{year}"
        hits = index.get(key,[])
        item = dict(contract=emp['id'],portal=emp['url_origem'],empenho=key)
        if len(hits)==1:
            row,url,pos = hits[0]
            status,code = match(row,emp)
            item.update(tce=url,row=pos,cnpj=code)
        else:
            status = 'ambiguo' if hits else 'nao_localizado'
        item['status']=status
        records.append(item)
    by_contract = defaultdict(set)
    for item in records:
        if item.get('cnpj'):
            by_contract[item['contract']].add(item['cnpj'])
    for item in records:
        if item.get('cnpj') and len(by_contract[item['contract']])>1:
            item.update(status='conflito_no_contrato',cnpj=None)
    totals.update(i['status'] for i in records)
    return dict(year=year,months=monthly,checks=dict(totals)),records


def build(database,preview=None):
    db = sqlite3.connect(database.resolve().as_uri()+'?mode=ro',uri=True)
    db.row_factory = sqlite3.Row
    try:
        latest=max(CACHE.glob('20??-??.json'))
        year=int(latest.stem[:4])
        months=sorted(int(path.stem[-2:]) for path in CACHE.glob(f'{year}-??.json'))
        report,records = audit(db,year,months)
        corroborate(db,records)
        report['checks']['contratos_com_cnpj_na_imprensa'] = len({i['contract'] for i in records if 'press' in i})
    finally:
        db.close()
    data = encode(dict(report=report,records=records))
    atomic(CACHE/'auditoria.json',data)
    template = Path(__file__).with_name('auditoria_cnpj.html').read_text(encoding='utf8')
    atomic(CACHE/'auditoria.html',template.replace('/*DATA*/',data))
    print(encode(report['checks']))
    if preview:
        from pagamentos_tce import publish
        publish(preview)


if __name__=='__main__':
    build(*map(Path,sys.argv[1:]))
