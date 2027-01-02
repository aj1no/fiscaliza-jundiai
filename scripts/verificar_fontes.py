"""Reproduz os resultados antes da distribuição, usando somente evidências locais."""
import hashlib
import json
import os
import re
import shutil
import sqlite3
import tempfile
from contextlib import closing
from datetime import date, datetime
from pathlib import Path

import acervo
import conferir_mandato
import conferir_registros as records
import cruzar_imprensa
import evidencias
from modo_coleta import somente_arquivos
import historico
import repasses
from conferir_portal import query, root, compare_actions

FRONT = root / 'frontend'


def same(actual, expected, label):
    def canonical(value):
        return json.loads(json.dumps(value, allow_nan=False))
    if canonical(actual) != canonical(expected):
        raise ValueError('Divergência na reconstituição de ' + label)


def latest(base):
    dirs = [p for p in base.iterdir() if p.is_dir() and re.fullmatch(r'\d{8}-\d{6}-\d{6}', p.name)]
    if not dirs:
        raise ValueError('Sem execução diária em ' + base.name)
    return max(dirs, key=lambda p: p.name)


def extract(src, dest):
    # Uma execução incompleta mais nova nunca é substituída por outra mais antiga.
    if not (src / 'evidencias.json').is_file():
        raise ValueError('Última execução incompleta em ' + src.parent.name)
    evidencias.restore(src, dest)
    for path in src.glob('*.html'):
        shutil.copy2(path, dest / path.name)


def finance(folder, portal, event):
    result = json.loads((folder/'resultado.json').read_bytes())
    same(result, dict(run=event, reference=portal), 'relatório financeiro')
    from conferir_portal import comparison
    now=datetime.fromisoformat(event['time'])
    for key,periods in event.get('periods',{}).items():
        if key not in portal or key[-4:]!=str(now.year) or now.month==1:
            raise ValueError('Período inválido')
        same(periods,comparison(folder,key[:-4],now.year,now.month-1),'comparação '+key)
    for key, data in portal.items():
        org, year = key[:-4], int(key[-4:])
        modes = ['paid','revenue'] + (['actions'] if org == 'camara' else [])
        same(sorted(data), sorted(modes), key)
        for mode in modes:
            path = folder / f'{key}{mode}.json'
            if not path.is_file():
                raise ValueError('Resposta ausente ' + path.name)
            fresh = query(folder, org, year, mode)
            if org=='PMJ' and mode=='paid':
                fresh['byAction']=compare_actions(fresh,query(folder,org,year,'actions'))
            same(fresh, data[mode], key+' '+mode)


def check_records(folder, html, audit):
    report = json.loads((folder/'relatorio.json').read_bytes())
    same(report, dict(audit,errors=[]), 'relatório documental')
    for files in [audit['files'],audit['mandate']['files']]:
        for filename, item in files.items():
            if Path(filename).name != filename:
                raise ValueError('Arquivo inválido')
            same(hashlib.sha256((folder/filename).read_bytes()).hexdigest(), item['sha256'], filename)
    records.links.clear()
    docs, proofs, traces, errors = {}, {}, {}, []
    same(records.check_docs(folder,records.preview_docs(html),docs),audit['documents'],'catálogo')
    years=[y for y in (2025,2026) if records.actuals_only(json.loads((folder/f'receitas{y}.json').read_bytes()))]
    same(years,audit.get('semPrevisao',[]),'previsões indisponíveis')
    if 'obras' in audit:
        import obras
        same(obras.build(folder,records.links),audit['obras'],'obras e prazos')
    same(docs,audit['docTrace'],'linhas do catálogo')
    same(records.check_members(folder,FRONT,proofs,traces,html),audit['legislature'],'vereadores')
    same(proofs,audit['projects'],'projetos')
    same(traces,audit['memberTrace'],'votações e autoria')
    same(records.links,{k:v['url'] for k,v in audit['files'].items()},'URLs do catálogo e SAPL')
    mandate=conferir_mandato.check(folder,FRONT,records.plain,errors)
    if errors:
        raise ValueError('Conferência de mandatos incompleta')
    mandate['time'] = audit['mandate']['time']
    same(mandate,audit['mandate'],'comissões, Mesa, remuneração e adiantamentos')


