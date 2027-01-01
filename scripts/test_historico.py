import json
import tempfile
import unittest
from pathlib import Path
from evidencias import archive, restore, blob
from historico import validate, root


class Evidencias(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.day = self.root/'dia'
        self.day.mkdir()
        self.raw = b'{"teste":1}\r\n'
        (self.day/'a.json').write_bytes(self.raw)

    def test_dedup_e_restauracao(self):
        archive(self.day)
        other = self.root/'outro'
        other.mkdir()
        (other/'b.json').write_bytes(self.raw)
        archive(other)
        self.assertEqual(len(list(self.root.rglob('*.gz'))), 1)
        dest = self.root/'recuperado'
        restore(other,dest)
        self.assertEqual((dest/'b.json').read_bytes(), self.raw)
        with self.assertRaises(FileExistsError):
            restore(other,dest)

    def test_falha_preserva_entrada(self):
        archive(self.day)
        digest = json.loads((self.day/'evidencias.json').read_bytes())['a.json'][0]
        blob(self.day,digest).write_bytes(b'invalido')
        other = self.root/'outro'
        other.mkdir()
        (other/'b.json').write_bytes(self.raw)
        with self.assertRaises(OSError):
            archive(other)
        self.assertEqual((other/'b.json').read_bytes(), self.raw)


class Historico(unittest.TestCase):
    def setUp(self):
        js = (root/'frontend'/'historico.js').read_text(encoding='utf8')
        self.rows = json.loads(js.split(' = ',1)[1].split(';\n',1)[0])

    def test_anos(self):
        validate(self.rows)
        with self.assertRaises(ValueError):
            validate(self.rows[1:])

    def test_url_de_outro_ano(self):
        self.rows[0]['paid']['url'] = self.rows[1]['paid']['url']
        with self.assertRaises(ValueError):
            validate(self.rows)

    def test_total_e_area(self):
        self.rows[0]['areas'][0][1] += 1
        with self.assertRaises(ValueError):
            validate(self.rows)

    def test_divergencia_de_acoes(self):
        ref = self.rows[0]['paid']['byAction']
        ref['totals']['paid'] += 1
        with self.assertRaises(ValueError):
            validate(self.rows)
        ref['differences'] = ['paid']
        validate(self.rows)

    def test_sem_valor(self):
        self.rows[0]['revenue']['value'] = 0
        with self.assertRaises(ValueError):
            validate(self.rows)

class Precos(unittest.TestCase):
    def test_serie_publicada(self):
        from ipca import indices
        from historico import render
        js = (root/'frontend'/'historico.js').read_text(encoding='utf8')
        rows = json.loads(js.split(' = ',1)[1].split(';\n',1)[0])
        prices = indices()
        self.assertEqual(prices['sums']['2025'], 8761010)
        self.assertEqual(render(rows,prices), js)

    def test_serie_incompleta_ou_incorreta(self):
        from ipca import ARCHIVE, summarize
        record = json.loads(ARCHIVE.read_text(encoding='utf8'))
        for change in ['mes','local','indice']:
            data = json.loads(record['raw'])
            series = data[0]['resultados'][0]['series'][0]
            if change=='mes':
                del series['serie']['202303']
            elif change=='local':
                series['localidade']['id']='35'
            else:
                series['serie']['200301']='0'
            with self.assertRaises(ValueError):
                summarize(json.dumps(data),record['date'])


class HistoricoCamara(unittest.TestCase):
    def test_fontes_e_somas(self):
        from camara_historico import stored, PDF
        from conferir_portal import compare_actions
        records = stored()
        self.assertEqual(sorted(records), ['2021','2022','2023','2024'])
        for year,row in records.items():
            compare_actions(row['paid'],row['actions'])
            self.assertEqual(bool(row.get('statement')), int(year)<=2022)
            if row.get('statement'):
                self.assertEqual(row['revenue']['url'],PDF.format(year)+'#page=1')
                self.assertEqual(row['actions']['url'],PDF.format(year)+'#page=2')
                self.assertEqual(len(row['actions']['rows']),3)
                self.assertEqual(row['paid']['value'],{'2021':2640699435,'2022':2923699975}[year])

    def test_coluna_invalida(self):
        from camara_historico import amount
        with self.assertRaises(ValueError):
            amount('Total 1.200,00 ausente', 'Total', 2)
