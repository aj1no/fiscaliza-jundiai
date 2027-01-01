import sqlite3
import unittest

from fila_equivalencias import pages
from referencias_revisao import PORTAL, PUBLIC, additions


class TestReferencias(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(':memory:')
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        self.db.executescript("""
            CREATE TABLE contratos(id,url_origem,fornecedor_id,tipo,numero,ano,
                                   processo_sei,modalidade,licitacao_numero,licitacao_ano);
            CREATE TABLE fornecedores(id,nome);
            CREATE TABLE empenhos(contrato_id,numero,ano,observacao);
            CREATE TABLE documentos_brutos(id,titulo,url_origem,hash_arquivo,fonte,status_processamento);
            CREATE TABLE documento_paginas(id,documento_id,pagina);
            CREATE VIRTUAL TABLE documento_paginas_fts USING fts5(texto);
        """)
        self.db.execute("INSERT INTO documentos_brutos VALUES(1,'Edição',?,'hash','imprensa_oficial','processado')",
                        (PUBLIC+'edicao.pdf',))
        for n in (1,2):
            self.db.execute('INSERT INTO contratos VALUES(?,?,1,1,?,2026,NULL,NULL,NULL,NULL)',
                            (n,PORTAL+'contrato='+str(n),n))

    def add_page(self, text):
        i = self.db.execute('INSERT INTO documento_paginas_fts VALUES(?)',(text,)).lastrowid
        self.db.execute('INSERT INTO documento_paginas VALUES(?,1,?)',(i,i))

    def test_contrato(self):
        self.db.execute("INSERT INTO empenhos VALUES(1,7,2026,'CT 1/2025 CT 2/2026 EMP 6/2026 NE 7/2026')")
        self.assertFalse(additions(self.db,pages))
        self.db.execute("INSERT INTO empenhos VALUES(1,8,2026,'CT 001/2026 CT 1/2026')")
        items = additions(self.db,pages)
        self.assertEqual([i['target'] for i in items],['CONTRATO'])

    def test_empenho(self):
        self.db.execute("INSERT INTO empenhos VALUES(1,7,2026,'EMP.ESTIM.')")
        self.db.execute("INSERT INTO empenhos VALUES(2,8,2026,'EMPENHO ESTIMADO')")
        self.assertFalse(additions(self.db,pages))
        self.db.execute("INSERT INTO empenhos VALUES(1,9,2026,'EMPENHO ESTIMADO')")
        self.assertEqual(additions(self.db,pages)[0]['group'],'Empenhos')

    def test_fornecedor(self):
        self.db.execute("INSERT INTO fornecedores VALUES(1,'EXEMPLO TRANSP. LTDA')")
        for text in ('EXEMPLO TRANSPORTES','EXEMPLO TRANSPORTES LTDA - ME','OUTRO TRANSPORTES LTDA'):
            self.add_page(text)
        self.assertFalse(additions(self.db,pages))
        self.add_page('EXEMPLO TRANSPORTES LTDA')
        self.assertEqual(additions(self.db,pages)[0]['full']['page'],4)

    def test_definicao(self):
        self.add_page('Termo de Referência TR')
        self.add_page('Nota de Empenho (NE)')
        self.assertFalse(additions(self.db,pages))
        self.add_page('Termo de Referência (TR)')
        self.add_page('Termos de Referência (TR)')
        items = additions(self.db,pages)
        self.assertEqual(len(items),2)
        self.assertTrue(all(i['ambiguous'] for i in items))
