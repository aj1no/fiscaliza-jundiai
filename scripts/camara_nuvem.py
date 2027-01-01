"""Reproduzir o último lote íntegro da Câmara sem renovar sua data em caso de indisponibilidade."""
from datetime import datetime
import hashlib
import json
import shutil
import subprocess
from tempfile import TemporaryDirectory
from pathlib import Path
from verificar_fontes import extract
from preparar_publicacao import load
from conferir_mandato import ELECTION
from conferir_registros import sapl


def local_batch(cache, audit, files):
    import os, zipfile
    from modo_coleta import somente_arquivos
    from conferir_registros import check_members, plain, links, root
    from conferir_mandato import check
    path=Path(os.environ['LOCALAPPDATA'])/'camara.zip'
    if not path.exists():
        return False
    previous=audit.get('parliamentChecked') or audit.get('localChecked') or audit['time']
    with TemporaryDirectory() as tmp, zipfile.ZipFile(path) as z:
        folder=Path(tmp)
        names=z.namelist()
        if set(names)!=set(files)|{'hora.txt'} or len(names)!=len(set(names)) or sum(f.file_size for f in z.infolist())>250_000_000:
            raise ValueError('Conjunto de evidências inesperado')
        stamp=datetime.fromisoformat(z.read('hora.txt').decode())
        if not datetime.fromisoformat(previous)<stamp<=datetime.now().astimezone():
            return False
        for name in files:
            if Path(name).name!=name:
                raise ValueError('Nome inválido')
            (folder/name).write_bytes(z.read(name))
        errors=[]
        try:
            with somente_arquivos():
                check_members(folder,root/'frontend')
                check(folder,root/'frontend',plain,errors)
        finally:
            links.clear()
        if errors:
            raise ValueError(errors)
        for name in files:
            dest=cache/name
            shutil.copyfile(folder/name,dest)
            os.utime(dest,(stamp.timestamp(),stamp.timestamp()))
        (cache/'camara-local.txt').write_text(stamp.isoformat())
        print('Conferência legislativa local validada',stamp)
        return True


def restore_if_unavailable(cache,view):
    for url in (sapl+'@@vereadores', ELECTION):
        try:
            subprocess.run(['curl','-fsSL','--max-time','30','-o','/dev/null',url],check=True)
        except subprocess.CalledProcessError:
            break
    else:
        return
    audit=load(view.read_text(encoding='utf8'),'recordAudit')
    old=max(p for p in cache.parent.iterdir() if p.name<cache.name and (p/'evidencias.json').exists())
    with TemporaryDirectory() as t:
        folder=Path(t)/'anterior'
        extract(old,folder)
        files={k:v for k,v in audit['files'].items() if v['url'].startswith(sapl)}
        files.update(audit['mandate']['files'])
        try:
            if local_batch(cache,audit,files):
                return
        except Exception as exc:
            print('::warning::Lote legislativo rejeitado:',type(exc).__name__)
        for name,meta in files.items():
            src=folder/name
            if src.parent!=folder or hashlib.sha256(src.read_bytes()).hexdigest()!=meta['sha256']:
                raise ValueError('Arquivo parlamentar divergente')
            shutil.copy2(src,cache/name)
    stamp=audit.get('parliamentChecked') or audit.get('localChecked') or audit['time']
    datetime.fromisoformat(stamp)
    (cache/'camara-anterior.txt').write_text(stamp)
    print('::warning::Câmara indisponível. Última conferência na origem: '+stamp)
