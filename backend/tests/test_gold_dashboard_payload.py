import os
import sys
import unittest
from datetime import datetime
from decimal import Decimal

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from app.analytics import service
from app.models import models


class GoldDashboardPayloadTestCase(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        models.Base.metadata.create_all(bind=self.engine)
        self.Session = sessionmaker(bind=self.engine)
        self.db = self.Session()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def _add_indicator(self, **overrides):
        payload = {
            "ano": 2026,
            "mes": 1,
            "modulo": "despesa_secretaria",
            "secretaria": "SECR. SAUDE",
            "valor_empenhado_coletado": Decimal("100.00"),
            "valor_liquidado_coletado": Decimal("90.00"),
            "valor_pago_coletado": Decimal("80.00"),
            "valor_previsto_coletado": None,
            "valor_arrecadado_coletado": None,
            "total_empenhado": None,
            "total_liquidado": None,
            "total_pago": None,
            "total_arrecadado": None,
            "totais_consolidados": False,
            "nivel_confiabilidade": "parcial",
            "observacoes": "indicador teste",
            "data_atualizacao": datetime.utcnow(),
        }
        payload.update(overrides)
        self.db.add(models.IndicadorFinanceiroMensal(**payload))

    def _add_reconciliacao(self, **overrides):
        payload = {
            "ano": 2026,
            "mes": 1,
            "modulo": "despesa_secretaria",
            "valor_mensal_coletado": Decimal("80.00"),
            "valor_anual_por_soma_mensal": Decimal("80.00"),
            "valor_total_oficial": None,
            "diferenca_absoluta": None,
            "diferenca_percentual": None,
            "status": "sem_total_oficial",
            "observacoes": "nao existe total oficial",
            "data_reconciliacao": datetime.utcnow(),
        }
        payload.update(overrides)
        self.db.add(models.ReconciliacaoFinanceira(**payload))

    def _seed_gold_base(self):
        self._add_indicator(
            modulo="despesa_secretaria",
            secretaria="SECR. SAUDE",
            valor_pago_coletado=Decimal("120.00"),
            valor_liquidado_coletado=Decimal("130.00"),
            valor_empenhado_coletado=Decimal("150.00"),
            nivel_confiabilidade="parcial",
        )
        self._add_indicator(
            modulo="despesa_secretaria",
            secretaria="SECR. EDUCACAO",
            valor_pago_coletado=Decimal("90.00"),
            valor_liquidado_coletado=Decimal("95.00"),
            valor_empenhado_coletado=Decimal("100.00"),
            nivel_confiabilidade="parcial",
        )
        self._add_indicator(
            modulo="receita_classificacao",
            secretaria=None,
            valor_pago_coletado=None,
            valor_liquidado_coletado=None,
            valor_empenhado_coletado=None,
            valor_previsto_coletado=Decimal("300.00"),
            valor_arrecadado_coletado=Decimal("250.00"),
            total_arrecadado=None,
            totais_consolidados=False,
            nivel_confiabilidade="inseguro_para_soma",
        )
        self._add_reconciliacao(
            modulo="despesa_secretaria",
            status="parcial",
            observacoes="dados parciais na origem",
        )
        self._add_reconciliacao(
            modulo="receita_classificacao",
            status="inseguro_para_soma",
            observacoes="sem total geral",
        )
        self.db.commit()

    def test_endpoint_payload_retorna_despesas_com_valor_pago_coletado(self):
        self._seed_gold_base()
        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        self.assertEqual(payload["despesas"]["valor_pago_coletado"], 210.0)

    def test_endpoint_payload_retorna_receitas_com_valor_arrecadado_coletado(self):
        self._seed_gold_base()
        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        self.assertEqual(payload["receitas"]["valor_arrecadado_coletado"], 250.0)

    def test_quando_total_pago_null_nao_retorna_zero_artificial(self):
        self._seed_gold_base()
        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        self.assertIsNone(payload["despesas"]["total_pago"])

    def test_quando_valor_pago_e_total_pago_null_payload_mantem_null(self):
        self._add_indicator(
            modulo="despesa_secretaria",
            secretaria="SECR. TESTE",
            valor_empenhado_coletado=None,
            valor_liquidado_coletado=None,
            valor_pago_coletado=None,
            total_empenhado=None,
            total_liquidado=None,
            total_pago=None,
            totais_consolidados=False,
            nivel_confiabilidade="parcial",
        )
        self.db.commit()
        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        self.assertIsNone(payload["despesas"]["valor_pago_coletado"])
        self.assertIsNone(payload["despesas"]["total_pago"])

    def test_quando_valor_pago_coletado_zero_payload_mantem_zero(self):
        self._add_indicator(
            modulo="despesa_secretaria",
            secretaria="SECR. TESTE ZERO",
            valor_empenhado_coletado=Decimal("0.00"),
            valor_liquidado_coletado=Decimal("0.00"),
            valor_pago_coletado=Decimal("0.00"),
            total_empenhado=None,
            total_liquidado=None,
            total_pago=None,
            totais_consolidados=False,
            nivel_confiabilidade="parcial",
        )
        self.db.commit()
        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        self.assertEqual(payload["despesas"]["valor_pago_coletado"], 0.0)

    def test_quando_nao_ha_gold_retorna_dados_disponiveis_false(self):
        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        self.assertFalse(payload["metadados"]["dados_disponiveis"])
        self.assertEqual(payload["metadados"]["fonte"], "Gold/Reconciliacao")

    def test_status_reconciliacao_aparece_no_payload(self):
        self._seed_gold_base()
        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        self.assertEqual(payload["despesas"]["status_reconciliacao"], "parcial")
        self.assertEqual(payload["receitas"]["status_reconciliacao"], "inseguro_para_soma")

    def test_receita_consolidada_e_despesa_observada_bloqueiam_comparacao_oficial(self):
        self._add_indicator(
            modulo="despesa_secretaria",
            secretaria="SECR. SAUDE",
            valor_empenhado_coletado=Decimal("150.00"),
            valor_liquidado_coletado=Decimal("140.00"),
            valor_pago_coletado=Decimal("130.00"),
            total_empenhado=None,
            total_liquidado=None,
            total_pago=None,
            totais_consolidados=False,
            nivel_confiabilidade="parcial",
        )
        self._add_indicator(
            modulo="receita_classificacao",
            secretaria=None,
            valor_previsto_coletado=Decimal("1000.00"),
            valor_arrecadado_coletado=Decimal("800.00"),
            total_arrecadado=Decimal("800.00"),
            totais_consolidados=True,
            nivel_confiabilidade="consolidado",
        )
        self.db.commit()

        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        self.assertFalse(payload["comparacao_oficial_habilitada"])
        self.assertIsNotNone(payload["aviso_comparacao"])
        self.assertIn("despesa paga", payload["aviso_comparacao"].lower())
        self.assertIsNone(payload["despesas"]["total_pago"])

    def test_quando_receita_e_despesa_estao_consolidadas_comparacao_oficial_fica_habilitada(self):
        self._add_indicator(
            modulo="despesa_secretaria",
            secretaria="SECR. SAUDE",
            valor_empenhado_coletado=Decimal("150.00"),
            valor_liquidado_coletado=Decimal("140.00"),
            valor_pago_coletado=Decimal("130.00"),
            total_empenhado=Decimal("150.00"),
            total_liquidado=Decimal("140.00"),
            total_pago=Decimal("130.00"),
            totais_consolidados=True,
            nivel_confiabilidade="consolidado",
        )
        self._add_indicator(
            modulo="receita_classificacao",
            secretaria=None,
            valor_previsto_coletado=Decimal("1000.00"),
            valor_arrecadado_coletado=Decimal("800.00"),
            total_arrecadado=Decimal("800.00"),
            totais_consolidados=True,
            nivel_confiabilidade="consolidado",
        )
        self.db.commit()

        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        self.assertTrue(payload["comparacao_oficial_habilitada"])
        self.assertIsNone(payload["aviso_comparacao"])

    def test_despesa_com_linha_oficial_total_usa_total_pago_sem_somar_hierarquia(self):
        self._add_indicator(
            modulo="despesa_secretaria",
            secretaria="SECR. SAUDE",
            valor_empenhado_coletado=Decimal("100.00"),
            valor_liquidado_coletado=Decimal("90.00"),
            valor_pago_coletado=Decimal("80.00"),
            total_empenhado=None,
            total_liquidado=None,
            total_pago=None,
            totais_consolidados=False,
            nivel_confiabilidade="parcial",
        )
        self._add_indicator(
            modulo="despesa_secretaria",
            secretaria="SECR. EDUCACAO",
            valor_empenhado_coletado=Decimal("220.00"),
            valor_liquidado_coletado=Decimal("210.00"),
            valor_pago_coletado=Decimal("200.00"),
            total_empenhado=None,
            total_liquidado=None,
            total_pago=None,
            totais_consolidados=False,
            nivel_confiabilidade="parcial",
        )
        self._add_indicator(
            modulo="despesa_secretaria",
            secretaria="TOTAL GERAL DA DESPESA PAGA",
            valor_empenhado_coletado=Decimal("330.00"),
            valor_liquidado_coletado=Decimal("300.00"),
            valor_pago_coletado=Decimal("280.00"),
            total_empenhado=Decimal("330.00"),
            total_liquidado=Decimal("300.00"),
            total_pago=Decimal("280.00"),
            totais_consolidados=True,
            nivel_confiabilidade="consolidado",
        )
        self._add_indicator(
            modulo="receita_classificacao",
            secretaria=None,
            valor_previsto_coletado=Decimal("500.00"),
            valor_arrecadado_coletado=Decimal("450.00"),
            total_arrecadado=Decimal("450.00"),
            totais_consolidados=True,
            nivel_confiabilidade="consolidado",
        )
        self.db.commit()

        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        self.assertEqual(payload["despesas"]["total_pago"], 280.0)
        self.assertEqual(payload["despesas"]["valor_pago_coletado"], 280.0)
        self.assertTrue(payload["despesas"]["totais_consolidados"])
        self.assertTrue(payload["comparacao_oficial_habilitada"])
        names = [item.get("secretaria") for item in payload["secretarias"]]
        self.assertNotIn("TOTAL GERAL DA DESPESA PAGA", names)

    def test_parcial_permanece_parcial(self):
        self._seed_gold_base()
        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        self.assertEqual(payload["despesas"]["nivel_confiabilidade"], "parcial")

    def test_inseguro_para_soma_permanece_inseguro(self):
        self._seed_gold_base()
        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        self.assertEqual(payload["receitas"]["nivel_confiabilidade"], "inseguro_para_soma")

    def test_secretarias_aparecem_separadas(self):
        self._seed_gold_base()
        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        names = sorted([item.get("secretaria") for item in payload["secretarias"] if item.get("secretaria")])
        self.assertEqual(names, ["SECR. EDUCACAO", "SECR. SAUDE"])

    def test_payload_nao_mistura_receita_e_despesa(self):
        self._seed_gold_base()
        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=False)
        self.assertIsNone(payload["despesas"].get("total_arrecadado"))
        self.assertIsNone(payload["receitas"].get("valor_pago_coletado"))

    def test_fallback_legacy_vem_marcado_como_legacy(self):
        doc = models.DocumentoBruto(
            fonte="portal_transparencia",
            tipo_documento="despesa_secretaria",
            titulo="Despesa teste",
            url_origem="https://exemplo.local/despesa",
            formato="csv",
            hash_arquivo="hash-doc-legacy-1",
        )
        self.db.add(doc)
        self.db.flush()
        self.db.add(
            models.Despesa(
                fonte_documento_id=doc.id,
                ano=2026,
                secretaria="SECR. TESTE",
                valor_empenhado=Decimal("10.00"),
                valor_liquidado=Decimal("8.00"),
                valor_pago=Decimal("7.00"),
                url_origem=doc.url_origem,
            )
        )
        self.db.add(
            models.Receita(
                ano=2026,
                classificacao="100000000000000",
                descricao="Total Geral",
                valor_orcado=Decimal("50.00"),
                valor_arrecadado=Decimal("40.00"),
                url_origem="https://exemplo.local/receita",
            )
        )
        self.db.commit()

        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=1, include_legacy_fallback=True)
        self.assertEqual(payload["metadados"]["fonte"], "legacy")
        self.assertFalse(payload["metadados"]["dados_disponiveis"])

    def test_payload_gold_receita_tipo3_retorna_total_oficial_esperado(self):
        self._add_indicator(
            ano=2026,
            mes=5,
            modulo="receita_classificacao",
            secretaria=None,
            valor_empenhado_coletado=None,
            valor_liquidado_coletado=None,
            valor_pago_coletado=None,
            valor_previsto_coletado=Decimal("0.00"),
            valor_arrecadado_coletado=Decimal("1380969151.56"),
            total_arrecadado=Decimal("1380969151.56"),
            totais_consolidados=True,
            nivel_confiabilidade="consolidado",
            observacoes="Total obtido diretamente da linha TOTAL RECEITA ORÇAMENTÁRIA da exportação oficial de Receita por Classificação Orçamentária.",
        )
        self.db.commit()

        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=5, include_legacy_fallback=False)
        self.assertEqual(payload["receitas"]["valor_arrecadado_coletado"], 1380969151.56)
        self.assertEqual(payload["receitas"]["total_arrecadado"], 1380969151.56)
        self.assertEqual(payload["receitas"]["nivel_confiabilidade"], "consolidado")
        self.assertTrue(payload["receitas"]["totais_consolidados"])

    def test_sem_mes_usa_ultimo_mes_disponivel_por_modulo(self):
        self._add_indicator(
            ano=2026,
            mes=4,
            modulo="despesa_secretaria",
            secretaria="SECR. SAUDE",
            valor_empenhado_coletado=Decimal("120.00"),
            valor_liquidado_coletado=Decimal("110.00"),
            valor_pago_coletado=Decimal("100.00"),
            nivel_confiabilidade="parcial",
            totais_consolidados=False,
        )
        self._add_indicator(
            ano=2026,
            mes=5,
            modulo="receita_classificacao",
            secretaria=None,
            valor_previsto_coletado=Decimal("0.00"),
            valor_arrecadado_coletado=Decimal("1380969151.56"),
            total_arrecadado=Decimal("1380969151.56"),
            totais_consolidados=True,
            nivel_confiabilidade="consolidado",
        )
        self._add_reconciliacao(
            ano=2026,
            mes=4,
            modulo="despesa_secretaria",
            status="sem_total_oficial",
        )
        self._add_reconciliacao(
            ano=2026,
            mes=5,
            modulo="receita_classificacao",
            status="reconciliado",
        )
        self.db.commit()

        payload = service.dashboard_financeiro_gold(self.db, ano=2026, mes=None, include_legacy_fallback=False)
        self.assertEqual(payload["despesas"]["valor_pago_coletado"], 100.0)
        self.assertEqual(payload["receitas"]["valor_arrecadado_coletado"], 1380969151.56)
        self.assertEqual(payload["metadados"]["mes_referencia"]["despesas"], 4)
        self.assertEqual(payload["metadados"]["mes_referencia"]["receitas"], 5)

    def test_get_anos_disponiveis(self):
        # 1. No indicators -> empty list, null default
        res = service.get_anos_disponiveis(self.db)
        self.assertEqual(res["anos"], [])
        self.assertIsNone(res["ano_padrao"])

        # 2. Add some indicators
        self._add_indicator(ano=2025, mes=12)
        self._add_indicator(ano=2026, mes=1)
        self.db.commit()

        res2 = service.get_anos_disponiveis(self.db)
        self.assertEqual(res2["anos"], [2025, 2026])
        self.assertEqual(res2["ano_padrao"], 2026)

    def test_get_anos_disponiveis_ignora_ano_sem_valor_financeiro_real(self):
        self._add_indicator(
            ano=2025,
            mes=1,
            modulo="despesa_secretaria",
            secretaria="SECR. TESTE",
            valor_empenhado_coletado=None,
            valor_liquidado_coletado=None,
            valor_pago_coletado=None,
            total_empenhado=None,
            total_liquidado=None,
            total_pago=None,
            totais_consolidados=False,
        )
        self._add_indicator(
            ano=2026,
            mes=1,
            modulo="receita_classificacao",
            secretaria=None,
            valor_previsto_coletado=Decimal("10.00"),
            valor_arrecadado_coletado=Decimal("20.00"),
            total_arrecadado=Decimal("20.00"),
            totais_consolidados=True,
            nivel_confiabilidade="consolidado",
        )
        self.db.commit()

        res = service.get_anos_disponiveis(self.db)
        self.assertEqual(res["anos"], [2026])
        self.assertEqual(res["ano_padrao"], 2026)

    def test_dashboard_nao_herda_dados_entre_anos(self):
        self._add_indicator(
            ano=2025,
            mes=12,
            modulo="receita_classificacao",
            secretaria=None,
            valor_previsto_coletado=Decimal("0.00"),
            valor_arrecadado_coletado=Decimal("100.00"),
            total_arrecadado=Decimal("100.00"),
            totais_consolidados=True,
            nivel_confiabilidade="consolidado",
        )
        self._add_indicator(
            ano=2026,
            mes=5,
            modulo="receita_classificacao",
            secretaria=None,
            valor_previsto_coletado=Decimal("0.00"),
            valor_arrecadado_coletado=Decimal("1380969151.56"),
            total_arrecadado=Decimal("1380969151.56"),
            totais_consolidados=True,
            nivel_confiabilidade="consolidado",
        )
        self.db.commit()

        payload_2025 = service.dashboard_financeiro_gold(self.db, ano=2025, include_legacy_fallback=False)
        payload_2026 = service.dashboard_financeiro_gold(self.db, ano=2026, include_legacy_fallback=False)

        self.assertEqual(payload_2025["receitas"]["valor_arrecadado_coletado"], 100.0)
        self.assertEqual(payload_2026["receitas"]["valor_arrecadado_coletado"], 1380969151.56)
        self.assertNotEqual(
            payload_2025["receitas"]["valor_arrecadado_coletado"],
            payload_2026["receitas"]["valor_arrecadado_coletado"],
        )


if __name__ == "__main__":
    unittest.main()
