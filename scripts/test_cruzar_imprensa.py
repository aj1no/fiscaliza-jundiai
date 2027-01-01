import sqlite3
import unittest

from cruzar_imprensa import (candidate, cents, compare, excerpts, identifiers, normalize,
                              process_key, run, supplier_match)


class TestImprensa(unittest.TestCase):
    def test_dicionario_por_contexto(self):
        self.assertEqual(normalize('Secr. Mun. de Saúde', 'orgao'),'SECRETARIA MUNICIPAL DE SAUDE')
        self.assertEqual(normalize('PMJ', 'fornecedor'),'PMJ')
        self.assertEqual(supplier_match('Escola de Educação Infantil Girassol Ltda ME',
                                        'Contratada E.E.I. GIRASSOL LTDA-ME.'),'equivalencia')
        self.assertFalse(supplier_match('Sol Ltda','Sol Nascente Ltda'))
        self.assertFalse(supplier_match('Flor de Maio LTDA','Flor de Maio LTDAx'))
        self.assertFalse(supplier_match('Empresa Azul','Empresa Verde'))

    def test_identificadores(self):
        self.assertEqual(list(identifiers('NE 178/2026 e T.A. 23/2025')),
                         [('EMPENHO',178,'2026'),('ADITIVO',23,'2025')])
        self.assertFalse(list(identifiers('NE sem número')))
        self.assertEqual(process_key('PMJ.0041418/2026'),process_key('41.418/2026'))
        self.assertIsNone(process_key('78'))
        self.assertIsNone(process_key(None))

    def test_processos_vizinhos(self):
        text='Processo SEI 0123/2025 R$ 12,10 Processo SEI 123/2026 R$ 12,11'
        piece=list(excerpts(text,(123,'2025')))[0][1]
        self.assertNotIn('12,11',piece)
        self.assertFalse(list(excerpts('Contrato 123/2025',(123,'2025'))))
        self.assertNotIn('100,00',next(excerpts('SEI 123/2025 ERRATA R$ 100,00',(123,'2025')))[1])

    def test_referencia_interna(self):
        text='Processo SEI 123/2025 Credenciamento nº 008/2026, processo SEI PMJ nº 16.876/2026. R$ 80,00'
        self.assertIn('80,00',next(excerpts(text,(123,'2025')))[1])
        self.assertFalse(list(excerpts(text,(16876,'2026'))))

    def test_valor_e_contrato(self):
        c=dict(ano=2026,numero=11,nome='Floresta LTDA',valor_original=1234.56)
        def match(s):
            return candidate(compare(c,{'passage':'Floresta LTDA '+s}))
        self.assertTrue(match('Contrato 11/2026 R$ 1.234,56'))
        self.assertFalse(match('Contrato 11/2026 R$ 1.234,55'))
        self.assertFalse(match('R$ 11.234,56'))
        self.assertFalse(match('Contrato 12/2026 R$ 1.234,56'))
        self.assertFalse(match('Contrato 11/2025 R$ 1.234,56'))
        self.assertFalse(match('1.234,56'))
        with self.assertRaises(ValueError):
            cents('1.001')

    def test_indice_e_ambiguidade(self):
        with sqlite3.connect(':memory:') as db:
            db.row_factory=sqlite3.Row
            db.executescript("""
                CREATE TABLE contratos(id,ano,tipo,numero,processo_sei,valor_original,url_origem,fornecedor_id);
                CREATE TABLE fornecedores(id,nome);
                CREATE TABLE documentos_brutos(id,titulo,url_origem,data_publicacao,hash_arquivo,fonte,status_processamento,paginas);
                CREATE TABLE documento_paginas(id,documento_id,pagina,texto);
                CREATE VIRTUAL TABLE documento_paginas_fts USING fts5(texto);
                INSERT INTO fornecedores VALUES(1,'Floresta LTDA');
                INSERT INTO contratos VALUES('2026-1-11',2026,1,11,'PMJ.0041418/2026',100,'portal',1);
                INSERT INTO documentos_brutos VALUES(1,'Edição 1','https://imprensaoficial.jundiai.sp.gov.br/a.pdf',
                    '2026-12-20','hash','imprensa_oficial','processado',1);
                INSERT INTO documento_paginas VALUES(1,1,3,'Processo SEI nº 41.418/2026 Floresta Ltda R$ 100,00');
                INSERT INTO documento_paginas_fts SELECT texto FROM documento_paginas;
            """)
            report,rows=run(db)
            self.assertEqual(report['contracts']['2026-1-11']['refs'][0]['page'],3)
            self.assertNotIn('Floresta',str(report))
            db.execute("INSERT INTO contratos VALUES('2026-1-12',2026,1,12,'41418/2026',100,'portal',1)")
            report,rows=run(db)
            self.assertFalse(report['contracts'])
            self.assertEqual([r[3] for r in rows],['trecho_compartilhado']*2)


if __name__=='__main__':
    unittest.main()