def transfers(folder, saved, database, data, pix):
    source=saved/'repasses'
    rebuilt = dict(pressPending=False, pixPending=False)
    for year in repasses.YEARS:
        raw=folder/f'receitas{year}.json'
        def entry(row, path):
            return dict(row, date=datetime.fromtimestamp(path.stat().st_mtime).strftime('%d/%m/%Y'),pending=False)
        city=entry(repasses.municipal(raw.read_bytes(),year),raw)
        state=entry(repasses.state(source,year),source/f'estado-{year}-1.json')
        repasses.reconcile(city,state)
        rebuilt['city'+str(year)]=city
        rebuilt['sp'+str(year)]=state
    repasses.references(database,{y:rebuilt['city'+str(y)] for y in repasses.YEARS})
    same(rebuilt,data,'transferências e emendas estaduais')
    same(repasses.collect(source/'pix'),pix,'emendas Pix')


def plans(folder, data):
    import planos
    same(planos.execucao(),data['rreo2026b5'],'RREO por função, 5º bimestre de 2026')
    for key, reader in [('plano',planos.governo),('ppa',planos.metas)]:
        raw=(folder/(key+'.pdf')).read_bytes()
        same(hashlib.sha256(raw).hexdigest(),data[key]['sha256'],key+' PDF')
        with planos.fitz.open(stream=raw,filetype='pdf') as pdf:
            same(reader(pdf),data[key]['items'],key+' páginas e índices')


@somente_arquivos()
def verify(database, html, load, years):
    import coletar_dae
    import coletar_entidades
    import pagamentos_tce
    base=Path(os.environ['LOCALAPPDATA'])/'FiscalizaJundiai'
    if not database.is_file():
        raise ValueError('Informe o banco de coleta do Fiscaliza')
    get=lambda name: load(html,name)
    with tempfile.TemporaryDirectory() as tmp:
        folder=Path(tmp)
        current=latest(base/'evidencias')
        daily=latest(base/'registros')
        extract(current,folder/'portal')
        extract(daily,folder/'records')
        finance(folder/'portal',get('portalCheck'),get('portalRuns')[-1])
        check_records(folder/'records',html,get('recordAudit'))
        for year in ('2025','2026'):
            for prefix, mode in [('pagos','paid'),('receitas','revenue')]:
                response = folder/'records'/f'{prefix}{year}.json'
                same(hashlib.sha256(response.read_bytes()).hexdigest(),
                     get('portalCheck')['PMJ'+year][mode]['sha256'], 'catálogo e contas '+year+' '+mode)
        transfers(folder/'records',daily,database,get('repassesDados'),get('transferenciasPix'))
    import camara_historico
    with somente_arquivos():
        same(camara_historico.collect(base/'historico'/'camara'), camara_historico.stored(), 'histórico da Câmara')
    historical=base/'historico'/'2003-2024'
    if not all((historical/f'PMJ{y}{m}.json').is_file() for y in range(2003,2025) for m in ['paid','revenue','actions']):
        raise ValueError('Evidência histórica ausente')
    same(historico.summarize(historical),years,'histórico da Prefeitura')
    same(coletar_dae.collect(True),get('daeReport'),'DAE')
    same(coletar_entidades.cijun(True),get('entityReport')['cijun'],'CIJUN')
    same(coletar_entidades.fumas(database),get('entityReport')['fumas'],'FUMAS')
    same(pagamentos_tce.history(base/'tce',date.today(),get('recordAudit').get('obras',())),get('indirectReport'),'pagamentos do TCESP')
    plans(base/'planos',get('planosDados'))
    with closing(sqlite3.connect(database.resolve().as_uri()+'?mode=ro',uri=True)) as db:
        db.row_factory=sqlite3.Row
        db.execute('BEGIN')
        same(acervo.collect(db),get('archiveDocs'),'edições e sessões')
        same(cruzar_imprensa.run(db)[0],get('pressMatches'),'cruzamento com a Imprensa')
    if latest(base/'registros')!=daily or latest(base/'evidencias')!=current:
        raise ValueError('Nova coleta em andamento')
    return dict(portal=current.name,registros=daily.name,historico=len(years))
