"""Gera a referência de conferência a partir das consultas oficiais da CIJUN."""
from pathlib import Path
from subprocess import SubprocessError
from decimal import Decimal
from datetime import datetime
import json, hashlib, sys

root = Path(__file__).resolve().parents[1]

def cents(value):
    n = Decimal(str(value))*100
    if n != n.to_integral_value():
        raise ValueError(value)
    return int(n)

class Waiting(ValueError):
    pass


def query(cache, org, year, mode, month=12):
    from calendar import monthrange
    if not 1<=month<=12:raise ValueError('Mês inválido')
    end=f'{monthrange(year,month)[1]:02}/{month:02}/{year}'
    base = f'https://web21.cijun.sp.gov.br/{org}/YC/'
    if mode == 'revenue':
        url = base+f'Receitas/GetReceitasPorClassificacao?ano={year}&mes_inicial=1&mes_final={month}'
    else:
        kind = 5 if mode == 'actions' else 1
        url = base+f'Despesas/GetDespesasPorClassificacao?ano={year}&data_inicial=1&data_final={month}&tipo={kind}&page=1'
    suffix='' if month==12 else f'-ate{month:02}'
    path = cache/f'{org}{year}{mode}{suffix}.json'
    if not path.exists():
        from modo_coleta import antes_de_baixar
        antes_de_baixar(path)
        import subprocess
        raw = subprocess.check_output(["curl.exe" if sys.platform=="win32" else "curl",
                                       "-fsSL","--max-time","60","--retry","2",url])
        json.loads(raw)
        path.write_bytes(raw)
    raw = path.read_bytes()
    data = json.loads(raw, parse_float=Decimal)
    entry = dict(url=url, sha256=hashlib.sha256(raw).hexdigest(),
                 time=datetime.fromtimestamp(path.stat().st_mtime).astimezone().isoformat(timespec='seconds'))
    if mode == 'revenue':
        if not data:raise Waiting('Sem receitas publicadas')
        label = 'TOTAL GERAL DAS RECEITAS' if org=='camara' else 'TOTAL RECEITA ORÇAMENTÁRIA'
        row, = [r for r in data if r['descricao']==label]
        return dict(entry, label=label, value=cents(row['arrecadado']))
    if data is None or data==[] or (isinstance(data,dict) and 'retorno' in data and not data['retorno'] and data.get('total_itens',0) in (0,1)):
        raise Waiting('Sem despesas publicadas')
    rows = data['retorno']
    if not rows or data['total_itens']!=1 or len({r['secretaria'] for r in rows})!=len(rows):
        raise ValueError('Verificar paginação ou duplicidade em '+url)
    records = []
    for r in rows:
        if r['soma']!=1 or r['data_inicio']!=f'01/01/{year}' or r['data_fim']!=end:
            raise ValueError('Verificar abrangência em '+url)
        records.append(dict(label=r['descricao'], code=r['secretaria'], paid=cents(r['pago']),
                            booked=cents(r['empenhado']), checked=cents(r['liquidado']), budget=cents(r['dotacao'])))
    return dict(entry, rows=records, value=sum(r['paid'] for r in records))


def compare_actions(paid, actions):
    if not actions['rows']:
        raise ValueError('Ações ausentes')
    totals = {}
    for field in ('budget','booked','checked','paid'):
        total = sum(row[field] for row in actions['rows'])
        if total != sum(row[field] for row in paid['rows']):
            raise ValueError('Secretarias e ações divergentes: '+field)
        totals[field] = total
    if totals['paid'] != actions['value'] or totals['paid'] != paid['value']:
        raise ValueError('Pagamentos divergentes')
    return dict(url=actions['url'],sha256=actions['sha256'],time=actions['time'],
                count=len(actions['rows']),totals=totals)


def validate(key, batch, baseline):
    for mode in ('paid', 'actions') if key.startswith('camara') else ('paid',):
        rows = batch[mode]['rows']
        identities = {(r['code'], r['label']) for r in rows}
        expected = {(r['code'], r['label']) for r in baseline[mode]['rows']}
        if not expected<=identities or (int(key[-4:])<2027 and identities!=expected) or len(rows)!=len(identities):
            raise ValueError('Composição alterada ou incompleta em '+key)
        if batch[mode]['value'] != sum(r['paid'] for r in rows):
            raise ValueError('Soma divergente em '+key)
    if key.startswith('camara'):
        for field in ['paid','booked','checked','budget']:
            if batch['paid']['rows'][0][field] != sum(r[field] for r in batch['actions']['rows']):
                raise ValueError('Ações divergentes em '+key)


def encode(data):
    return json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False).replace('<','\\u003c')


