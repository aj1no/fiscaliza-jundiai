import io
import json
import unittest
import zipfile
import hashlib
from preparar_railway import verify
from preparar_publicacao import protect
from extract import CORE, integrity


def distribution():
    # Fixture mínima e reproduzível. O pacote real é verificado à parte.
    files = {name: name.encode() for name in CORE}
    stamp = '2026-12-31T12:00:00-03:00'
    html = '<meta charset="UTF-8"><body><script>const packagedReview = "' + stamp + '";'
    digests = []
    for name in ('historico.js', 'legislaturas.js'):
        digest = integrity(files[name])
        digests.append(digest)
        html += f"script.integrity='{digest}';script.src='{name}';"
    files['index.html'] = protect(html + '</script></body>', digests).encode()
    hashes = {k: hashlib.sha256(v).hexdigest() for k, v in files.items()}
    files['conferencia.json'] = json.dumps(dict(gerado=stamp, arquivos=hashes)).encode()
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        for name, data in files.items():
            z.writestr(name, data)
    return zipfile.ZipFile(buf)


class RailwayTest(unittest.TestCase):
    def test_distribution(self):
        with distribution() as z:
            self.assertTrue(verify(z)['gerado'])

    def test_modified_or_private(self):
        with distribution() as z:
            original = {p:z.read(p) for p in z.namelist()}
        for name in ('index.html', '../index.html', '.env', 'fiscaliza.db'):
            with self.subTest(name=name):
                data = original.copy()
                data[name] = b'alterado'
                if name not in original:
                    manifest = json.loads(data['conferencia.json'])
                    manifest['arquivos'][name] = hashlib.sha256(data[name]).hexdigest()
                    data['conferencia.json'] = json.dumps(manifest).encode()
                buf = io.BytesIO()
                with zipfile.ZipFile(buf,'w') as temp:
                    for path,raw in data.items():
                        temp.writestr(path,raw)
                with zipfile.ZipFile(buf) as changed, self.assertRaises(ValueError):
                    verify(changed)
