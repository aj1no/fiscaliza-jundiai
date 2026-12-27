import unittest
from validar_cnpj import adjacent, cnpj, match, money


class TestCNPJ(unittest.TestCase):
    def test_digits(self):
        self.assertEqual(cnpj('12.ABC.345/01DE-35'),'12ABC34501DE35')
        self.assertEqual(cnpj('11.222.333/0001-81'),'11222333000181')
        for invalid in ('12ABC34501DE34','11111111111111','00000000000000',
                        '11.222.333/0001-80','1122233300018','123.456.789-00',None):
            self.assertIsNone(cnpj(invalid))

    def test_source(self):
        row = dict(id_fornecedor='CNPJ - PJ - 11222333000181',nm_fornecedor='Teste Ltda',
                   vl_despesa='12,34',dt_emissao_despesa='01/01/2026')
        emp = dict(nome='Teste Limitada',valor=12.34,data='2026-01-01')
        self.assertEqual(match(row,emp),('coincidente','11222333000181'))
        for diff in (dict(nome='Outra Ltda'),dict(valor=12.35),dict(data='2026-01-02')):
            self.assertIsNone(match(row,{**emp,**diff})[1])
        self.assertIsNone(match({**row,'id_fornecedor':'CPF - 11222333000181'},emp)[1])
        self.assertEqual(money('-0,03'),-3)
        with self.assertRaises(ValueError):
            money('1,333')

    def test_press(self):
        name='Teste Ltda'
        code='11222333000181'
        text='Teste Ltda. (CNPJ 11.222.333/0001-81)'
        self.assertTrue(adjacent(text,name,code))
        self.assertFalse(adjacent(text+' '+text,name,code))
        self.assertFalse(adjacent(text,'Outra Ltda',code))
        self.assertFalse(adjacent(text,name,'12ABC34501DE35'))
