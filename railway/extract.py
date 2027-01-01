"""Confere a distribuição web e prepara exclusivamente os arquivos públicos."""
import base64
import gzip
import hashlib
import json
from pathlib import Path
import re
import sys
import zipfile

CORE = {
    'index.html', 'legislaturas.js', 'historico.js', 'plano-governo-2025-2028.pdf',
    'vereadores/cardume-patricia.jpg', 'vereadores/cardume-carol.jpg',
    *(f'prefeitos/{name}.jpg' for name in ('bigardi','machado','martinelli','haddad','fossen'))
}


def require(ok, message):
    if not ok:
        raise ValueError(message)


def integrity(raw):
    return 'sha256-' + base64.b64encode(hashlib.sha256(raw).digest()).decode()


def verify(archive):
    names = archive.namelist()
    require(len(names) == len(set(names)) and len(names) <= 2000, 'Entradas repetidas ou em excesso')
    require(sum(p.file_size for p in archive.infolist()) < 100_000_000, 'Pacote grande demais')
    info = json.loads(archive.read('conferencia.json'))
    hashes = info['arquivos']
    require(set(names) == set(hashes) | {'conferencia.json'} and 'conferencia.json' not in hashes,
            'Manifesto incompleto')
    require(CORE <= hashes.keys(), 'Use o ZIP web completo')
    for name, digest in hashes.items():
        require(name in CORE or re.fullmatch(r'legislaturas/[0-9]+\.webp', name),
                'Caminho não autorizado: ' + name)
        require(hashlib.sha256(archive.read(name)).hexdigest() == digest, 'Arquivo alterado: ' + name)
    html = archive.read('index.html').decode('utf8').replace('\r\n', '\n')
    require('const packagedReview = "' + info['gerado'] + '";' in html, 'Data divergente')
    policy = re.search(r'<meta http-equiv="Content-Security-Policy" content="([^"]+)">', html)
    require(policy and 'connect-src https://cloudflareinsights.com/cdn-cgi/rum;' in policy[1]
            and policy[1].endswith(' https://static.cloudflareinsights.com/beacon.min.js'), 'Política de conteúdo inesperada')
    require(re.findall(r'<script[^>]*\bsrc="([^"]+)"',html)==['https://static.cloudflareinsights.com/beacon.min.js']
            and html.count('data-cf-beacon')==1, 'Verifique a instalação de métricas')
    scripts = re.findall(r'<script>(.*?)</script>', html, re.S)
    require(scripts and all(integrity(s.encode()) in policy[1] for s in scripts),
            'Verifique os scripts incorporados')
    for name in ('historico.js', 'legislaturas.js'):
        sri = integrity(archive.read(name))
        require(sri in policy[1] and f"integrity='{sri}';script.src='{name}'" in html,
                'Histórico incompatível: ' + name)
    return info


def extract(source, output):
    with zipfile.ZipFile(source) as z:
        info = verify(z)
        output.mkdir(parents=True, exist_ok=False)
        for name in z.namelist():
            path = output / name
            path.parent.mkdir(exist_ok=True)
            raw = z.read(name)
            path.write_bytes(raw)
            if path.suffix in ('.html','.js','.json'):
                path.with_suffix(path.suffix+'.gz').write_bytes(gzip.compress(raw, compresslevel=6, mtime=0))
        print('Pacote verificado', info['gerado'], len(info['arquivos']), 'arquivos')


if __name__ == '__main__':
    extract(Path(sys.argv[1]), Path(sys.argv[2]))
