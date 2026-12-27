import unittest
from bs4 import BeautifulSoup
from coletar_dae import BASE, bids, budget, links


class TestDAE(unittest.TestCase):
    def test_budget(self):
        text = """ORÇAMENTO DE INVESTIMENTOS
57 - DAE S/A
7001 - REDE
4.4.90.51.00
1.000,20
4.4.90.51.00
2,30
7002 - DEPÓSITO
4.4.90.51.00
0,01
TOTAL
1.002,51
"""
        report = budget(text)
        self.assertEqual(report['total'],100251)
        self.assertEqual(report['actions'][0][2],100250)
        with self.assertRaises(ValueError):
            budget(text.replace('1.002,51','1.002,50'))
        with self.assertRaises(ValueError):
            budget(text.replace('DAE','outro'))

    def test_links(self):
        html = """<a href="/a.pdf">Contrato</a><a href="/a.pdf">Repetido</a>
        <a href="javascript:void(0)">Não</a>
        <a href="https://intranet.daejundiai.com.br/b.pdf">Interno</a>"""
        self.assertEqual(links(BeautifulSoup(html,'html.parser')),
                         [['Contrato','https://daejundiai.com.br/a.pdf']])

    def test_bid(self):
        html = """<p>Encerradas</p><p>Licitação: 001<br>Processo nº: 002/2026<br>Objeto: Água</p>
        <p><a href="/a.pdf">Edital</a></p>"""
        row, = bids(BeautifulSoup(html,'html.parser'),'Pregão',BASE)
        self.assertEqual(row['text'],'Água')
        self.assertEqual(row['process'],'002/2026')
        self.assertEqual(row['files'][0][0],'Edital')
        with self.assertRaises(ValueError):
            bids(BeautifulSoup('<p>Licitação: 002</p>','html.parser'),'Pregão',BASE)
