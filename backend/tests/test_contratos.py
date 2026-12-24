import json
import os
import unittest
from datetime import date, datetime
from unittest.mock import patch

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import sessionmaker

from app import pipeline
from app.analytics import contratos, service
from app.database.database import criar_engine, get_db
from app.ingestion import conteudo_bruto
from app.models import models
from app.setup_db import SCHEMA_VERSAO, init_db


def linha(**campos):
    return {
        "ano_contrato": "2025", "tipo_contrato": 1, "numero_contrato": 22, "codigo_Secretaria": 3,
        "desc_dotacao": "SECR. MUN. DA CASA CIVIL", "nome_fornecedor": "ÁGUA  LTDA",
        "desc_resu_contrato": "AQUISIÇÃO DE AÇÚCAR", "valor_original_contrato": 1000, "valor_atual_contrato": 1200,
        "valor_empenho": 900.1, "saldo_empenho": 299.9, "data_ass_contrato": "02/06/2025",
        "data_prev_final": "01/01/0001", "data_prorrogacao": "05/06/2027", "exercicio_licitacao": "2025",
        "numero_licitacao": 61, "codigo_modal_licitacao": 14, "desc_modal_licitacao": "PREGÃO ELETRÔNICO",
        "numero_empenho": 0, "exercicio_empenho": "", "data_empenho": "", "valor_item_empenho": 0,
        "codigo_categoria_economica": 0, "termos": [], **campos,
    }


TERMO = {"data_termo": "13/04/2026", "descricao_termo": "PRORROGADO", "valor_aditado_contrato": 200,
         "valor_fim_contrato": "05/06/2027"}


class ContratosTestCase(unittest.TestCase):
    def setUp(self):
        self.engine = criar_engine("sqlite:///:memory:")
        init_db(self.engine)
        self.Sessao = sessionmaker(bind=self.engine, autoflush=False)
        self.db = self.Sessao()
        self.addCleanup(self.engine.dispose)
        self.addCleanup(self.db.close)
        self.n = 0

    def documento(self, tipo, registro, coleta=datetime(2026, 1, 1)):
        self.n += 1
        ref = conteudo_bruto.guardar(self.db, f"h{self.n}", json.dumps({"registro_bruto": registro}).encode(), "json")
        doc = models.DocumentoBruto(
            fonte="portal_transparencia", tipo_documento=tipo, titulo="t", url_origem=f"https://x/{self.n}",
            formato="json", caminho_arquivo=ref, hash_arquivo=f"h{self.n}", ano_referencia=2025, data_coleta=coleta)
        self.db.add(doc)
        self.db.commit()
        return doc

    def cenario(self):
        """Um contrato de duas secretarias, com dois empenhos e o mesmo aditivo repetido em cada uma."""
        self.documento("licitacao", {"exercicio": "2025", "licitacao": 61, "codigo_modalidade": 14,
                                     "modalidade": "PREGÃO ELETRÔNICO", "descricao": "AÇÚCAR", "registro_preco": "SIM"})
        educacao = {"codigo_Secretaria": 13, "desc_dotacao": "SECR. MUN. DE EDUCAÇÃO"}
        self.documento("contrato", linha(termos=[TERMO]))
        self.documento("contrato", linha(termos=[TERMO], **educacao))
        self.documento("contrato", linha(numero_empenho=10, exercicio_empenho="2025", data_empenho="03/06/2025",
                                         valor_item_empenho=1000))
        self.documento("contrato", linha(numero_empenho=11, exercicio_empenho="2025", data_empenho="04/06/2025",
                                         valor_item_empenho=-99.9, **educacao))
        return contratos.reconstruir(self.db)


