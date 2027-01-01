import sqlite3
import unittest
from acervo import collect, validate, PRESS, COUNCIL


class TestAcervo(unittest.TestCase):
    def setUp(self):
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.executescript("""
            CREATE TABLE documentos_brutos(id,fonte,tipo_documento,titulo,url_origem,
                data_publicacao,data_coleta,hash_arquivo,status_processamento);
            CREATE TABLE sessoes(id,titulo,url_origem,data,completa);
            INSERT INTO sessoes VALUES(1,'Sessão','https://sapl.jundiai.sp.leg.br/consultas/sessao_plenaria/1','2026-01-01',1);
            INSERT INTO sessoes VALUES(2,'Incompleta',NULL,NULL,0);
            INSERT INTO documentos_brutos VALUES(1,'imprensa_oficial','edicao_imprensa_oficial',
                'Edição','https://imprensaoficial.jundiai.sp.gov.br/1.pdf','2026-01-01',
                '2026-01-02',hex(zeroblob(32)),'processado');
            INSERT INTO documentos_brutos VALUES(2,'portal_transparencia','remuneracao_servidores',
                'Fora do catálogo',NULL,NULL,NULL,NULL,'processado');
        """)
        self.rows = collect(db)

    def test_fontes(self):
        self.assertEqual(validate(self.rows), {PRESS: 1, COUNCIL: 1})

    def test_fonte_ausente(self):
        with self.assertRaises(ValueError):
            validate(self.rows[:1])

    def test_link_duplicado(self):
        with self.assertRaises(ValueError):
            validate(self.rows + self.rows)

    def test_link_externo(self):
        self.rows[0]['url_origem'] = 'https://example.org/1.pdf'
        with self.assertRaises(ValueError):
            validate(self.rows)
