import hashlib,json,unittest
from datetime import datetime,timezone,timedelta
from auditar_publicado import verify
from conferir_registros import sync_catalog,actuals_only

class Integrity(unittest.TestCase):
    def setUp(self):
        self.rows=[dict(descricao=name,orcado=0,arrecadado=v) for name,v in zip(
            ('TOTAL RECEITA ORÇAMENTÁRIA','TOTAL RECEITA EXTRA - ORÇAMENTÁRIA','TOTAL GERAL DAS RECEITAS'),(10,2,12))]
        self.doc=dict(id=42,tipo_documento='receita_classificacao',url_origem='?rubrica=12',
                      descricao='Teste',valor_arrecadado=0,valor_orcado=5)

    def sync(self):
        totals=[dict(id=i,tipo_documento='receita_classificacao',url_origem='',
                     descricao=x['descricao'],valor_arrecadado=x['arrecadado'],valor_orcado=0)
                for i,x in enumerate(self.rows)]
        docs=[self.doc,*totals]
        changed=[]
        sync_catalog(docs,docs[:],[],self.rows,2026,None,changed)
        self.assertEqual((docs,changed),(totals,[self.doc]))

    def test_forecast_only(self):
        self.sync()

    def test_never_drop_collected(self):
        self.doc['valor_arrecadado']=1
        with self.assertRaises(ValueError):self.sync()

    def test_partial_forecasts_block_retirement(self):
        self.rows[0]['orcado']=3
        with self.assertRaises(ValueError):self.sync()

    def test_totals(self):
        self.rows[-1]['arrecadado']=12.01
        with self.assertRaises(ValueError):actuals_only(self.rows)

    def test_works(self):
        from obras import payments
        project=dict(num=12,year=2026,company='Empresa A',entries={'1-2026':dict(date='20/03/2026',value=500)})
        row=dict(evento='Empenhado',dt_emissao_despesa='20/03/2026',vl_despesa='5,00',
                 nm_fornecedor='Empresa B',id_fornecedor='CNPJ - PESSOA JURÍDICA - 11222333000181')
        events=[('2026-03',1,row)]
        def read():
            return payments([project],{'1-2026':events})['12/2026']
        self.assertEqual(read(),[])
        events.append(('2026-03',2,dict(row,evento='Valor Liquidado')))
        self.assertEqual(read(),[])
        paid=dict(row,evento='Valor Pago',vl_despesa='4,01')
        events.append(('2026-03',3,paid))
        self.assertEqual(read()[0]['amount'],401)
        self.assertTrue(read()[0]['different'])
        paid['vl_despesa']='5,01'
        with self.assertRaises(ValueError):read()
        paid.update(vl_despesa='1,00',id_fornecedor='CNPJ - PESSOA JURÍDICA - 11222333000182')
        with self.assertRaises(ValueError):read()
        row['dt_emissao_despesa']='21/03/2026'
        with self.assertRaisesRegex(ValueError,'Empenho divergente'):read()

    def test_publication(self):
        now=datetime.now(timezone.utc)
        files={'index.html':b'home','dados.js':b'123'}
        manifest=json.dumps(dict(gerado=now.isoformat(),arquivos={k:hashlib.sha256(v).hexdigest() for k,v in files.items()},
                                 conferencia=dict(financeiro=now.isoformat(),registros=now.isoformat()))).encode()
        files['conferencia.json']=manifest
        verify(manifest,files.__getitem__,now)
        with self.assertRaises(ValueError):verify(manifest,files.__getitem__,now+timedelta(hours=49))
        for name in files:
            files[name]+=b'x'
            with self.assertRaises(ValueError):verify(manifest,files.__getitem__,now)
            files[name]=files[name][:-1]

if __name__=='__main__':unittest.main()
