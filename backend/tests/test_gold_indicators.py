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

from app.analytics import gold_indicators
from app.models import models


class GoldIndicatorsTestCase(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        models.Base.metadata.create_all(bind=self.engine)
        self.Session = sessionmaker(bind=self.engine)
        self.db = self.Session()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def _add_despesa(self, **overrides):
        payload = {
            "raw_response_id": None,
            "ano": 2026,
            "mes": 1,
            "secretaria": "SECR. SAUDE",
            "valor_empenhado": Decimal("100.00"),
            "valor_liquidado": Decimal("90.00"),
            "valor_pago": Decimal("80.00"),
            "fonte_url": "https://exemplo.local/despesa",
            "hash_registro": f"hash-desp-{datetime.utcnow().timestamp()}",
            "nivel_confiabilidade": "parcial",
            "observacoes": "registro teste",
        }
        payload.update(overrides)
        self.db.add(models.DespesaNormalizada(**payload))

    def _add_receita(self, **overrides):
        payload = {
            "raw_response_id": None,
            "ano": 2026,
            "mes": 1,
            "rubrica": "111111111111111",
            "descricao": "Receita Teste",
            "valor_previsto": Decimal("200.00"),
            "valor_arrecadado": Decimal("150.00"),
            "fonte_url": "https://exemplo.local/receita",
            "hash_registro": f"hash-rec-{datetime.utcnow().timestamp()}",
            "possui_total_geral": False,
            "nivel_confiabilidade": "parcial",
            "observacoes": "registro teste",
        }
        payload.update(overrides)
        self.db.add(models.ReceitaNormalizada(**payload))

    def test_despesas_geram_indicador_mensal_com_valor_pago_coletado(self):
        self._add_despesa(valor_pago=Decimal("123.45"))
        self.db.commit()
        result = gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)
        self.assertEqual(result["erros"], 0)

        ind = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=1, modulo="despesa_secretaria", secretaria="SECR. SAUDE"
        ).first()
        self.assertIsNotNone(ind)
        self.assertEqual(ind.valor_pago_coletado, Decimal("123.45"))

    def test_receitas_geram_indicador_mensal_com_valor_arrecadado_coletado(self):
        self._add_receita(
            categoria=3,
            descricao="TOTAL RECEITA ORCAMENTARIA",
            valor_arrecadado=Decimal("999.99"),
            nivel_confiabilidade="consolidado",
            possui_total_geral=True,
        )
        self.db.commit()
        gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)
        ind = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=1, modulo="receita_classificacao"
        ).first()
        self.assertIsNotNone(ind)
        self.assertEqual(ind.valor_arrecadado_coletado, Decimal("999.99"))
        self.assertTrue(ind.totais_consolidados)
        self.assertEqual(ind.total_arrecadado, Decimal("999.99"))

    def test_dado_parcial_nao_preenche_total_pago_nem_total_arrecadado(self):
        self._add_despesa(nivel_confiabilidade="parcial")
        self._add_receita(nivel_confiabilidade="parcial", possui_total_geral=False)
        self.db.commit()
        gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)

        desp = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=1, modulo="despesa_secretaria"
        ).first()
        rec = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=1, modulo="receita_classificacao"
        ).first()
        self.assertIsNone(desp.total_pago)
        self.assertIsNone(rec.total_arrecadado)

    def test_receita_insegura_permanece_inseguro_para_soma_no_gold(self):
        self._add_receita(nivel_confiabilidade="inseguro_para_soma", possui_total_geral=False)
        self.db.commit()
        gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)
        ind = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=1, modulo="receita_classificacao"
        ).first()
        self.assertEqual(ind.nivel_confiabilidade, "inseguro_para_soma")
        self.assertFalse(ind.totais_consolidados)

    def test_rodar_duas_vezes_nao_duplica_indicador(self):
        self._add_despesa()
        self.db.commit()
        gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)
        gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)
        qtd = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=1, modulo="despesa_secretaria", secretaria="SECR. SAUDE"
        ).count()
        self.assertEqual(qtd, 1)

    def test_indicador_existente_e_atualizado_em_vez_de_duplicar(self):
        self._add_despesa(valor_pago=Decimal("50.00"), hash_registro="h1")
        self.db.commit()
        gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)

        self._add_despesa(valor_pago=Decimal("70.00"), hash_registro="h2")
        self.db.commit()
        result = gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)
        self.assertGreaterEqual(result["indicadores_atualizados"], 1)

        ind = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=1, modulo="despesa_secretaria", secretaria="SECR. SAUDE"
        ).first()
        self.assertEqual(ind.valor_pago_coletado, Decimal("120.00"))

    def test_valores_monetarios_permanecem_decimal(self):
        self._add_despesa(valor_pago=Decimal("10.10"))
        self.db.commit()
        gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)
        ind = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=1, modulo="despesa_secretaria"
        ).first()
        self.assertIsInstance(ind.valor_pago_coletado, Decimal)

    def test_indicador_por_secretaria_separa_secretarias_diferentes(self):
        self._add_despesa(secretaria="SECR. SAUDE", hash_registro="hs1")
        self._add_despesa(secretaria="SECR. EDUCACAO", hash_registro="hs2")
        self.db.commit()
        gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)
        qtd = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=1, modulo="despesa_secretaria"
        ).count()
        self.assertEqual(qtd, 2)

    def test_mes_e_ano_fazem_parte_da_chave_natural(self):
        self._add_despesa(ano=2026, mes=1, hash_registro="hm1")
        self._add_despesa(ano=2026, mes=2, hash_registro="hm2")
        self.db.commit()
        gold_indicators.gerar_indicadores_mensais(self.db)
        qtd = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, modulo="despesa_secretaria", secretaria="SECR. SAUDE"
        ).count()
        self.assertEqual(qtd, 2)

    def test_indicador_sem_dados_validos_nao_e_criado(self):
        self._add_despesa(
            valor_empenhado=None,
            valor_liquidado=None,
            valor_pago=None,
            hash_registro="hz0",
        )
        self.db.commit()
        result = gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)
        self.assertGreaterEqual(result["registros_ignorados"], 1)
        qtd = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=1, modulo="despesa_secretaria"
        ).count()
        self.assertEqual(qtd, 0)

    def test_receita_com_secretaria_null_permanece_idempotente(self):
        self._add_receita(
            hash_registro="rec-null-1",
            categoria=3,
            descricao="TOTAL RECEITA ORCAMENTARIA",
            valor_arrecadado=Decimal("100.00"),
            nivel_confiabilidade="consolidado",
            possui_total_geral=True,
        )
        self.db.commit()
        gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)

        self._add_receita(
            hash_registro="rec-null-2",
            categoria=3,
            descricao="TOTAL RECEITA ORCAMENTARIA",
            valor_arrecadado=Decimal("40.00"),
            nivel_confiabilidade="consolidado",
            possui_total_geral=True,
        )
        self.db.commit()
        result = gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)

        self.assertGreaterEqual(result["indicadores_atualizados"], 1)
        receitas = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=1, modulo="receita_classificacao"
        ).all()
        self.assertEqual(len(receitas), 1)
        self.assertEqual(receitas[0].secretaria, None)
        self.assertEqual(receitas[0].valor_arrecadado_coletado, Decimal("100.00"))

    def test_receita_tipo_3_oficial_nao_soma_rubricas_e_reconhece_totais(self):
        self._add_receita(
            hash_registro="r-orc",
            categoria=3,
            descricao="TOTAL RECEITA ORCAMENTARIA",
            valor_arrecadado=Decimal("1380969151.56"),
            valor_previsto=Decimal("0.00"),
            nivel_confiabilidade="consolidado",
            possui_total_geral=True,
        )
        self._add_receita(
            hash_registro="r-ext",
            categoria=3,
            descricao="TOTAL RECEITA EXTRA - ORCAMENTARIA",
            valor_arrecadado=Decimal("78166550.18"),
            valor_previsto=Decimal("0.00"),
            nivel_confiabilidade="parcial",
            possui_total_geral=True,
        )
        self._add_receita(
            hash_registro="r-ger",
            categoria=3,
            descricao="TOTAL GERAL DAS RECEITAS",
            valor_arrecadado=Decimal("1459135701.74"),
            valor_previsto=Decimal("0.00"),
            nivel_confiabilidade="parcial",
            possui_total_geral=True,
        )
        self._add_receita(
            hash_registro="r-rubrica-inflada",
            categoria="1",
            rubrica="111111111111111",
            descricao="RUBRICA DETALHADA",
            valor_arrecadado=Decimal("9999999999.99"),
            valor_previsto=Decimal("0.00"),
            nivel_confiabilidade="parcial",
            possui_total_geral=True,
        )
        self.db.commit()

        gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)
        ind = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=1, modulo="receita_classificacao"
        ).first()

        self.assertIsNotNone(ind)
        self.assertEqual(ind.valor_arrecadado_coletado, Decimal("1380969151.56"))
        self.assertEqual(ind.total_arrecadado, Decimal("1380969151.56"))
        self.assertTrue(ind.totais_consolidados)
        self.assertEqual(ind.nivel_confiabilidade, "consolidado")
        self.assertIn("TOTAL RECEITA EXTRA", str(ind.observacoes or ""))
        self.assertIn("TOTAL GERAL DAS RECEITAS", str(ind.observacoes or ""))

    def test_receita_sem_tipo_3_permanece_insegura_sem_somar_rubricas(self):
        self._add_receita(
            hash_registro="r-sem-total-1",
            categoria="1",
            descricao="RUBRICA A",
            valor_arrecadado=Decimal("300.00"),
            valor_previsto=Decimal("500.00"),
            nivel_confiabilidade="parcial",
            possui_total_geral=False,
        )
        self._add_receita(
            hash_registro="r-sem-total-2",
            categoria="2",
            descricao="RUBRICA B",
            valor_arrecadado=Decimal("700.00"),
            valor_previsto=Decimal("1000.00"),
            nivel_confiabilidade="parcial",
            possui_total_geral=False,
        )
        self.db.commit()

        gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=1)
        ind = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=1, modulo="receita_classificacao"
        ).first()

        self.assertIsNotNone(ind)
        self.assertIsNone(ind.valor_arrecadado_coletado)
        self.assertIsNone(ind.total_arrecadado)
        self.assertFalse(ind.totais_consolidados)
        self.assertEqual(ind.nivel_confiabilidade, "inseguro_para_soma")

    def test_mes_solicitado_sem_silver_mensal_usa_fallback_anual_com_total_oficial(self):
        self._add_receita(
            ano=2026,
            mes=None,
            hash_registro="rec-fallback-anual",
            categoria="3",
            descricao="TOTAL RECEITA ORÇAMENTÁRIA",
            valor_previsto=Decimal("0.00"),
            valor_arrecadado=Decimal("1380969151.56"),
            nivel_confiabilidade="inseguro_para_soma",
            possui_total_geral=True,
        )
        self.db.commit()

        result = gold_indicators.gerar_indicadores_mensais(self.db, ano=2026, mes=5)
        self.assertEqual(result["erros"], 0)

        ind = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2026, mes=5, modulo="receita_classificacao"
        ).first()
        self.assertIsNotNone(ind)
        self.assertEqual(ind.valor_arrecadado_coletado, Decimal("1380969151.56"))
        self.assertEqual(ind.total_arrecadado, Decimal("1380969151.56"))
        self.assertTrue(ind.totais_consolidados)
        self.assertEqual(ind.nivel_confiabilidade, "consolidado")

    def test_ano_com_silver_anual_sem_mes_gera_gold_no_mes_12(self):
        self._add_receita(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            hash_registro="rec-anual-2025",
            categoria="3",
            descricao="TOTAL RECEITA ORCAMENTARIA",
            valor_previsto=Decimal("0.00"),
            valor_arrecadado=Decimal("1000.00"),
            nivel_confiabilidade="consolidado",
            possui_total_geral=True,
        )
        self._add_despesa(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            secretaria="SECR. TESTE",
            hash_registro="desp-anual-2025",
            valor_pago=Decimal("700.00"),
            valor_liquidado=Decimal("800.00"),
            valor_empenhado=Decimal("900.00"),
            nivel_confiabilidade="parcial",
        )
        self.db.commit()

        result = gold_indicators.gerar_indicadores_mensais(self.db, ano=2025)
        self.assertEqual(result["erros"], 0)

        rec = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2025, mes=12, modulo="receita_classificacao"
        ).first()
        desp = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2025, mes=12, modulo="despesa_secretaria", secretaria="SECR. TESTE"
        ).first()
        self.assertIsNotNone(rec)
        self.assertIsNotNone(desp)
        self.assertEqual(rec.valor_arrecadado_coletado, Decimal("1000.00"))
        self.assertEqual(desp.valor_pago_coletado, Decimal("700.00"))

    def test_ano_com_silver_legado_mensal_sem_mes_gera_gold_no_mes_12(self):
        self._add_receita(
            ano=2025,
            mes=None,
            mes_inicial=None,
            mes_final=None,
            granularidade="mensal",
            hash_registro="rec-legado-2025",
            categoria="3",
            descricao="TOTAL RECEITA ORCAMENTARIA",
            valor_previsto=Decimal("0.00"),
            valor_arrecadado=Decimal("500.00"),
            nivel_confiabilidade="consolidado",
            possui_total_geral=True,
        )
        self.db.commit()

        result = gold_indicators.gerar_indicadores_mensais(self.db, ano=2025)
        self.assertEqual(result["erros"], 0)

        rec = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2025, mes=12, modulo="receita_classificacao"
        ).first()
        self.assertIsNotNone(rec)
        self.assertEqual(rec.valor_arrecadado_coletado, Decimal("500.00"))

    def test_despesa_nao_dobra_quando_ha_raw_duplicado_no_mesmo_periodo(self):
        self._add_despesa(
            ano=2025,
            mes=None,
            mes_inicial=None,
            mes_final=None,
            granularidade="mensal",
            raw_response_id=2,
            hash_registro="desp-dup-raw-2",
            secretaria="SECR. TESTE",
            valor_pago=Decimal("100.00"),
            valor_liquidado=Decimal("110.00"),
            valor_empenhado=Decimal("120.00"),
            nivel_confiabilidade="parcial",
        )
        self._add_despesa(
            ano=2025,
            mes=None,
            mes_inicial=None,
            mes_final=None,
            granularidade="mensal",
            raw_response_id=31,
            hash_registro="desp-dup-raw-31",
            secretaria="SECR. TESTE",
            valor_pago=Decimal("100.00"),
            valor_liquidado=Decimal("110.00"),
            valor_empenhado=Decimal("120.00"),
            nivel_confiabilidade="parcial",
        )
        self.db.commit()

        result = gold_indicators.gerar_indicadores_mensais(self.db, ano=2025)
        self.assertEqual(result["erros"], 0)

        ind = self.db.query(models.IndicadorFinanceiroMensal).filter_by(
            ano=2025, mes=12, modulo="despesa_secretaria", secretaria="SECR. TESTE"
        ).first()
        self.assertIsNotNone(ind)
        self.assertEqual(ind.valor_pago_coletado, Decimal("100.00"))
        self.assertIn("snapshot antigo ignorada", " ".join(result.get("observacoes", [])))


if __name__ == "__main__":
    unittest.main()