def atomic(path, text):
    import tempfile
    with tempfile.NamedTemporaryFile('w', dir=path.parent, encoding='utf8', delete=False) as f:
        f.write(text)
    Path(f.name).replace(path)


def mark_attempt(frontend, preview, source, started):
    """Mantém o aviso mesmo quando o processo é interrompido antes de emitir o relatório."""
    path = frontend/'coleta.js'
    anchor = 'const pendingCollections = '
    previous = path.read_text(encoding='utf8')
    state = json.JSONDecoder().raw_decode(previous.split(anchor,1)[1])[0]
    if started:
        state[source] = datetime.now().astimezone().isoformat(timespec='seconds')
    else:
        state.pop(source,None)
    updated = anchor + encode(state) + ';\nconst packagedReview = null;\n'
    atomic(path, updated)
    if preview:
        html = preview.read_text(encoding='utf8')
        if anchor not in html:
            return
        start = html.index(anchor)
        end = html.index('</script>',start)
        atomic(preview,html[:start]+updated+html[end:])


def annual_batch(cache,org,year,month=12):
    batch={}
    for mode in ('paid','actions','revenue'):
        batch[mode]=query(cache,org,year,mode,month)
    if org=='camara' and len(batch['paid']['rows'])!=1:
        raise ValueError('Total da Câmara ambíguo')
    for mode in ('paid','actions'):
        rows=batch[mode]['rows']
        if any(not r['label'] for r in rows) or len({r['label'] for r in rows})!=len(rows):
            raise ValueError('Rótulo ausente ou repetido')
    totals=compare_actions(batch['paid'],batch['actions'])
    if org=='PMJ':
        batch.pop('actions')
        batch['paid']['byAction']=totals
    if not any(r[field] for r in batch['paid']['rows'] for field in ('paid','checked','booked')):
        raise Waiting('Somente orçamento, sem execução da despesa')
    return batch


def comparison(cache,org,year,month):
    result=[]
    for y in (year-1,year):
        batch=annual_batch(cache,org,y,month)
        result.append(dict(year=y,month=month,**{mode:{k:v for k,v in ref.items() if k!='rows'}
            for mode,ref in batch.items()}))
    return result


def rollover(cache,audit,event):
    now=datetime.fromisoformat(event['time'])
    event['pendingYears']={}
    event['periods']={}
    for org in ('PMJ','camara'):
        key=org+str(now.year)
        if now.year<2027:continue
        if key not in audit:
            try:
                audit[key]=annual_batch(cache,org,now.year)
            except Waiting:
                event['pendingYears'][org]='waiting'
                continue
            except (ValueError,KeyError,TypeError,OSError,SubprocessError) as exc:
                event['pendingYears'][org]='review'
                print('::warning::Exercício novo em revisão',key,type(exc).__name__)
                continue
        if now.month>1 and org+str(now.year-1) in audit:
            try:
                event['periods'][key]=comparison(cache,org,now.year,now.month-1)
            except (ValueError,KeyError,TypeError,OSError,SubprocessError) as exc:
                print('::warning::Períodos indisponíveis',key,type(exc).__name__)


def update_years(snapshot,audit):
    for org,section in [('PMJ','gold'),('camara','camara')]:
        years=sorted(int(k[-4:]) for k in audit if k.startswith(org))
        base='/analytics/'+section+'/'
        snapshot[base+'anos-disponiveis']=dict(anos=years,ano_padrao=max(years))
        cam=org=='camara'
        for y in years:
            if y<2027:continue
            src=audit[org+str(y)]
            rows=src['actions' if cam else 'paid']['rows']
            route=base+'financeiro?ano='+str(y)+('' if cam else '&include_legacy_fallback=false')
            label='descricao' if cam else 'secretaria'
            quality=dict(totais_consolidados=True,nivel_confiabilidade='consolidado',status_reconciliacao='reconciliado')
            snapshot[route]={'ano':y,'metadados':{'dados_disponiveis':True},
                'receita' if cam else 'receitas':dict(quality),
                'despesa' if cam else 'despesas':dict(quality),
                'acoes' if cam else 'secretarias':[{label:r['label'],'url_origem':src['actions' if cam else 'paid']['url']} for r in rows]}


