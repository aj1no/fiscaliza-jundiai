import unittest
from bs4 import BeautifulSoup
from coletar_entidades import amounts, payments, procurement, HOME


class TestEntidades(unittest.TestCase):
    def test_dre(self):
        text = """Em reais
2025 2024
RECEITA OPERACIONAL BRUTA 10.000 20.000
Deduções e Abatimentos (1.000) (2.000)
RECEITA OPERACIONAL LÍQUIDA 9.000 18.000
LUCRO LÍQUIDO/PREJUÍZO DO EXERCÍCIO (250) 900
Lucro Líquido do Exercício (250) 900"""
        self.assertEqual(amounts(text),dict(net=[900000,1800000],result=[-25000,90000]))
        for old,new in [('9.000','9.001'),('2025 2024','2024 2025'),('Exercício (250)','Exercício (251)')]:
            with self.assertRaises(ValueError):
                amounts(text.replace(old,new))

    def test_pagamentos(self):
        row=dict(orgao='FUNDAÇÃO MUNICIPAL DE AÇÃO SOCIAL - FUMAS',evento='Valor Pago',
                 id_fornecedor='CNPJ - PESSOA JURÍDICA - 11222333000181',vl_despesa='125,01')
        other=[dict(row,orgao='PREFEITURA'),dict(row,evento='Empenhado'),dict(row,evento='Valor Liquidado')]
        self.assertEqual(payments([row,dict(row,id_fornecedor='PESSOA FÍSICA',vl_despesa='0,03'),*other]),
                         dict(value=12504,count=2,identified=12501))
        with self.assertRaises(ValueError):
            payments(other)

    def test_compras(self):
        html="""<div class="the-content"><div class="wp-block-group__inner-container">
        <p>RCE 02/2026<br>SEI CIJ.0123/2026<br>Objeto: Redes</p>
        <a href="https://cijun.sp.gov.br/wp-content/uploads/x.pdf">Edital</a>
        <a href="https://example.com/test.pdf">Externo</a></div></div>"""
        item,=procurement(BeautifulSoup(html,'html.parser'),HOME)
        self.assertEqual(item['text'],'Redes')
        self.assertEqual(item['process'],'CIJ.0123/2026')
        self.assertEqual(len(item['files']),1)
        with self.assertRaises(ValueError):
            procurement(BeautifulSoup(html.replace('CIJ.','XXX.'),'html.parser'),HOME)
