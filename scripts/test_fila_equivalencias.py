import sqlite3
import unittest
from unittest.mock import patch

from fila_equivalencias import PUBLIC, collect, expanded, patterns


class TestFila(unittest.TestCase):
    def test_contexto(self):
        self.assertIsNone(patterns('SECR. MUN. DE EDUCAÇÃO'))
        self.assertIsNone(patterns('EMPRESA DE INFRAEST. LTDA'))
        label = 'SECR. MUN. DE INFRAEST. E SERVIÇOS PÚBLICOS'
        words = patterns(label)[2]
        self.assertTrue(expanded(words, 'Secretaria Municipal de Infraestrutura e Serviços Públicos'))
        self.assertFalse(expanded(words, 'Secretária Municipal de Infraestrutura e Serviços Públicos'))
        self.assertFalse(expanded(words, 'Secretaria Municipal de Infraestrutura e Serviços Gerais'))
        with patch('fila_equivalencias.aliases', return_value=(None, {
            'SECR MUN DE INFRAEST E SERVICOS PUBLICOS': 'APROVADA'
        })):
            self.assertIsNone(patterns(label))

    def test_paginas(self):
        db = sqlite3.connect(':memory:')
        self.addCleanup(db.close)
        db.executescript("""
            CREATE TABLE despesas(secretaria);
            CREATE TABLE documentos_brutos(id,titulo,url_origem,hash_arquivo,fonte,status_processamento);
            CREATE TABLE documento_paginas(id,documento_id,pagina);
            CREATE VIRTUAL TABLE documento_paginas_fts USING fts5(texto);
        """)
        db.execute("INSERT INTO documentos_brutos VALUES (1,'Edição',?,'hash','imprensa_oficial','processado')",
                   (PUBLIC+'edicao.pdf',))
        label = 'UNIDADE DE GESTÃO DE NEG. JURÍDICOS'
        db.execute('INSERT INTO despesas VALUES (?)', (label,))
        for i, name in enumerate([label, 'Negócios', 'Negócios', 'Negócio'], 1):
            db.execute('INSERT INTO documento_paginas VALUES (?,1,?)', (i,i))
            db.execute('INSERT INTO documento_paginas_fts VALUES (?)',
                       (label if i==1 else label.replace('NEG.',name),))
        items = collect(db)
        self.assertEqual(len(items), 2)
        self.assertTrue(all(i['ambiguous'] and i['short']['page']==1 for i in items))
        self.assertNotEqual(items[0]['id'], items[1]['id'])
        db.execute("UPDATE documentos_brutos SET url_origem='https://example.org/file.pdf'")
        self.assertEqual(collect(db), [])
