import os
import sys
import unittest
from decimal import Decimal

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from app.analytics.reconciliation import reconcile_financial_values
from app.models import models


class MonthlyIndicatorAndReconciliationTestCase(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        models.Base.metadata.create_all(bind=self.engine)
        self.Session = sessionmaker(bind=self.engine)
        self.db = self.Session()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_partial_indicator_keeps_totals_null_and_collected_values(self):
        indicador = models.IndicadorFinanceiroMensal(
            ano=2026,
            mes=1,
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
            observacoes="dados mensais observados",
        )
        self.db.add(indicador)
        self.db.commit()

        saved = self.db.query(models.IndicadorFinanceiroMensal).first()
        self.assertIsNone(saved.total_pago)
        self.assertEqual(saved.valor_pago_coletado, Decimal("80.00"))
        self.assertFalse(saved.totais_consolidados)

    def test_reconciliation_marks_sem_total_oficial(self):
        result = reconcile_financial_values(
            valor_mensal_coletado=Decimal("100.00"),
            valor_anual_por_soma_mensal=Decimal("1200.00"),
            valor_total_oficial=None,
            seguro_para_soma=True,
        )
        self.assertEqual(result["status"], "sem_total_oficial")
        self.assertIsNone(result["diferenca_absoluta"])
        self.assertIsNone(result["diferenca_percentual"])


if __name__ == "__main__":
    unittest.main()

