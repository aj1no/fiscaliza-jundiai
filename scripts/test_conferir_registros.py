import unittest
from unittest.mock import patch
import conferir_registros as cr


class Documentos(unittest.TestCase):
    def setUp(self):
        self.doc = dict(id=7, tipo_documento='contrato', ano_referencia=2026,
                        numero_contrato='12', fornecedor='Loja', valor_atual_contrato=15.42)
        self.raw = dict(numero_contrato='12', nome_fornecedor='Loja', valor_atual_contrato=15.42)

    def check(self, rows):
        trace = {}
        with patch.object(cr, 'documents', side_effect=[([], [], [], []), ([], rows, [], [])]):
            result = cr.check_docs(None, [self.doc], trace)
        return result[5], trace

    def test_linhas_repetidas(self):
        result, trace = self.check([self.raw, self.raw])
        self.assertEqual((result['count'], result['source'], result['extra']), (1, 2, 0))
        self.assertEqual(trace[7][:2], ['contrato2026_0.json', [1, 2]])

    def test_centavo_divergente(self):
        result, trace = self.check([dict(self.raw, valor_atual_contrato=15.43)])
        self.assertEqual(result['pending'], [7])
        self.assertFalse(trace)

    def test_identificador_repetido(self):
        with self.assertRaises(ValueError):
            cr.check_docs(None, [self.doc, self.doc])

    def test_mesmo_id_conteudo_distinto(self):
        self.assertNotEqual(cr.document_hash(self.doc), cr.document_hash(dict(self.doc, fornecedor='Outro')))


class Votacoes(unittest.TestCase):
    def setUp(self):
        self.source = dict(href=cr.sapl+'consultas/materia/materia_mostrar_proc?cod_materia=MTI=',
                           ementa='Teste', sim='1', nao='1', abstencao='0', _source='vote2025_1.json', _row=32)
        self.local = dict(marks='01', text='Teste', bill=12)

    def test_sem_inferir_voto(self):
        data = dict(self.local, marks='55')
        self.assertEqual(cr.vote_trace(self.source, data), ['vote2025_1.json', 32, True])
        self.assertEqual(data['marks'], '55')

    def test_placar_incompativel(self):
        for marks in ['00', '05']:
            with self.assertRaises(ValueError):
                cr.vote_trace(dict(self.source, sim='2'), dict(self.local, marks=marks))

    def test_ficha_e_texto(self):
        self.assertFalse(cr.vote_trace(self.source, self.local)[2])
        for field in [dict(bill=13), dict(text='Outro')]:
            with self.assertRaises(ValueError):
                cr.vote_trace(self.source, dict(self.local, **field))
