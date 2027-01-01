"""Gera a referência de conferência a partir das consultas oficiais da CIJUN."""
from pathlib import Path
from decimal import Decimal
from datetime import datetime
import json, hashlib, sys

root = Path(__file__).resolve().parents[1]

def cents(value):
    n = Decimal(str(value))*100
    if n != n.to_integral_value():
        raise ValueError(value)
    return int(n)

def query(cache, org, year, mode):
    base = f'https://web21.cijun.sp.gov.br/{org}/YC/'
    if mode == 'revenue':
        url = base+f'Receitas/GetReceitasPorClassificacao?ano={year}&mes_inicial=1&mes_final=12'
    else:
        kind = 5 if mode == 'actions' else 1
        url = base+f'Despesas/GetDespesasPorClassificacao?ano={year}&data_inicial=1&data_final=12&tipo={kind}&page=1'
    path = cache/f'{org}{year}{mode}.json'
    if not path.exists():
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
        label = 'TOTAL GERAL DAS RECEITAS' if org=='camara' else 'TOTAL RECEITA ORÇAMENTÁRIA'
        row, = [r for r in data if r['descricao']==label]
        return dict(entry, label=label, value=cents(row['arrecadado']))
    rows = data['retorno']
    if not rows or data['total_itens']!=1 or len({r['secretaria'] for r in rows})!=len(rows):
        raise ValueError('Verificar paginação ou duplicidade em '+url)
    records = []
    for r in rows:
        if r['soma']!=1 or r['data_inicio']!=f'01/01/{year}' or r['data_fim']!=f'31/12/{year}':
            raise ValueError('Verificar abrangência em '+url)
        records.append(dict(label=r['descricao'], code=r['secretaria'], paid=cents(r['pago']),
                            booked=cents(r['empenhado']), checked=cents(r['liquidado']), budget=cents(r['dotacao'])))
    return dict(entry, rows=records, value=sum(r['paid'] for r in records))


def validate(key, batch, baseline):
    for mode in ('paid', 'actions') if key.startswith('camara') else ('paid',):
        rows = batch[mode]['rows']
        identities = {(r['code'], r['label']) for r in rows}
        expected = {(r['code'], r['label']) for r in baseline[mode]['rows']}
        if identities != expected or len(rows) != len(identities):
            raise ValueError('Composição alterada ou incompleta em '+key)
        if batch[mode]['value'] != sum(r['paid'] for r in rows):
            raise ValueError('Soma divergente em '+key)
    if key.startswith('camara'):
        for field in ['paid','booked','checked']:
            if batch['paid']['rows'][0][field] != sum(r[field] for r in batch['actions']['rows']):
                raise ValueError('Ações divergentes em '+key)


def encode(data):
    return json.dumps(data,ensure_ascii=False,separators=(',',':'),allow_nan=False).replace('<','\\u003c')


def atomic(path, text):
    import tempfile
    with tempfile.NamedTemporaryFile('w', dir=path.parent, encoding='utf8', delete=False) as f:
        f.write(text)
    Path(f.name).replace(path)


def revise_html(html, audit, report):
    a = html.index('const snapshot = ')+len('const snapshot = ')
    b = html.index(';\n',a)
    snapshot = json.loads(html[a:b])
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
            batch = {mode:query(cache,org,year,mode) for mode in base}
            validate(key,batch,base)
            audit[key] = batch
            for mode in ('paid','revenue'):
                old,new = base[mode]['value'],batch[mode]['value']
                if old!=new:
                    event['changes'].append(dict(key=key,mode=mode,before=old,after=new))
        event['status']='ok'
    except Exception as exc:
        failed=exc
        event.update(status='blocked' if isinstance(exc,(ValueError,KeyError)) else 'offline',changes=[])
        audit=baseline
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
    run(cache,root/'frontend',path)