def revise_html(html, audit, report):
    a = html.index('const snapshot = ')+len('const snapshot = ')
    b = html.index(';\n',a)
    snapshot = json.loads(html[a:b])
    update_years(snapshot,audit)
    seen = set()
    for route,p in snapshot.items():
        if 'financeiro?' not in route:
            continue
        cam = '/camara/' in route
        key = ('camara' if cam else 'PMJ')+str(p['ano'])
        if key not in audit:
            continue
        seen.add(key)
        src = audit[key]
        paid = src['paid']
        rows = src['actions' if cam else 'paid']['rows']
        entries = p['acoes' if cam else 'secretarias']
        by_name = {r['label']:r for r in rows}
        if len(by_name)!=len(rows):
            raise ValueError('Descrição duplicada em '+key)
        for field,label in [('paid','pago'),('booked','empenhado'),('checked','liquidado')]:
            name = 'total_'+label if cam else 'valor_'+label+'_coletado'
            for e in entries:
                r = by_name[e['descricao' if cam else 'secretaria']]
                e[name] = r[field]/100
                if cam:
                    e['dotacao'] = r['budget']/100
            total = sum(r[field] for r in rows)
            if sum(cents(e[name]) for e in entries)!=total:
                raise ValueError('Linha ausente em '+key)
            p['despesa' if cam else 'despesas'][name] = total/100
        if cam:
            p['despesa']['dotacao'] = paid['rows'][0]['budget']/100
        revenue = p['receita' if cam else 'receitas']
        revenue['total_arrecadado'] = revenue['valor_arrecadado_coletado'] = src['revenue']['value']/100
        p['metadados']['data_ultima_coleta' if cam else 'gerado_em'] = paid['time']
    if seen!=set(audit):
        raise ValueError('Faltam exercícios na prévia')
    html = html[:a]+encode(snapshot)+html[b:]
    a = html.index('const portalCheck = ')
    b = html.index('</script>',a)
    return html[:a]+report+html[b:]


def run(cache, frontend, preview=None):
    cache.mkdir(parents=True, exist_ok=True)
    target = frontend/'conferencia.js'
    previous = target.read_text(encoding='utf8')
    baseline = json.JSONDecoder().raw_decode(previous.split('const portalCheck = ',1)[1])[0]
    runs = json.loads(previous.split('const portalRuns = ')[1].split(';\n')[0]) if 'const portalRuns = ' in previous else []
    if not runs:
        runs.append(dict(time='2026-12-23T11:32:58',status='initial',changes=[
            dict(key='PMJ2026',mode='paid',before=314285357227,after=baseline['PMJ2026']['paid']['value'])]))
    event = dict(time=datetime.now().astimezone().isoformat(timespec='seconds'),changes=[])
    audit = {}
    failed = None
    try:
        for key,base in baseline.items():
            org, year = key[:-4], int(key[-4:])
            batch = annual_batch(cache,org,year) if year>=2027 else {mode:query(cache,org,year,mode) for mode in base}
            validate(key,batch,base)
            audit[key] = batch
            for field in ('checked','booked','budget'):
                old=sum(r[field] for r in base['paid']['rows'])
                new=sum(r[field] for r in batch['paid']['rows'])
                if old!=new:
                    event['changes'].append(dict(key=key,mode=field,before=old,after=new))
            for mode in ('paid','revenue'):
                old,new = base[mode]['value'],batch[mode]['value']
                if old!=new:
                    event['changes'].append(dict(key=key,mode=mode,before=old,after=new))
        for key,batch in audit.items():
            if key.startswith('PMJ'):
                actions=query(cache,'PMJ',int(key[-4:]),'actions')
                batch['paid']['byAction']=compare_actions(batch['paid'],actions)
        rollover(cache,audit,event)
        event['status']='ok'
    except Exception as exc:
        failed=exc
        event.update(status='blocked' if isinstance(exc,(ValueError,KeyError)) else 'offline',changes=[])
        audit=baseline
    for past in runs:past.pop('periods',None)
    runs.append(event)
    report='const portalCheck = '+encode(audit)+';\nconst portalRuns = '+encode(runs[-90:])+';\n'
    if preview:
        html=revise_html(preview.read_text(encoding='utf8'),audit,report)
    atomic(cache/'resultado.json',encode(dict(run=event,reference=audit)))
    if preview:
        atomic(preview,html)
    atomic(target,report)
    print(encode(event))
    if failed:
        raise failed


if __name__=='__main__':
    cache=Path(sys.argv[1])
    if '--daily' in sys.argv:
        cache=cache/datetime.now().astimezone().strftime('%Y%m%d-%H%M%S-%f')
    path=Path(sys.argv[sys.argv.index('--preview')+1]) if '--preview' in sys.argv else None
    if '--daily' in sys.argv:mark_attempt(root/'frontend',path,'finance',True)
    run(cache,root/'frontend',path)
    if '--daily' in sys.argv:
        from evidencias import archive
        archive(cache)
        mark_attempt(root/'frontend',path,'finance',False)
