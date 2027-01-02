"""Séries mensais da administração indireta. Não publica registros individuais."""
import argparse
from datetime import date, datetime
import hashlib
import json
from pathlib import Path
import time
from urllib.error import HTTPError

from coletar_tce import BASE, CACHE, NoRecords, fetch, summarize, validate
from conferir_portal import atomic, encode, root

FIRST_YEAR = 2025


def periods(today):
    for year in range(FIRST_YEAR,today.year+1):
        for month in range(1,(today.month if year==today.year else 12)+1):
            yield year,month


def path_for(folder, year, month):
    return folder/f'{year}-{month:02}.json'


def read_status(folder):
    path=folder/'consultas.json'
    return json.loads(path.read_text('utf8')) if path.exists() else {}


def next_queries(folder,today,status):
    """Prioriza lacunas sem deixar um mês vazio bloquear os demais."""
    missing=[]
    stale=[]
    for year,month in periods(today):
        path=path_for(folder,year,month)
        if not path.exists():
            missing.append((year,month))
        else:
            age=(today-date.fromtimestamp(path.stat().st_mtime)).days
            limit=2 if (today.year-year)*12+today.month-month<=2 else 45
            if age>=limit:
                stale.append((age/limit,year,month))
    missing.sort(key=lambda k:status.get(path_for(folder,*k).stem,{}).get('checked',''))
    todo=missing[:2]
    if stale:
        todo.append(max(stale)[1:])
    return todo


def refresh(preview,folder=CACHE):
    folder.mkdir(parents=True,exist_ok=True)
    status=read_status(folder)
    for i,(year,month) in enumerate(next_queries(folder,date.today(),status)):
        if i:
            time.sleep(65)
        key=path_for(folder,year,month).stem
        state='ok'
        try:
            fetch(year,month,folder)
        except NoRecords:
            state='empty'
        except HTTPError as e:
            state='limited' if e.code==429 else 'failed'
        except (OSError,ValueError,KeyError,TypeError):
            state='failed'
        status[key]=dict(state=state,checked=datetime.now().astimezone().isoformat(timespec='seconds'))
        atomic(folder/'consultas.json',encode(status))
        if state=='limited':
            break
    publish(preview,folder)


def history(folder,today,projects=()):
    groups={key:[] for project in projects for key in project['entries']}
    if len(groups)!=sum(len(x['entries']) for x in projects):raise ValueError('Empenho em mais de uma obra')
    status=read_status(folder)
    years={}
    for year,month in periods(today):
        path=path_for(folder,year,month)
        info=status.get(path.stem,{})
        result=dict(month=month,url=f'{BASE}{year}/{month}',paid={},counts={},
                    status=info.get('state','pending'))
        if path.exists():
            raw=path.read_bytes()
            rows=validate(raw,year,month)
            paid,counts=summarize(rows)
            if groups:
                for pos,row in enumerate(rows,1):
                    key=row['nr_empenho']
                    if key in groups and row['orgao']=='PREFEITURA MUNICIPAL DE JUNDIAÍ':
                        groups[key].append((path.stem,pos,row))
            stamp=datetime.fromtimestamp(path.stat().st_mtime).astimezone()
            if stamp.isoformat(timespec='seconds')>=info.get('checked',''):
                result['status']='ok'
            result.update(paid=paid,counts=counts,sha256=hashlib.sha256(raw).hexdigest(),
                          fetched=stamp.isoformat(timespec='seconds'))
        years.setdefault(year,[]).append(result)
    if not any(m['paid'] for rows in years.values() for m in rows):
        raise ValueError('Histórico indisponível')
    report=dict(years=years)
    if projects:
        import obras
        report['works']=obras.payments(projects,groups)
    return report


def publish(preview,folder=CACHE):
    import json
    html=preview.read_text(encoding='utf8')
    audit=json.loads(html.split('const recordAudit = ',1)[1].split(';\n',1)[0])
    report=history(folder,date.today(),audit.get('obras',()))
    script='const indirectReport = '+encode(report)+';\n'+Path(__file__).with_name('indireta.js').read_text('utf8')
    start=html.index('<script>const indirectReport = ')+8
    end=html.index('</script>',start)
    atomic(preview,html[:start]+script+html[end:])
    atomic(root/'frontend/indireta.js',script)


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('preview',type=Path)
    parser.add_argument('--refresh',action='store_true')
    args=parser.parse_args()
    (refresh if args.refresh else publish)(args.preview)
