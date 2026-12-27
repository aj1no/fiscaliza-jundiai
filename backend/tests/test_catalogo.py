import json
import unittest

from sqlalchemy.orm import Session

from app.database.database import criar_engine
from app.ingestion.conteudo_bruto import guardar
from app.models import models
from app.processors.catalogo import listar_catalogo


class TestCatalogo(unittest.TestCase):
    def setUp(self):
        engine = criar_engine("sqlite:///:memory:")
        self.addCleanup(engine.dispose)
        models.Base.metadata.create_all(engine)
        self.db = Session(engine)
        self.addCleanup(self.db.close)

    def test_cursor_sem_data_e_sem_repeticao(self):
        for i in [2, 7, 13]:
            self.db.add(models.DocumentoBruto(
                id=i, fonte="imprensa_oficial", titulo="Edição", ano_referencia=2025))
        primeira = listar_catalogo(self.db, 0, 2)
        self.assertEqual([item["id"] for item in primeira["itens"]], [2, 7])
        ultima = listar_catalogo(self.db, primeira["proximo"], 2)
        self.assertEqual([item["id"] for item in ultima["itens"]], [13])
        self.assertIsNone(ultima["proximo"])
        self.assertEqual(ultima["itens"][0]["ano_referencia"], 2025)
        self.assertIsNone(ultima["itens"][0]["data_publicacao"])

    def test_so_expoe_campos_selecionados(self):
        conteudo = json.dumps({"normalizado": {
            "objeto": "Material escolar", "valor_atual_contrato": 0, "cnpj": "interno",
        }}).encode()
        ref = guardar(self.db, "teste", conteudo, "json")
        invalido = guardar(self.db, "invalido", b"nao json", "json")
        for tipo, arquivo in [("contrato", ref), ("remuneracao_servidores", ref), ("contrato", invalido)]:
            self.db.add(models.DocumentoBruto(
                fonte="portal_transparencia", tipo_documento=tipo, caminho_arquivo=arquivo))
        contrato, folha, parcial = listar_catalogo(self.db, 0, 3)["itens"]
        self.assertEqual(contrato["objeto"], "Material escolar")
        self.assertEqual(contrato["valor_atual_contrato"], 0)
        self.assertNotIn("cnpj", contrato)
        self.assertNotIn("conteudo_gzip", contrato)
        self.assertNotIn("objeto", folha)
        self.assertNotIn("objeto", parcial)
