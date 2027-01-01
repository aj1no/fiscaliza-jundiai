"""Índice DAE 2026. Só grava a nova versão depois de validar as fontes."""
import argparse
from datetime import datetime, timedelta
import hashlib
import os
from pathlib import Path
import re
import urllib.request
from urllib.parse import urljoin, urlsplit

from bs4 import BeautifulSoup
import fitz
from conferir_portal import atomic, encode, root

BASE = 'https://daejundiai.com.br/transparencia/'
CACHE = Path(os.environ.get('LOCALAPPDATA',Path.home()))/'FiscalizaJundiai'/'dae'/'fontes'
PATHS = ['contratos/contratos-ativos/', 'licitacoes/', 'orcamento-de-investimentos-contemplados-na-loa/',
         'receitas-e-despesas/balancos/', 'receitas-e-despesas/balancete/']


def valid(url):
    return urlsplit(url).scheme=='https' and urlsplit(url).netloc=='daejundiai.com.br'


def label(node):
    return ' '.join(node.get_text(' ',strip=True).split())


def links(node):
    items = []
    for a in node.select('a[href]'):
        url = urljoin(BASE,a['href'].strip())
        if valid(url) and not any(i[1]==url for i in items):
            items.append([label(a) or 'Documento',url])
    return items


def budget(text):
    if '57 - DAE S/A' not in text or 'ORÇAMENTO DE INVESTIMENTOS' not in text:
        raise ValueError('Página da LOA mudou')
    before,after = text.split('TOTAL',1)
    def amounts(block):
        return [int(n.replace('.','').replace(',','')) for n in re.findall(r'(?m)^\s*([\d.]+,\d\d)\s*$',block)]
    groups = re.split(r'(?m)^\s*(7\d{3}) - ',before)
    rows = []
    for code,body in zip(groups[1::2],groups[2::2]):
        title = ' '.join(body.split('4.4.90.51.00')[0].split())
        values = amounts(body)
        if not values or not title:
            raise ValueError('Ação sem valor ou descrição')
        rows.append([code,title,sum(values)])
    total = amounts(after)
    if not rows or total!=[sum(row[2] for row in rows)] or len(set(r[0] for r in rows))!=len(rows):
        raise ValueError('Soma das ações difere do total da LOA')
    return dict(total=total[0],actions=sorted(rows,key=lambda r:-r[2]))


def bids(node,category,url):
    rows = []
    status = ''
    for p in node.select('p'):
        text = label(p)
        if text in ('Encerradas','Abertas','Em andamento','Suspensas'):
            status = text
        elif text.startswith('Licitação'):
            files = links(p)
            for a in p.select('a'):
                a.decompose()
            match = re.match(r'Licitação\s*:\s*(.*?)\s*Processo\s*[^:]*:\s*(.*?)\s*Objeto\s*:\s*(.+)',label(p),re.I)
            if not match:
                raise ValueError('Formato de licitação inesperado em '+url)
            rows.append(dict(name=category+' · '+match[1],process=match[2],text=match[3],
                             status=status,files=files,source=url))
        elif rows and links(p) and not p.get_text(strip=True).startswith('Licitação'):
            rows[-1]['files'].extend(links(p))
    if not rows:
        raise ValueError('Sem licitações em '+url)
    return rows


def collect(offline=False):
    CACHE.mkdir(parents=True,exist_ok=True)
    sources = {}
    def read(url):
        if not valid(url):
            raise ValueError(url)
        path = CACHE/hashlib.sha256(url.encode()).hexdigest()
        if offline:
            raw = path.read_bytes()
        else:
            with urllib.request.urlopen(url,timeout=30) as response:
                if not valid(response.geturl()):
                    raise ValueError('Redirecionamento inesperado')
                raw = response.read()
            path.write_bytes(raw)
        sources[url]=hashlib.sha256(raw).hexdigest()
        return raw
    def page(url):
        return BeautifulSoup(read(url),'html.parser',from_encoding='utf-8').select_one('h1').parent
    urls = [BASE+p for p in PATHS]
    contracts,listing,invest,annual,monthly = map(page,urls)
    rows = []
    for tr in contracts.select('tr')[1:]:
        number,description,docs = tr.select('td')
        if not label(number) or not label(description):
            raise ValueError('Linha incompleta de contrato')
        rows.append(dict(name=label(number),text=label(description),files=links(tr)))
    tenders = []
    for title,url in links(listing):
        if title.endswith('2026'):
            tenders.extend(bids(page(url),title,url))
    years = {name:url for name,url in links(invest) if name.isdigit()}
    pdf = next(url for title,url in links(page(years['2026'])) if title=='LOA 2026')
    with fitz.open(stream=read(pdf),filetype='pdf') as doc:
        plan = budget(doc[293].get_text())
    plan.update(pdf=pdf,years=years)
    statements = []
    for title,url in links(annual):
        if title.isdigit():
            files = [a for a in links(page(url)) if '/uploads/' in a[1]] if int(title)>=2022 else []
            statements.append(dict(name=title,source=url,files=files))
    months = [a for a in links(monthly) if '/uploads/' in a[1]]
    if not all([rows,tenders,statements,months]) or '2026' not in label(monthly.select_one('h1')):
        raise ValueError('Índice incompleto ou ano alterado')
    date = datetime.fromtimestamp((CACHE/hashlib.sha256(urls[0].encode()).hexdigest()).stat().st_mtime)
    return dict(date=date.strftime('%d/%m/%Y'),contracts=rows,bids=tenders,
                budget=plan,annual=statements,monthly=months,urls=urls,sources=sources)


def publish(data,preview):
    script='const daeReport = '+encode(data)+';\n'
    if preview:
        html=preview.read_text(encoding='utf8')
        start=html.index('<script>const indirectReport = ')
        if '<script>const daeReport = ' in html:
            start=html.index('<script>const daeReport = ')
        end=html.index('</script>',html.index('<script>const indirectReport = '))+9
        ui=(root/'frontend/indireta.js').read_text(encoding='utf8')
        html=html[:start]+'<script>'+script+'</script><script>'+ui+'</script>'+html[end:]
        atomic(preview,html)
    atomic(root/'frontend/dae.js',script)


def refresh(preview):
    output = root/'frontend/dae.js'
    if output.exists() and datetime.now()-datetime.fromtimestamp(output.stat().st_mtime)<timedelta(days=7):
        return
    publish(collect(),preview)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--previa',type=Path)
    parser.add_argument('--offline',action='store_true')
    args=parser.parse_args()
    data=collect(args.offline)
    publish(data,args.previa)
    print(len(data['contracts']),len(data['bids']),data['budget']['total'])
