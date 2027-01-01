"""Contas históricas da Câmara. Guarda as evidências fora da publicação."""
from datetime import datetime
import hashlib
import json
from pathlib import Path
import re
from urllib.request import urlopen

from conferir_portal import query, compare_actions, atomic, encode, root

FILE = root/'scripts'/'camara_historico.json'
PDF = 'https://transparencia.jundiai.sp.leg.br/wp-content/uploads/2024/06/Demonstracoes-Contabeis-{}.pdf'
GROUPS = ('Pessoal e Encargos Sociais','Outras Despesas Correntes','Investimentos')
FIELDS = ('budget','booked','checked','paid')


def amount(text, label, count):
    part = text.split(label,1)[1].strip()
    values = part.split()[:count]
    if len(values)!=count or not all(re.fullmatch(r'\d{1,3}(?:\.\d{3})*,\d\d',v) for v in values):
        raise ValueError('Colunas do balanço inválidas: '+label)
    return [int(v.replace('.','').replace(',','')) for v in values]


def statement(folder, year, download):
    import fitz
    url = PDF.format(year)
    path = folder/f'{year}.pdf'
    if download and not path.exists():
        with urlopen(url, timeout=45) as r:
            path.write_bytes(r.read())
    raw = path.read_bytes()
    with fitz.open(stream=raw,filetype='pdf') as doc:
        income, expenses = [' '.join(doc[i].get_text().split()) for i in (0,1)]
    for page,title in [(income,'FINANCEIRO'),(expenses,'ORÇAMENTÁRIO')]:
        if 'CAMARA MUNICIPAL DE JUNDIAI' not in page or f'BALANÇO {title} Exercício: {year} Mês: 12' not in page:
            raise ValueError('Revisar período do balanço')
    stamp = datetime.fromtimestamp(path.stat().st_mtime).astimezone().isoformat(timespec='seconds')
    meta = dict(sha256=hashlib.sha256(raw).hexdigest(),time=stamp,url=url+'#page=2')
    transfers = amount(income,'Transferências Financeiras Recebidas (II)',1)[0]
    if transfers != amount(income,'Transferências Recebidas para a Execução Orçamentária',1)[0]:
        raise ValueError('Transferências divergentes')
    def line(name):
        return dict(label=name,**dict(zip(FIELDS,amount(expenses,name,5)[1:])))
    total=line('TOTAL (XIV) = (XII + XIII)')
    rows=[line(name) for name in GROUPS]
    if total['booked']!=amount(income,'Despesa Orçamentária (VI)',1)[0]:
        raise ValueError('Empenho divergente')
    return dict(statement=True, revenue=dict(meta,value=transfers,url=url+'#page=1'),
                paid=dict(meta,rows=[total],value=total['paid']),
                actions=dict(meta,rows=rows,value=sum(r['paid'] for r in rows)))


def collect(folder, download=False):
    records={}
    for year in range(2021,2025):
        if year<=2022:
            row=statement(folder,year,download)
        else:
            row={k:query(folder,'camara',year,k) for k in ('revenue','paid','actions')}
        if (len(row['paid']['rows'])!=1 or row['revenue']['value']<=0 or row['paid']['value']<=0
                or len({r['label'] for r in row['actions']['rows']})!=len(row['actions']['rows'])
                or any(r['paid']<0 for r in row['actions']['rows'])):
            raise ValueError(f'Conferir dados de {year}')
        compare_actions(row['paid'],row['actions'])
        records[str(year)]=row
    return records


def stored():
    return json.loads(FILE.read_text(encoding='utf8'))


if __name__=='__main__':
    import os
    folder=Path(os.environ['LOCALAPPDATA'])/'FiscalizaJundiai'/'historico'/'camara'
    folder.mkdir(parents=True,exist_ok=True)
    atomic(FILE,encode(collect(folder,download=True)))
