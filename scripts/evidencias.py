"""Guarda as respostas de novas coletas por conteúdo, com restauração verificável."""
import gzip
import hashlib
import json
import os
import re
import tempfile
from pathlib import Path
from conferir_portal import atomic, encode


def blob(folder, digest):
    if not re.fullmatch('[a-f0-9]{64}', digest):
        raise ValueError('SHA-256 inválido')
    return folder.parent / 'objetos' / digest[:2] / (digest + '.gz')


def unpack(folder, digest):
    raw = gzip.decompress(blob(folder, digest).read_bytes())
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError('Evidência divergente')
    return raw


def archive(folder):
    # Chamado exclusivamente ao concluir uma nova execução diária bem-sucedida.
    manifest = folder / 'evidencias.json'
    if manifest.exists():
        raise FileExistsError(manifest)
    files = {}
    for path in sorted(folder.glob('*.json')):
        if path.is_symlink():
            continue
        modified = path.stat().st_mtime_ns
        raw = path.read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        target = blob(folder, digest)
        if not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=target.parent, delete=False) as tmp:
                tmp.write(gzip.compress(raw, compresslevel=4, mtime=0))
            Path(tmp.name).replace(target)
        if unpack(folder, digest) != raw:
            raise ValueError('Falha na verificação de ' + path.name)
        files[path.name] = [digest, modified]
    if not files:
        return
    atomic(manifest, encode(files))
    if json.loads(manifest.read_bytes()) != files:
        raise ValueError('Manifesto divergente')
    for name, (digest, _) in files.items():
        path = folder / name
        if path.read_bytes() == unpack(folder, digest):
            path.unlink()


def restore(folder, dest):
    files = json.loads((folder / 'evidencias.json').read_bytes())
    dest.mkdir(parents=True, exist_ok=False)
    for name, (digest, modified) in files.items():
        if Path(name).name != name or not name.endswith('.json') or ':' in name:
            raise ValueError('Nome de arquivo inválido')
        path = dest / name
        path.write_bytes(unpack(folder, digest))
        os.utime(path, ns=(modified, modified))


if __name__ == '__main__':
    import argparse
    cli = argparse.ArgumentParser(description='Recupera os JSONs em uma nova pasta')
    cli.add_argument('folder', type=Path)
    cli.add_argument('dest', type=Path)
    args = cli.parse_args()
    restore(args.folder, args.dest)
