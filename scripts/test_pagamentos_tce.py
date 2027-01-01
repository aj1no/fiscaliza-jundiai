import json
import tempfile
import unittest
from datetime import date
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

from coletar_tce import NoRecords, validate, summarize
from pagamentos_tce import history, next_queries, refresh


class TestPagamentos(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder=Path(tmp.name)
        self.row=dict(orgao='Fundação Televisão Educativa de Jundiaí - TVE',
                      evento='Valor Pago',vl_despesa='120,35',mes='Janeiro',dt_emissao_despesa='25/01/2025')

    def test_pago_zero_nao_e_ausencia(self):
        rows=[self.row,dict(self.row,vl_despesa='-120,35'),
              dict(self.row,evento='Empenhado'),dict(self.row,orgao='Prefeitura')]
        self.assertEqual(summarize(rows),({'tvtec':0},{'tvtec':2}))

    def test_competencia(self):
        with self.assertRaises(NoRecords):
            validate(b'[]',2025,1)
        with self.assertRaises(ValueError):
            validate(json.dumps([self.row]),2025,2)
        self.assertEqual(validate(json.dumps([dict(self.row,mes='Fevereiro')]),2025,2)[0]['mes'],'Fevereiro')

    def test_cobertura(self):
        (self.folder/'2025-01.json').write_text(json.dumps([self.row]))
        years=history(self.folder,date(2026,3,10))['years']
        self.assertEqual(len(years[2025]),12)
        self.assertEqual(len(years[2026]),3)
        self.assertEqual(years[2025][0]['paid'],{'tvtec':12035})
        self.assertEqual(years[2025][1]['paid'],{})

    def test_rotacao(self):
        status={'2025-01':dict(checked='2025-03-01')}
        self.assertEqual(next_queries(self.folder,date(2025,3,2),status),[(2025,2),(2025,3)])

    @patch('pagamentos_tce.publish')
    @patch('pagamentos_tce.fetch')
    def test_limite(self,fetch,publish):
        fetch.side_effect=HTTPError('https://example.org',429,'limite',{},None)
        refresh(None,self.folder)
        self.assertEqual(fetch.call_count,1)
        self.assertEqual(json.loads((self.folder/'consultas.json').read_text())['2025-01']['state'],'limited')
        publish.assert_called_once()
