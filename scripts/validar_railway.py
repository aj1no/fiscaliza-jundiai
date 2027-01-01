"""Testa o mesmo diretório e Dockerfile usados no Railway, sem fazer deploy."""
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import time
import urllib.error
import urllib.request
import zipfile

SERVICE = Path(__file__).resolve().parents[1] / 'railway'


def docker(*args):
    return subprocess.check_output(['docker', *args], text=True).strip()


def require(result, message):
    if not result:
        raise RuntimeError(message)


def check(base):
    def get(path, **headers):
        request = urllib.request.Request(base + path, headers=headers)
        with urllib.request.urlopen(request, timeout=15) as response:
            return response.headers, response.read()

    with zipfile.ZipFile(SERVICE/'site.zip') as archive:
        info = json.loads(archive.read('conferencia.json'))
        _, health = get('/healthz', Host='healthcheck.railway.app')
        require(health.strip() == b'ok', 'Falha no healthcheck')
        _, metadata = get('/conferencia.json')
        require(json.loads(metadata) == info, 'Manifesto incorreto')
        for path,digest in info['arquivos'].items():
            headers,raw = get('/'+path)
            require(hashlib.sha256(raw).hexdigest() == digest, path)
            require(headers.get('X-Content-Type-Options') == 'nosniff', 'Cabeçalhos ausentes')
        headers,compressed = get('/', **{'Accept-Encoding':'gzip','Via':'1.1 railway'})
        require(headers.get('Content-Encoding')=='gzip', 'Compressão inativa')
        require(gzip.decompress(compressed)==archive.read('index.html'), 'Página inicial divergente')
        for path in ('/.env','/.git/config','/site.zip','/historico.js.gz','/Dockerfile',
                     '/backend/data/fiscaliza.db','/extract.py','/api/docs','/railway.json'):
            try:
                get(path)
            except urllib.error.HTTPError as exc:
                if exc.code == 404:
                    continue
                raise
            raise RuntimeError('Rota indevida: '+path)
    print(f"OK · {len(info['arquivos'])} arquivos · HTML gzip {len(compressed):,} bytes")


def main():
    image = docker('build', '--quiet', str(SERVICE)).splitlines()[-1]
    cid = docker('run','--rm','-d','-e','PORT=8593','-p','127.0.0.1::8593',image)
    try:
        base = 'http://' + docker('port',cid,'8593/tcp')
        require(int(docker('exec',cid,'id','-u'))!=0, 'Servidor com privilégios de root')
        for _ in range(30):
            try:
                with urllib.request.urlopen(base+'/healthz',timeout=2):
                    break
            except OSError:
                time.sleep(.25)
        check(base)
    finally:
        docker('stop','--time','2',cid)


if __name__=='__main__':
    main()
