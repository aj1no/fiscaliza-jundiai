"""Testes isolados da virada do exercício, sem rede ou dados publicados."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from conferir_portal import rollover, encode, revise_html, annual_batch
from preparar_publicacao import load, finance
from modo_coleta import somente_arquivos


def fixture(folder,org,year,month=12,value=25,delta=0):
    tag=org+str(year)
    suffix='' if month==12 else '-ate01'
    for mode in ['paid','actions','revenue']:
        row=dict(secretaria=1,descricao='Área de teste',pago=value+(delta if mode=='actions' else 0),
                 dotacao=500,liquidado=value,empenhado=value,data_inicio=f'01/01/{year}',
                 data_fim=f'31/{month:02}/{year}',soma=1)
        content=dict(retorno=[row],total_itens=1)
        if mode=='revenue':
            label='TOTAL GERAL DAS RECEITAS' if org=='camara' else 'TOTAL RECEITA ORÇAMENTÁRIA'
            content=[dict(descricao=label,arrecadado=100)]
        (folder/(tag+mode+suffix+'.json')).write_text(json.dumps(content),encoding='utf8')


class Exercise(unittest.TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder=Path(tmp.name)
        self.audit={}
        self.event={'time':'2027-01-01T08:15:00-03:00'}
        for org in ('PMJ','camara'):
            fixture(self.folder,org,2026)
            self.audit[org+'2026']=annual_batch(self.folder,org,2026)
            (self.folder/(org+'2027paid.json')).write_text('{"retorno":[],"total_itens":1}')
    def view(self):
        from contextlib import redirect_stdout
        from io import StringIO
        with somente_arquivos(), redirect_stdout(StringIO()):
            rollover(self.folder,self.audit,self.event)
        old={'/analytics/gold/financeiro?ano=2026':dict(ano=2026,secretarias=[{'secretaria':'Área de teste'}],despesas={},receitas={},metadados={}),
             '/analytics/camara/financeiro?ano=2026':dict(ano=2026,acoes=[{'descricao':'Área de teste'}],despesa={},receita={},metadados={})}
        html='const snapshot = '+encode(old)+';\nconst portalCheck = {};\n</script>'
        text=revise_html(html,self.audit,'const portalCheck = '+encode(self.audit)+';\n')
        snap=load(text,'snapshot')
        for route,data in snap.items():
            if 'financeiro?' in route:
                cam='/camara/' in route
                finance(data,self.audit[('camara' if cam else 'PMJ')+str(data['ano'])],cam)
        return [snap['/analytics/'+org+'/anos-disponiveis']['ano_padrao'] for org in ('gold','camara')]
    def test_empty(self):
        self.assertEqual(self.view(),[2026,2026])
        self.assertEqual(self.event['pendingYears'],{'PMJ':'waiting','camara':'waiting'})
    def test_budget_only(self):
        fixture(self.folder,'PMJ',2027,value=0)
        self.assertEqual(self.view(),[2026,2026])
    def test_city(self):
        fixture(self.folder,'PMJ',2027)
        self.assertEqual(self.view(),[2027,2026])
        self.assertFalse(self.event['periods'])
    def test_council(self):
        fixture(self.folder,'camara',2027)
        fixture(self.folder,'PMJ',2027,delta=0.01)
        self.assertEqual(self.view(),[2026,2027])
        self.assertEqual(self.event['pendingYears']['PMJ'],'review')
    def test_same_period(self):
        self.event['time']='2027-02-01T08:15:00-03:00'
        for org in ('PMJ','camara'):
            fixture(self.folder,org,2027)
            for year in [2026,2027]:fixture(self.folder,org,year,1,year-2000)
        self.assertEqual(self.view(),[2027,2027])
        for key in ['PMJ2027','camara2027']:
            rows=self.event['periods'][key]
            self.assertEqual([(r['year'],r['month'],r['paid']['value']) for r in rows],[(2026,1,2600),(2027,1,2700)])
            self.assertTrue(all('mes_final=1' in r['revenue']['url'] for r in rows))


if __name__=='__main__':unittest.main()
