"""Rotina do Agendador. Sempre usa o banco local e uma publicação auditada."""
import argparse
import json
import os
from datetime import datetime
from pathlib import Path
import subprocess
import sys
import traceback
import sqlite3
import hashlib
from contextlib import closing
from conferir_portal import root, atomic, encode
from preparar_publicacao import load
from publicar_site import publish, SERVICE
import acervo
import repasses

def need_full(now, finance, records, pending):
    return bool(pending) or any(datetime.fromisoformat(t).astimezone(now.tzinfo).date()!=now.date()
                                for t in (finance,records))

def refresh_archive(database, view, base):
    import cruzar_imprensa
    from fila_equivalencias import build_queue
    cruzar_imprensa.build(database,base/'imprensa'/'atual',frontend=True,preview=view)
    acervo.refresh(database,view)
    build_queue(database,base/'imprensa'/'revisao')
    html=view.read_text(encoding='utf8')
    data=load(html,'repassesDados')
    repasses.references(database,{y:data['city'+str(y)] for y in repasses.YEARS})
    tag='const repassesDados = '
    if html.count(tag)!=1:
        raise ValueError('Bloco de repasses inválido')
    start=html.index(tag)
    script=tag+encode(data)+';\n'
    atomic(view,html[:start]+script+html[html.index(';\n',start)+2:])
    atomic(root/'frontend'/'repasses-dados.js',script)


def fingerprint(archive):
    return hashlib.sha256(encode(archive).encode('utf8')).hexdigest()


def run(args,base,log):
    now=datetime.now().astimezone()
    database,view=args.database.resolve(),args.view.resolve()
    backend=database.parent.parent
    python=Path(sys.executable).with_name('python.exe') if os.name=='nt' else Path(sys.executable)
    def step(exe,name,*params):
        print(datetime.now(),name,flush=True)
        subprocess.run([str(exe),'-u',str(root/'scripts'/name),*map(str,params)],
            cwd=root,check=True,stdout=log,stderr=subprocess.STDOUT,
            env=dict(os.environ,PYTHONIOENCODING='utf-8'),
            creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    step(backend/'.venv/Scripts/python.exe','coletar_imprensa.py',database)
    html=view.read_text(encoding='utf8')
    full=need_full(now,load(html,'portalRuns')[-1]['time'],load(html,'recordAudit')['time'],
        load(html,'pendingCollections'))
    with closing(sqlite3.connect(database.as_uri()+'?mode=ro',uri=True)) as db:
        archive=acervo.collect(db)
    state=base/'publicacao'/'ultimo.json'
    if full:
        step(python,'conferir_portal.py',base/'evidencias','--daily','--preview',view)
        step(python,'conferir_registros.py',base/'registros',view,'--daily','--imprensa',database)
    elif archive!=load(html,'archiveDocs') or not state.exists():
        refresh_archive(database,view,base)
    else:
        last=json.loads(state.read_bytes())
        if last.get('records')==load(html,'recordAudit')['time'] and last.get('acervo')==fingerprint(archive):
            print('Sem mudanças no acervo. Conferência diária já publicada.')
            return
        refresh_archive(database,view,base)
    step(python,'preparar_railway.py',view,'--database',database)
    publish(SERVICE/'site.zip')
    atomic(state,encode(dict(records=load(view.read_text(encoding='utf8'),'recordAudit')['time'],
        acervo=fingerprint(archive),time=datetime.now().astimezone().isoformat())))


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('view',type=Path)
    parser.add_argument('--database',type=Path,required=True)
    args=parser.parse_args()
    base=Path(os.environ['LOCALAPPDATA'])/'FiscalizaJundiai'
    logs=base/'publicacao'
    logs.mkdir(exist_ok=True,parents=True)
    with (logs/datetime.now().strftime('%Y-%m-%d.log')).open('a',encoding='utf8',buffering=1) as log:
        sys.stdout=sys.stderr=log
        try:
            run(args,base,log)
            print(datetime.now(),'OK')
        except Exception:
            traceback.print_exc()
            return 1
    return 0


if __name__=='__main__':
    sys.exit(main())
