"""Gera uma prévia da interface local usando apenas dados já publicados."""
import hashlib
import json
import shutil
import subprocess
from preparar_publicacao import FRONT, build, check, encode, load, root

BRANCH = 'refs/remotes/origin/deploy/website'
DATA = ('archiveDocs', 'pendingCollections', 'packagedReview', 'portalCheck',
        'portalRuns', 'daeReport', 'transferenciasPix', 'entityReport',
        'pressMatches', 'indirectReport', 'recordAudit', 'recordRuns', 'repassesDados')


def preview():
    revision = subprocess.check_output(['git', 'rev-parse', '--verify', BRANCH], cwd=root, text=True).strip()
    def read(name):
        return subprocess.check_output(['git', 'show', revision + ':public/' + name], cwd=root)

    manifest = json.loads(read('conferencia.json'))
    raw = read('index.html')
    check(hashlib.sha256(raw).hexdigest() == manifest['arquivos']['index.html'],
          'O HTML da publicação não corresponde ao manifesto')
    public = raw.decode('utf8')
    page = build(load(public, 'snapshot'))
    # Importa valores JSON, nunca executa scripts copiados do site.
    for name in DATA:
        load(page, name)
        anchor = 'const ' + name + ' = '
        a = page.index(anchor) + len(anchor)
        b = page.index(';\n', a)
        page = page[:a] + encode(load(public, name)) + page[b:]
    dest = root / 'build' / 'previa'
    dest.mkdir(parents=True, exist_ok=True)
    for name in ('historico.js', 'legislaturas.js', 'plano-governo-2025-2028.pdf'):
        shutil.copyfile(FRONT / name, dest / name)
    for folder in ('legislaturas', 'prefeitos'):
        shutil.copytree(FRONT / folder, dest / folder, dirs_exist_ok=True)
    (dest / 'index.html').write_text(page, encoding='utf8', newline='\n')
    print('Prévia local em build/previa. Dados da publicação de', manifest['gerado'])


if __name__ == '__main__':
    preview()
