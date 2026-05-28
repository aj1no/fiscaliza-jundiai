import os
import sys
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from app.collectors.portal_source_validation import safe_money_to_decimal, validate_portal_response


class PortalSourceValidationTestCase(unittest.TestCase):
    def test_html_with_template_marker_is_detected(self):
        payload = b"<html><body>{{result.pago}}</body></html>"
        result = validate_portal_response(
            modulo="despesa_secretaria",
            url_real="https://exemplo.local/despesas",
            status_http=200,
            content_type="text/html",
            payload_bytes=payload,
        )
        self.assertEqual(result["status"], "html_template_detectado")
        self.assertTrue(result["html_template_detectado"])
        self.assertFalse(result["fonte_valida"])

    def test_html_with_download_buttons_does_not_feed_financial_indicator(self):
        payload = b"<html><button>Download em CSV</button><button>Download em XLS</button></html>"
        result = validate_portal_response(
            modulo="despesa_secretaria",
            url_real="https://exemplo.local/despesas",
            status_http=200,
            content_type="text/html",
            payload_bytes=payload,
        )
        self.assertIn(result["status"], {"html_template_detectado", "sem_dados_tabulares"})
        self.assertFalse(result["seguro_para_indicador"])
        self.assertFalse(result["fonte_valida"])

    def test_json_with_expected_financial_fields_passes(self):
        payload = (
            b'[{"descricao":"SECR. SAUDE","empenhado":"100.00","liquidado":"80.00","pago":"70.00"}]'
        )
        result = validate_portal_response(
            modulo="despesa_secretaria",
            url_real="https://exemplo.local/despesas",
            status_http=200,
            content_type="application/json",
            payload_bytes=payload,
        )
        self.assertEqual(result["status"], "json_valido")
        self.assertTrue(result["fonte_valida"])
        self.assertTrue(result["tem_dados_tabulares"])

    def test_csv_with_expected_header_passes(self):
        payload = (
            "descricao;empenhado;liquidado;pago\n"
            "SECR. EDUCACAO;100,00;90,00;80,00\n"
        ).encode("utf-8")
        result = validate_portal_response(
            modulo="despesa_secretaria",
            url_real="https://exemplo.local/despesas.csv",
            status_http=200,
            content_type="text/csv",
            payload_bytes=payload,
        )
        self.assertEqual(result["status"], "csv_valido")
        self.assertTrue(result["fonte_valida"])
        self.assertTrue(result["tem_dados_tabulares"])

    def test_empty_response_is_rejected(self):
        result = validate_portal_response(
            modulo="receita_classificacao",
            url_real="https://exemplo.local/receitas",
            status_http=200,
            content_type="application/json",
            payload_bytes=b"",
        )
        self.assertEqual(result["status"], "sem_dados_tabulares")
        self.assertFalse(result["fonte_valida"])

    def test_unknown_money_value_does_not_become_zero(self):
        self.assertIsNone(safe_money_to_decimal("sem_valor"))
        self.assertIsNone(safe_money_to_decimal("N/A"))
        self.assertIsNone(safe_money_to_decimal(None))


if __name__ == "__main__":
    unittest.main()

