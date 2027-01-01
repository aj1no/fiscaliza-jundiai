import unittest
from datetime import datetime,timedelta
from preparar_publicacao import FRONT, finance, recent, protect, load

class PrePublicacao(unittest.TestCase):
    def setUp(self):
        self.row=dict(secretaria='Educação',valor_pago_coletado=1.10,valor_empenhado_coletado=2,valor_liquidado_coletado=1.2)
        self.data=dict(despesas=self.row.copy(),receitas=dict(valor_arrecadado_coletado=5),secretarias=[self.row])
        self.source=dict(paid=dict(rows=[dict(label='Educação',paid=110,checked=120,booked=200)],value=110),revenue=dict(value=500))

    def test_um_centavo_na_receita(self):
        finance(self.data,self.source,False)
        self.data['receitas']['valor_arrecadado_coletado']=5.01
        with self.assertRaises(ValueError):finance(self.data,self.source,False)

    def test_um_centavo_no_pagamento(self):
        self.row['valor_pago_coletado']=1.11
        with self.assertRaises(ValueError):finance(self.data,self.source,False)

    def test_janela_da_consulta(self):
        now=datetime.fromisoformat('2026-12-27T17:00:00-03:00')
        recent('27/12/2026',now)
        recent((now-timedelta(hours=48)).isoformat(),now)
        for delta in (timedelta(hours=-49),timedelta(hours=1)):
            with self.assertRaises(ValueError):recent((now+delta).isoformat(),now)

    def test_script_repetido(self):
        with self.assertRaises(ValueError):load('const sample = {};\n'*2,'sample')

    def test_politica_do_pacote(self):
        text=protect('<meta charset="UTF-8"><script>const x=1</script>')
        self.assertIn("connect-src 'none'",text)
        self.assertIn("script-src 'sha256-",text)

    def test_gerador_de_entidades(self):
        generated=(FRONT/'indireta.js').read_text(encoding='utf8').split(';\n',1)[1]
        template=(FRONT.parent/'scripts'/'indireta.js').read_text(encoding='utf8')
        self.assertEqual(generated.strip(),template.strip())
        self.assertIn('[data-tab="gestao"]',template)
        self.assertNotIn('[data-tab="documentos"]',template)
