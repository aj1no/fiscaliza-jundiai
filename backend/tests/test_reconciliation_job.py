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

from app.analytics import reconciliation
from app.models import models


class ReconciliationJobTestCase(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        models.Base.metadata.create_all(bind=self.engine)
        self.Session = sessionmaker(bind=self.engine)
        self.db = self.Session()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def _add_indicador(self, **overrides):
        payload = {
            "ano": 2026,
            "mes": 1,
            "modulo": "despesa_secretaria",
            "secretaria": "SECR. SAUDE",
            "valor_empenhado_coletado": Decimal("0"),
            "valor_liquidado_coletado": Decimal("0"),
            "valor_pago_coletado": Decimal("100.00"),
            "valor_previsto_coletado": None,
            "valor_arrecadado_coletado": None,
            "total_empenhado": None,
            "total_liquidado": None,
            "total_pago": None,
            "total_arrecadado": None,
            "totais_consolidados": False,
            "nivel_confiabilidade": "parcial",
            "fonte_snapshot_id": None,
            "observacoes": "teste",
            "data_atualizacao": datetime.utcnow(),
        }
        payload.update(overrides)
        self.db.add(models.IndicadorFinanceiroMensal(**payload))

    def test_sem_total_oficial(self):
        self._add_indicador(nivel_confiabilidade="consolidado", totais_consolidados=False, total_pago=None)
        self.db.commit()
        result = reconciliation.gerar_reconciliacao_financeira(self.db, ano=2026, mes=1, modulo="despesa_secretaria")
        self.assertEqual(result["erros"], 0)
        rec = self.db.query(models.ReconciliacaoFinanceira).first()
        self.assertEqual(rec.status, "sem_total_oficial")

    def test_inseguro_para_soma(self):
        self._add_indicador(nivel_confiabilidade="inseguro_para_soma")
        self.db.commit()
        reconciliation.gerar_reconciliacao_financeira(self.db, ano=2026, mes=1, modulo="despesa_secretaria")
        rec = self.db.query(models.ReconciliacaoFinanceira).first()
        self.assertEqual(rec.status, "inseguro_para_soma")

    def test_parcial(self):
        self._add_indicador(
            nivel_confiabilidade="consolidado",
            totais_consolidados=True,
            total_pago=Decimal("100.00"),
            valor_pago_coletado=Decimal("100.00"),
        )
        self._add_indicador(
            nivel_confiabilidade="parcial",
            totais_consolidados=False,
            total_pago=None,
            valor_pago_coletado=Decimal("10.00"),
            secretaria="SECR. EDUCACAO",
        )
        self.db.commit()
        reconciliation.gerar_reconciliacao_financeira(self.db, ano=2026, mes=1, modulo="despesa_secretaria")
        rec = self.db.query(models.ReconciliacaoFinanceira).first()
        self.assertEqual(rec.status, "parcial")

    def test_reconciliado(self):
        self._add_indicador(
            nivel_confiabilidade="consolidado",
            totais_consolidados=True,
            total_pago=Decimal("100.00"),
            valor_pago_coletado=Decimal("100.00"),
        )
        self.db.commit()
        reconciliation.gerar_reconciliacao_financeira(self.db, ano=2026, mes=1, modulo="despesa_secretaria")
        rec = self.db.query(models.ReconciliacaoFinanceira).first()
        self.assertEqual(rec.status, "reconciliado")

    def test_divergente(self):
        self._add_indicador(
            nivel_confiabilidade="consolidado",
            totais_consolidados=True,
            total_pago=Decimal("80.00"),
            valor_pago_coletado=Decimal("100.00"),
        )
        self.db.commit()
        reconciliation.gerar_reconciliacao_financeira(self.db, ano=2026, mes=1, modulo="despesa_secretaria")
        rec = self.db.query(models.ReconciliacaoFinanceira).first()
        self.assertEqual(rec.status, "divergente")

    def test_idempotencia_nao_duplica(self):
        self._add_indicador(
            nivel_confiabilidade="consolidado",
            totais_consolidados=True,
            total_pago=Decimal("100.00"),
            valor_pago_coletado=Decimal("100.00"),
        )
        self.db.commit()
        reconciliation.gerar_reconciliacao_financeira(self.db, ano=2026, mes=1, modulo="despesa_secretaria")
        reconciliation.gerar_reconciliacao_financeira(self.db, ano=2026, mes=1, modulo="despesa_secretaria")
        self.assertEqual(self.db.query(models.ReconciliacaoFinanceira).count(), 1)

    def test_receita_e_despesa_nao_misturam(self):
        self._add_indicador(
            modulo="despesa_secretaria",
            nivel_confiabilidade="consolidado",
            totais_consolidados=True,
            total_pago=Decimal("10.00"),
            valor_pago_coletado=Decimal("10.00"),
        )
        self._add_indicador(
            modulo="receita_classificacao",
            secretaria=None,
            valor_pago_coletado=None,
            valor_arrecadado_coletado=Decimal("20.00"),
            total_arrecadado=Decimal("20.00"),
            totais_consolidados=True,
            nivel_confiabilidade="consolidado",
        )
        self.db.commit()
        reconciliation.gerar_reconciliacao_financeira(self.db, ano=2026, mes=1)
        rows = self.db.query(models.ReconciliacaoFinanceira).order_by(models.ReconciliacaoFinanceira.modulo.asc()).all()
        self.assertEqual(len(rows), 2)
        self.assertNotEqual(rows[0].modulo, rows[1].modulo)

    def test_chave_natural_ano_mes_modulo(self):
        self._add_indicador(
            ano=2026,
            mes=1,
            modulo="despesa_secretaria",
            nivel_confiabilidade="consolidado",
            totais_consolidados=True,
            total_pago=Decimal("10.00"),
            valor_pago_coletado=Decimal("10.00"),
        )
        self._add_indicador(
            ano=2026,
            mes=2,
            modulo="despesa_secretaria",
            nivel_confiabilidade="consolidado",
            totais_consolidados=True,
            total_pago=Decimal("20.00"),
            valor_pago_coletado=Decimal("20.00"),
        )
        self.db.commit()
        reconciliation.gerar_reconciliacao_financeira(self.db, ano=2026, modulo="despesa_secretaria")
        reconciliation.gerar_reconciliacao_financeira(self.db, ano=2026, modulo="despesa_secretaria")
        rows = self.db.query(models.ReconciliacaoFinanceira).filter_by(ano=2026, modulo="despesa_secretaria").all()
        self.assertEqual(len(rows), 2)

    def test_valores_decimal(self):
        self._add_indicador(
            nivel_confiabilidade="consolidado",
            totais_consolidados=True,
            total_pago=Decimal("100.00"),
            valor_pago_coletado=Decimal("100.00"),
        )
        self.db.commit()
        reconciliation.gerar_reconciliacao_financeira(self.db, ano=2026, mes=1, modulo="despesa_secretaria")
        rec = self.db.query(models.ReconciliacaoFinanceira).first()
        self.assertIsInstance(rec.valor_mensal_coletado, Decimal)
        self.assertIsInstance(rec.valor_anual_por_soma_mensal, Decimal)
        self.assertIsInstance(rec.valor_total_oficial, Decimal)

    def test_sem_indicadores_validos_nao_cria(self):
        self._add_indicador(valor_pago_coletado=None, total_pago=None, totais_consolidados=False)
        self.db.commit()
        result = reconciliation.gerar_reconciliacao_financeira(self.db, ano=2026, mes=1, modulo="despesa_secretaria")
        self.assertGreaterEqual(result["registros_ignorados"], 1)
        self.assertEqual(self.db.query(models.ReconciliacaoFinanceira).count(), 0)


if __name__ == "__main__":
    unittest.main()
