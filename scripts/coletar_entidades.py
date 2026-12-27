"""Fontes da CIJUN e acervo histórico da FUMAS. Não incorpora valores à Prefeitura."""
import argparse
from datetime import datetime,timedelta
import hashlib
from pathlib import Path
import re
import sqlite3
import urllib.request

import fitz
from bs4 import BeautifulSoup
from coletar_tce import CACHE, BASE, validate
from conferir_portal import atomic, encode, root
from validar_cnpj import money, cnpj
from cruzar_imprensa import PUBLIC

HOST='https://cijun.sp.gov.br/'
HOME=HOST+'transparencia/'
STORE=CACHE.parent/'entes'
OUTPUT=root/'frontend/entidades.js'
LAW=PUBLIC+'wp-content/uploads/2025/08/0a5291e4-8a4d-42e8-bfa4-addaf397116e_Edicao-5679-22-08-2025.pdf#page=19'


def label(node):
    return ' '.join(node.get_text(' ',strip=True).split())


def files(node):
    return list(dict.fromkeys((label(a),a['href']) for a in node.select('a[href]')
        if a['href'].startswith(HOST+'wp-content/uploads/') and label(a) and label(a)!='Baixar'))


def amounts(text):
    def pair(key):
        m=re.search(re.escape(key)+r'\s+(\(?[\d.]+\)?)\s+(\(?[\d.]+\)?)',text)
        if not m:
            raise ValueError('Linha ausente na DRE: '+key)
        return [int(v.replace('.','').replace('(','-').replace(')',''))*100 for v in m.groups()]
    if not re.search(r'2025\s+2024',text) or 'Em reais' not in text:
        raise ValueError('Verificar colunas e unidade da DRE')
    gross=pair('RECEITA OPERACIONAL BRUTA')
    deductions=pair('Deduções e Abatimentos')
    net=pair('RECEITA OPERACIONAL LÍQUIDA')
    if [a+b for a,b in zip(gross,deductions)]!=net:
        raise ValueError('Deduções incompatíveis com a receita líquida')
    result=pair('LUCRO LÍQUIDO/PREJUÍZO DO EXERCÍCIO')
    if result!=pair('Lucro Líquido do Exercício'):
        raise ValueError('Resultado difere do fluxo de caixa')
    return dict(net=net,result=result)


def procurement(page,url):
    rows=[]
    for group in page.select('.the-content .wp-block-group__inner-container'):
        p=group.select_one('p')
        if not p:
            continue
        parts=re.split(r'\bObjeto\s*:\s*',label(p),maxsplit=1,flags=re.I)
        if len(parts)!=2:
            continue
        process=re.search(r'CIJ[. ]\s*\d+/\d{4}',parts[0])
        if not process:
            raise ValueError('Processo CIJUN não reconhecido')
        rows.append(dict(name=parts[0],process=process[0],text=parts[1],files=files(group),source=url))
    if not rows:
        raise ValueError('Licitações indisponíveis em '+url)
    return rows


def cijun(offline):
    STORE.mkdir(exist_ok=True,parents=True)
    sources={}
    def read(url):
        if not url.startswith(HOST):
            raise ValueError(url)
        path=STORE/hashlib.sha256(url.encode()).hexdigest()
        if offline:
            data=path.read_bytes()
        else:
            with urllib.request.urlopen(url,timeout=30) as r:
                if not r.geturl().startswith(HOST):
                    raise ValueError('Domínio inesperado')
                data=r.read()
            path.write_bytes(data)
        sources[url]=hashlib.sha256(data).hexdigest()
        return data
    def page(url):
        return BeautifulSoup(read(url),'html.parser')
    def children(url):
        return [(label(a).split(' Acessar')[0],a['href']) for a in page(url).select('.sub-paginas a[href]')
                if a['href'].startswith(url) and a['href']!=url]
    purchase=HOME+'compras-e-licitacoes/'
    data=[]
    for slug in ['dispensa-de-licitacao','inexigibilidade','rce-eletronico','rce-presencial']:
        url=purchase+slug+'/'
        data.extend(procurement(page(url),url))
    fin=HOME+'demonstracoes-financeiras/'
    annual=files(page(fin+'balanco/').select_one('.the-content'))
    pdf=next(url for title,url in annual if title=='Balanço 2025')
    with fitz.open(stream=read(pdf),filetype='pdf') as doc:
        summary=amounts(doc[0].get_text())
    monthly=files(page(fin+'balancete/balancetes-de-2026/').select_one('.the-content'))
    expenses=children(HOME+'despesas/')
    revenue=children(HOME+'receita/')
    if not all([monthly,expenses,revenue]):
        raise ValueError('Páginas financeiras incompletas')
    stamp=min((STORE/hashlib.sha256(url.encode()).hexdigest()).stat().st_mtime for url in sources)
    return dict(date=datetime.fromtimestamp(stamp).strftime('%d/%m/%Y'),sources=sources,annual=annual,
                monthly=monthly,expenses=expenses,revenue=revenue,pdf=pdf,summary=summary,bids=data)


