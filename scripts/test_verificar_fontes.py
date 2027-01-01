import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from conferir_portal import mark_attempt, query, compare_actions
from preparar_publicacao import audit, finance, load
from verificar_fontes import latest, same, extract
from modo_coleta import somente_arquivos


class TestConferencia(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)

    def test_sem_consulta_online_na_reproducao(self):
        with somente_arquivos(), patch('subprocess.check_output') as download:
            with self.assertRaises(FileNotFoundError):
                query(self.folder,'PMJ',2026,'paid')
            download.assert_not_called()

    def test_tentativa_interrompida_nao_usa_dia_anterior(self):
        for day in ['20261227-081500-000000','20261228-081500-000000']:
            (self.folder/day).mkdir()
        (self.folder/'objetos').mkdir()
        self.assertEqual(latest(self.folder).name,'20261228-081500-000000')
        with self.assertRaises(ValueError):
            extract(latest(self.folder),self.folder/'destino')

    def test_sinalizacao_isolada_por_rotina(self):
        js=self.folder/'coleta.js'
        view=self.folder/'previa.html'
        js.write_text('const pendingCollections = {};\n',encoding='utf8')
        view.write_text('<script>'+js.read_text()+'</script>',encoding='utf8')
        for kind in ('finance','records'):
            mark_attempt(self.folder,view,kind,True)
        mark_attempt(self.folder,view,'records',False)
        html=view.read_text(encoding='utf8')
        self.assertEqual(list(load(html,'pendingCollections')),['finance'])
        with self.assertRaisesRegex(ValueError,'interrompida'):
            audit(html,None)
        mark_attempt(self.folder,view,'finance',False)
        self.assertFalse(load(view.read_text(encoding='utf8'),'pendingCollections'))

    def test_mesma_soma_nao_basta(self):
        with self.assertRaises(ValueError):
            same([100,300],[101,299],'valores por secretaria')

    def test_acao_sem_pagamento_com_orcamento(self):
        row=dict(label='Fundo',budget=200000,paid=0,booked=0,checked=0)
        batch=dict(rows=[row],value=0)
        src=dict(revenue=dict(value=0),actions=batch,paid=batch)
        total=dict(dotacao=2000,total_pago=0,total_empenhado=0,total_liquidado=0)
        data=dict(despesa=total,receita=dict(valor_arrecadado_coletado=0),acoes=[])
        with self.assertRaises(ValueError):
            finance(data,src,True)
        data['acoes']=[dict(total,descricao='Fundo')]
        finance(data,src,True)
        data['acoes'][0]['dotacao']=1999.99
        with self.assertRaises(ValueError):
            finance(data,src,True)

    def test_mesmo_pagamento_liquidacao_diferente(self):
        row = dict(budget=500,booked=400,checked=300,paid=200)
        batch = dict(rows=[row],value=200,url='fonte',sha256='hash',time='data')
        self.assertEqual(compare_actions(batch,batch)['count'],1)
        with self.assertRaises(ValueError):
            compare_actions(batch,dict(batch,rows=[dict(row,checked=301)]))
