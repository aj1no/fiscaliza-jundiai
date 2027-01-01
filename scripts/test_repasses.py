import json, unittest
from repasses import municipal, reconcile

def sample(code, value):
    return dict(rubrica_receita=int(code.ljust(15,'0')),descricao='Teste',orcado=0,arrecadado=value)

class Transferencias(unittest.TestCase):
    def setUp(self):
        self.rows=[sample(k,90) for k in ['17','171','1711']]+[
            sample('171151110101001',100),sample('171151110190001',-10),sample('24',0)]

    def test_liquido(self):
        result=municipal(json.dumps(self.rows).encode(),2026)
        self.assertEqual(sum(x['amount'] for x in result['rows']),9000)
        self.assertEqual(len(result['rows']),2)

    def test_divergencia(self):
        self.rows[3]['arrecadado']=100.01
        with self.assertRaises(ValueError):municipal(json.dumps(self.rows).encode(),2026)

    def test_repeticao(self):
        with self.assertRaises(ValueError):municipal(json.dumps(self.rows*2).encode(),2026)

    def test_vinculo(self):
        row=dict(code='172450010108009',name='SES/EMENDA 2025.274.67668/EXAMES',amount=10000000)
        for city,paid,num,expected in [([row],10000000,'2025.274.67668',True),([row],10000001,'2025.274.67668',False),
                                        ([row,row],10000000,'2025.274.67668',False),([row],10000000,'2025.274.6766',False),
                                        ([row],None,'2025.274.67668',False)]:
            sp=dict(number=num,paid=paid)
            reconcile(dict(rows=city),dict(rows=[sp]))
            self.assertEqual('code' in sp,expected)