def payments(rows):
    count=0
    total=0
    companies=0
    for r in rows:
        if r['orgao']!='FUNDAÇÃO MUNICIPAL DE AÇÃO SOCIAL - FUMAS' or r['evento']!='Valor Pago':
            continue
        value=money(r['vl_despesa'])
        total+=value
        count+=1
        identifier=r['id_fornecedor'] or ''
        if identifier.startswith('CNPJ - ') and cnpj(identifier.split(' - ')[-1]):
            companies+=value
    if not count:
        raise ValueError('Sem lançamentos de pagamento da FUMAS')
    return dict(count=count,value=total,identified=companies)


def fumas(database):
    months=[]
    for month in range(1,13):
        path=CACHE/f'2025-{month:02}.json'
        if not path.exists():
            continue
        raw=path.read_bytes()
        months.append(dict(month=month,url=f'{BASE}2025/{month}',sha256=hashlib.sha256(raw).hexdigest(),
                           **payments(validate(raw,2025,month))))
    if len(months)!=12:
        raise ValueError('Histórico de pagamentos de 2025 incompleto. Preservar a última publicação.')
    db=sqlite3.connect(database.resolve().as_uri()+'?mode=ro',uri=True)
    pages=[]
    try:
        sql="""SELECT d.titulo,d.url_origem,d.data_publicacao,p.pagina,p.texto,d.hash_arquivo
          FROM documento_paginas_fts JOIN documento_paginas p ON p.id=documento_paginas_fts.rowid
          JOIN documentos_brutos d ON d.id=p.documento_id
          WHERE documento_paginas_fts MATCH 'FUMAS' AND d.fonte='imprensa_oficial'
          AND d.data_publicacao LIKE '2025-%' AND d.status_processamento='processado'
          ORDER BY d.data_publicacao DESC,p.pagina"""
        for title,url,date,number,text,digest in db.execute(sql):
            if not url.startswith(PUBLIC):
                continue
            tags=[]
            if re.search(r'CONTRATANTE\s*:\s*FUNDAÇÃO MUNICIPAL DE AÇÃO SOCIAL|FUMAS\s+EXTRATO DE CONTRATOS E ADITIVOS',text,re.I):
                tags.append('Contratos e aditivos')
            ids=sorted(set(re.findall(r'\bFMS\.\s*\d+/\d{4}\b',text)))
            if ids:
                tags.append('Processos FMS')
            if tags:
                pages.append(dict(name=title+' · pág. '+str(number),text=' · '.join(tags+ids),
                                  date=date[:10],url=url+'#page='+str(number),sha256=digest))
    finally:
        db.close()
    if not pages:
        raise ValueError('Acervo da Imprensa indisponível')
    return dict(months=months,pages=pages,law=LAW)


def publish(database,preview,offline=False):
    data=dict(cijun=cijun(offline),fumas=fumas(database))
    script='const entityReport = '+encode(data)+';\n'
    html=preview.read_text(encoding='utf8')
    start=html.index('<script>const entityReport = ') if '<script>const entityReport = ' in html else html.index('<script>const daeReport = ')
    end=html.index('<script>const daeReport = ')
    atomic(preview,html[:start]+'<script>'+script+'</script>'+html[end:])
    atomic(OUTPUT,script)
    return data


def refresh_entities(database,preview):
    if not OUTPUT.exists() or datetime.now()-datetime.fromtimestamp(OUTPUT.stat().st_mtime)>=timedelta(days=7):
        publish(database,preview)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('database',type=Path)
    parser.add_argument('preview',type=Path)
    parser.add_argument('--offline',action='store_true')
    args=parser.parse_args()
    result=publish(args.database,args.preview,args.offline)
    print(len(result['cijun']['bids']),len(result['fumas']['pages']),len(result['fumas']['months']))
