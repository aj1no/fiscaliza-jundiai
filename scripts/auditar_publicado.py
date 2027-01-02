import hashlib
import json
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote

DOMAIN='https://fiscalizajundiai.com.br/'
REPO='https://github.com/aj1no/fiscaliza-jundiai.git'

def fetch(name):
    return subprocess.check_output(['curl','--compressed','-fsS','--retry','2','--max-time','30',
                                    DOMAIN+quote('' if name=='index.html' else name)],timeout=105)

def verify(manifest, read=fetch, now=None):
    info=json.loads(manifest)
    expected=info['arquivos']
    if 'index.html' not in expected or not expected:raise ValueError('Manifesto incompleto')
    if read('conferencia.json')!=manifest:raise ValueError('Manifesto diferente da versão publicada')
    def check(item):
        name,digest=item
        if hashlib.sha256(read(name)).hexdigest()!=digest:raise ValueError('Conteúdo divergente em '+name)
    with ThreadPoolExecutor(max_workers=5) as pool:
        list(pool.map(check,expected.items()))
    print(len(expected),'arquivos conferidos no domínio',info['gerado'],flush=True)
    now=now or datetime.now(timezone.utc)
    for key in ('financeiro','registros'):
        age=(now-datetime.fromisoformat(info['conferencia'][key])).total_seconds()
        if not -300<=age<=48*3600:raise ValueError('Conferência fora da janela de 48h: '+key)
    if info['conferencia'].get('camaraPendente'):
        print('::warning::Câmara com consulta anterior. Confira a data no painel.')

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as folder:
        subprocess.run(['git','clone','-q','--depth=1','--branch','deploy/website',REPO,folder],check=True,timeout=120)
        verify((Path(folder)/'public/conferencia.json').read_bytes())