class ReconstruirTest(ContratosTestCase):
    def test_contrato_repetido_por_empenho_e_secretaria_vira_um_so(self):
        self.assertEqual(self.cenario(), {"licitacoes": 1, "contratos": 1, "empenhos": 2, "aditivos": 1, "fornecedores": 1})
        c = self.db.get(models.Contrato, "2025-1-22")
        self.assertEqual((float(c.valor_atual), float(c.valor_empenhado), float(c.saldo_a_empenhar)), (1200, 900.1, 299.9))
        self.assertEqual(sorted(s.codigo_secretaria for s in c.secretarias), [3, 13])
        self.assertEqual([float(e.valor) for e in c.empenhos], [1000, -99.9])
        self.assertEqual((c.aditivos[0].data, float(c.aditivos[0].valor)), (date(2026, 4, 13), 200))
        self.assertEqual((c.licitacao_id, c.fornecedor.nome), ("2025-14-61", "ÁGUA LTDA"))

    def test_data_ficticia_do_portal_vira_vazio(self):
        self.cenario()
        c = self.db.get(models.Contrato, "2025-1-22")
        self.assertEqual((c.data_fim_prevista, c.data_prorrogacao), (None, date(2027, 6, 5)))

    def test_repetir_nao_duplica_e_o_documento_mais_recente_vence(self):
        self.cenario()
        self.documento("contrato", linha(numero_empenho=12, exercicio_empenho="2026", valor_item_empenho=50,
                                         valor_empenho=950), coleta=datetime(2026, 2, 1))
        self.assertEqual(contratos.reconstruir(self.db)["contratos"], 1)
        self.assertEqual(float(self.db.get(models.Contrato, "2025-1-22").valor_empenhado), 950)

    def test_dois_termos_iguais_na_mesma_secretaria_sao_mantidos(self):
        self.documento("contrato", linha(termos=[TERMO, TERMO]))
        self.assertEqual(contratos.reconstruir(self.db)["aditivos"], 2)

    def test_licitacao_fora_do_acervo_fica_sem_ligacao_mas_guarda_o_numero(self):
        self.documento("contrato", linha(exercicio_licitacao="2019"))
        contratos.reconstruir(self.db)
        c = self.db.get(models.Contrato, "2025-1-22")
        self.assertEqual((c.licitacao_id, c.licitacao_ano, c.licitacao_numero), (None, 2019, 61))

    def test_falha_nao_apaga_o_que_ja_existia(self):
        self.cenario()
        self.documento("contrato", {"numero_contrato": 1})
        with self.assertRaises(Exception):
            contratos.reconstruir(self.db)
        self.db.rollback()
        self.assertEqual(self.db.query(models.Contrato).count(), 1)

    def test_processar_preenche_as_tabelas(self):
        self.cenario()
        self.db.query(models.Empenho).delete()
        self.db.commit()
        with patch.object(pipeline, "SessionLocal", self.Sessao):
            self.assertEqual(pipeline.processar()["erros"], [])
        self.assertEqual(self.db.query(models.Empenho).count(), 2)
        self.assertEqual(self.db.query(models.Despesa).count(), 0)


class MigracaoTest(ContratosTestCase):
    def test_versao_1_e_migrada_sem_tocar_nas_despesas_por_secretaria(self):
        contrato = self.documento("contrato", linha())
        resumo = self.documento("despesa_secretaria", {})
        for doc in (contrato, resumo):
            self.db.add(models.Despesa(fonte_documento_id=doc.id, ano=2025, valor_empenhado=1))
        self.db.query(models.SchemaVersao).update({"versao": 1})
        self.db.commit()
        init_db(self.engine)
        self.db.expire_all()
        self.assertEqual([d.fonte_documento_id for d in self.db.query(models.Despesa)], [resumo.id])
        self.assertEqual(self.db.query(models.Contrato).count(), 1)
        self.assertEqual(self.db.query(models.SchemaVersao).one().versao, SCHEMA_VERSAO)


class ConsultasTest(ContratosTestCase):
    def setUp(self):
        super().setUp()
        self.cenario()

    def test_gasto_por_termo_conta_o_contrato_uma_vez_e_ignora_acento(self):
        r = service.gastos_por_termo(self.db, "acucar")
        self.assertEqual((r["valor_empenhado_coletado"], len(r["registros"])), (900.1, 1))
        self.assertEqual(service.gastos_por_termo(self.db, "asfalto")["registros"], [])

    def test_secretaria_lista_contratos_relacionados(self):
        r = service.gastos_secretaria(self.db, "educacao", 2025)
        self.assertIsNone(r["valor_empenhado_coletado"])
        self.assertEqual([c["id"] for c in r["contratos_relacionados"]], ["2025-1-22"])

    def test_rotas(self):
        from app.main import app
        app.dependency_overrides[get_db] = lambda: self.db
        self.addCleanup(app.dependency_overrides.clear)
        api = TestClient(app)
        lista = api.get("/contratos", params={"termo": "acucar", "secretaria": 13, "ano": 2025}).json()
        self.assertEqual((lista["total"], lista["valor_atual"], lista["valor_empenhado"]), (1, 1200, 900.1))
        self.assertEqual(api.get("/contratos", params={"secretaria": 99}).json()["total"], 0)
        ficha = api.get("/contratos/2025-1-22").json()
        self.assertEqual((len(ficha["empenhos"]), len(ficha["aditivos"]), ficha["licitacao"]["id"]), (2, 1, "2025-14-61"))
        self.assertEqual(ficha["data_fim"], "2027-06-05")
        self.assertEqual(api.get("/contratos/nada").status_code, 404)
        self.assertEqual(api.get("/licitacoes", params={"termo": "açúcar"}).json()["total"], 1)
        self.assertEqual(api.get("/licitacoes/2025-14-61").json()["contratos"][0]["id"], "2025-1-22")
        [forn] = api.get("/fornecedores", params={"termo": "agua"}).json()["itens"]
        self.assertEqual((forn["contratos"], forn["valor_atual"]), (1, 1200))
        self.assertEqual(api.get(f"/fornecedores/{forn['id']}").json()["contratos"][0]["id"], "2025-1-22")


if __name__ == "__main__":
    unittest.main()
