import os
import sys
import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

# Evita conexao com banco externo durante este teste de endpoint.
os.environ.setdefault("DATABASE_URL", "sqlite:///./test_admin_silver_dedup.db")
os.environ.setdefault("ADMIN_TOKEN", "token-teste-admin")

from app import main as app_main


class AdminSilverDedupEndpointTestCase(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app_main.app)

    def setUp(self):
        app_main.ADMIN_TOKEN = "token-teste-admin"
        app_main.ADMIN_RATE_LIMIT_ANALYTICS = 999
        app_main._admin_rate_hits.clear()

    def test_endpoint_exige_token_admin(self):
        response = self.client.post("/admin/silver/deduplicar?ano=2025")
        self.assertEqual(response.status_code, 401)

    @patch("app.main.silver_normalizer.deduplicar_silver")
    def test_dry_run_padrao_nao_regera_pipeline(self, dedupe_mock):
        dedupe_mock.return_value = {
            "ano": 2025,
            "modulo": "despesa_secretaria",
            "dry_run": True,
            "grupos_duplicados": 16,
            "registros_analisados": 32,
            "registros_mantidos": 16,
            "registros_removidos": 16,
            "valor_pago_antes": 6228701986.24,
            "valor_pago_depois": 3114350993.12,
            "raw_preservado": True,
            "observacoes": [],
        }
        response = self.client.post(
            "/admin/silver/deduplicar?ano=2025&modulo=despesa_secretaria",
            headers={"X-Admin-Token": "token-teste-admin"},
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertTrue(payload["dry_run"])
        self.assertTrue(payload["raw_preservado"])
        self.assertFalse(payload["regerado_gold"])
        self.assertFalse(payload["regerado_reconciliacao"])
        dedupe_mock.assert_called_once()

    @patch("app.main.reconciliation_service.gerar_reconciliacao_financeira")
    @patch("app.main.gold_indicators.gerar_indicadores_mensais")
    @patch("app.main.silver_normalizer.deduplicar_silver")
    def test_execucao_real_regera_gold_e_reconciliacao(
        self,
        dedupe_mock,
        gold_mock,
        reconciliation_mock,
    ):
        dedupe_mock.return_value = {
            "ano": 2025,
            "modulo": "despesa_secretaria",
            "dry_run": False,
            "grupos_duplicados": 16,
            "registros_analisados": 32,
            "registros_mantidos": 16,
            "registros_removidos": 16,
            "valor_pago_antes": 6228701986.24,
            "valor_pago_depois": 3114350993.12,
            "raw_preservado": True,
            "observacoes": [],
        }
        gold_mock.return_value = {"indicadores_atualizados": 1}
        reconciliation_mock.return_value = {"reconciliacoes_atualizadas": 1}

        response = self.client.post(
            "/admin/silver/deduplicar?ano=2025&modulo=despesa_secretaria&dry_run=false&regerar_gold=true&regerar_reconciliacao=true",
            headers={"X-Admin-Token": "token-teste-admin"},
        )
        self.assertEqual(response.status_code, 200)
        payload = response.json()
        self.assertFalse(payload["dry_run"])
        self.assertTrue(payload["regerado_gold"])
        self.assertTrue(payload["regerado_reconciliacao"])
        self.assertEqual(payload["gold"]["indicadores_atualizados"], 1)
        self.assertEqual(payload["reconciliacao"]["reconciliacoes_atualizadas"], 1)

        dedupe_mock.assert_called_once()
        gold_mock.assert_called_once()
        reconciliation_mock.assert_called_once()


if __name__ == "__main__":
    unittest.main()
