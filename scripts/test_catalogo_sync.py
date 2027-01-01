import tempfile
import unittest
from pathlib import Path
from conferir_registros import sync_catalog


class CatalogTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.cache = Path(folder.name)
        for name in ('contrato2026_0.json', 'receitas2026.json'):
            (self.cache/name).touch()
        self.old = dict(id=1,tipo_documento='contrato',numero_contrato=10,
            numero_empenho=0,fornecedor='ABC',secretaria='Área',valor_atual_contrato=10,
            objeto='Obra',url_origem='https://example.org/?secretaria=5&tipo_contrato=1')
        self.row = dict(ano_contrato='2026',numero_contrato=10,numero_empenho=100,
            nome_fornecedor='ABC Ltda',desc_dotacao='Área',valor_atual_contrato=10,
            desc_resu_contrato='Obra',codigo_Secretaria=5,tipo_contrato=1)

    def test_split(self):
        docs = [self.old]
        archive = []
        rows = [self.row,dict(self.row,numero_empenho=101),self.row]
        sync_catalog(docs,docs[:],rows,[],2026,self.cache,archive)
        self.assertEqual(archive,[self.old])
        self.assertEqual([(d['id'],d['numero_empenho']) for d in docs],[(2,100),(3,101)])

    def test_missing_or_mismatch(self):
        for rows in ([],[dict(self.row,valor_atual_contrato=11)],[dict(self.row,codigo_Secretaria=6)]):
            with self.assertRaises(ValueError):
                sync_catalog([self.old],[self.old],rows,[],2026,self.cache,[])

    def test_income(self):
        doc = dict(id=3,tipo_documento='receita_classificacao',url_origem='https://example.org/?rubrica=15',
            descricao='Receita',valor_orcado=200,valor_arrecadado=100)
        row = dict(rubrica_receita=15,descricao='Receita',orcado=200,arrecadado=125.25)
        prior = []
        sync_catalog([doc],[doc],[],[row],2026,self.cache,prior)
        self.assertEqual(prior[0]['valor_arrecadado'],100)
        self.assertEqual(doc['valor_arrecadado'],125.25)
        with self.assertRaises(ValueError):
            sync_catalog([doc],[doc],[],[row,row],2026,self.cache,[])
