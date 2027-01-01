import unittest
from legislaturas import roster, PROFILE


class Gallery(unittest.TestCase):
    def setUp(self):
        self.term=dict(id="18",items=[dict(id=1,mandato="Suplente"),dict(id=1,mandato="Titular")])
        self.gallery=dict(filters=dict(num_legislatura_sel="18"),alerta=None,
            grupos=dict(inativos=[],suplentes=[],titulares=[dict(id="1",parlamentar_href=PROFILE+"1",url_foto="")]))

    def test_duas_funcoes_uma_pessoa(self):
        self.term["items"].append(self.term["items"][0])
        result=roster(self.term,self.gallery,18)
        self.assertEqual(list(result),[1])
        self.assertEqual(result[1][1],"Titular/Suplente")

    def test_legislatura_incorreta(self):
        self.gallery["filters"]["num_legislatura_sel"]="17"
        with self.assertRaises(ValueError):
            roster(self.term,self.gallery,18)

    def test_falta_pessoa(self):
        self.term["items"].append(dict(id=2,mandato="Suplente"))
        with self.assertRaises(ValueError):
            roster(self.term,self.gallery,18)
