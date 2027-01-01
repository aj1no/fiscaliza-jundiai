"""Publica exclusivamente a saída pública validada. Sem tokens no código ou no ZIP."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import zipfile
import hashlib
from datetime import datetime
from preparar_railway import SERVICE, verify

REMOTE = 'https://github.com/aj1no/fiscaliza-jundiai.git'
BRANCH = 'deploy/website'
URL = 'https://fiscalizajundiai.com.br/'
GIT = Path(os.environ.get('ProgramFiles','C:/Program Files'))/'Git/cmd/git.exe'


def git(folder,*args):
    return subprocess.check_output([str(GIT) if GIT.exists() else 'git',*args],cwd=folder,
        env=dict(os.environ,GIT_TERMINAL_PROMPT='0',GCM_INTERACTIVE='Never'),timeout=180,text=True).strip()


def publish(source):
    with zipfile.ZipFile(source) as archive, tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as temp:
        info=verify(archive)
        stamp=datetime.fromisoformat(info['gerado'])
        if not -60 <= time.time()-stamp.timestamp() <= 3600:
            raise ValueError('Gere um novo pacote antes de publicar')
        folder=Path(temp)
        git(folder,'-c','core.autocrlf=false','clone','--single-branch','--depth=1','-b',BRANCH,REMOTE,'.')
        public=folder/'public'
        original=json.loads((public/'conferencia.json').read_bytes())
        if stamp <= datetime.fromisoformat(original['gerado']):
            raise ValueError('Versão igual ou mais nova já publicada')
        paths=set(archive.namelist())
        if any(p.is_symlink() for p in folder.rglob('*')):
            raise ValueError('Link inesperado no repositório')
        for p in public.rglob('*'):
            if p.is_file() and p.relative_to(public).as_posix() not in paths|{'healthz','404.html','_headers'}:
                raise ValueError('Revisar arquivo fora do manifesto: '+p.name)
        for name in paths:
            p=public/name
            p.parent.mkdir(exist_ok=True,parents=True)
            p.write_bytes(archive.read(name))
        git(folder,'-c','core.autocrlf=false','add','--','public')
        for name,digest in info['arquivos'].items():
            if hashlib.sha256((public/name).read_bytes()).hexdigest()!=digest:
                raise ValueError(name)
        git(folder,'commit','-m','Atualiza painel conferido em '+info['gerado'])
        git(folder,'push','origin','HEAD:refs/heads/'+BRANCH)
        print('GitHub',git(folder,'rev-parse','HEAD'),flush=True)
        for attempt in range(36):
            try:
                def get(path):
                    return subprocess.check_output(['curl.exe' if os.name=='nt' else 'curl','-fsS',
                        '--max-time','25',URL+path],timeout=30)
                if json.loads(get('conferencia.json'))['gerado']==info['gerado']:
                    if hashlib.sha256(get('')).hexdigest()==info['arquivos']['index.html']:
                        print('Publicação verificada', info['gerado'],flush=True)
                        return
            except (ValueError,KeyError,subprocess.SubprocessError):
                pass
            time.sleep(10)
        raise RuntimeError('Git enviado, implantação não confirmada no domínio')


if __name__=='__main__':
    publish(SERVICE/'site.zip')
