import os
import sys
import tempfile
import unittest
from datetime import date, datetime

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from app.collectors.portal_transparencia import PortalTransparenciaCollector
from app.models import models


class PortalCollectorReliabilityTestCase(unittest.TestCase):
    def setUp(self):
        self.collector = PortalTransparenciaCollector()
        self.temp_dir = tempfile.TemporaryDirectory()
        self.collector.STORAGE_PATH = self.temp_dir.name
        os.makedirs(self.collector.STORAGE_PATH, exist_ok=True)
        self.engine = create_engine("sqlite:///:memory:")
        models.Base.metadata.create_all(bind=self.engine)
        self.Session = sessionmaker(bind=self.engine)
        self.db = self.Session()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()
        self.temp_dir.cleanup()

    def test_validate_records_shape_rejects_invalid_payload(self):
        with self.assertRaises(ValueError):
            self.collector._validate_records_shape("licitacao", [{"ano": 2026}])

    def test_dynamic_document_is_updated_when_hash_changes(self):
        doc = models.DocumentoBruto(
            fonte="portal_transparencia",
            tipo_documento="despesa_secretaria",
            titulo="Despesa 2026 - Secretaria X",
            url_origem="https://exemplo.local/despesa?ano=2026&secretaria=1",
            data_publicacao=None,
            data_coleta=datetime.utcnow(),
            formato="json",
            caminho_arquivo="old.json",
            hash_arquivo="oldhash",
            status_processamento="processado",
        )
        self.db.add(doc)
        self.db.commit()

        result = self.collector._upsert_dynamic_document(
            self.db,
            tipo_documento="despesa_secretaria",
            title="Despesa 2026 - Secretaria X",
            public_url="https://exemplo.local/despesa?ano=2026&secretaria=1",
            publication_date=None,
            content_hash="newhash",
            file_path=os.path.join(tempfile.gettempdir(), "new.csv"),
            formato="csv",
            endpoint="https://endpoint.local",
            params={"ano": "2026"},
            status_code=200,
        )
        self.assertEqual(result, "atualizado")

        updated = self.db.query(models.DocumentoBruto).filter_by(id=doc.id).first()
        self.assertEqual(updated.hash_arquivo, "newhash")
        self.assertEqual(updated.formato, "csv")
        self.assertEqual(updated.status_processamento, "coletado")

    def test_static_document_deduplication_uses_hash_and_composite_key(self):
        doc = models.DocumentoBruto(
            fonte="portal_transparencia",
            tipo_documento="licitacao",
            titulo="Licitacao 01/2026",
            url_origem="https://exemplo.local/licitacao?id=1",
            data_publicacao=None,
            data_coleta=datetime.utcnow(),
            formato="json",
            caminho_arquivo="licitacao.json",
            hash_arquivo="hash-licit-1",
            status_processamento="coletado",
        )
        self.db.add(doc)
        self.db.commit()

        duplicate_hash = self.collector._duplicate_reason(
            self.db,
            content_hash="hash-licit-1",
            url="https://exemplo.local/licitacao?id=1",
            title="Licitacao 01/2026",
            publication_date=None,
            tipo_documento="licitacao",
        )
        self.assertEqual(duplicate_hash, "hash")

        duplicate_composite = self.collector._duplicate_reason(
            self.db,
            content_hash="hash-licit-2",
            url="https://exemplo.local/licitacao?id=1",
            title="Licitacao 01/2026",
            publication_date=None,
            tipo_documento="licitacao",
        )
        self.assertEqual(duplicate_composite, "chave_composta")

    def test_dynamic_financial_same_url_new_value_updates_existing_document(self):
        public_url = "https://exemplo.local/despesa?ano=2026&secretaria=1"
        title = "Despesa 2026 - Secretaria X"
        base_payload = {
            "fonte": "portal_transparencia",
            "tipo_documento": "despesa_secretaria",
            "url_origem": public_url,
            "titulo": title,
            "ano": 2026,
            "secretaria": "Secretaria X",
            "status_processamento": "coletado",
        }

        first_result = self.collector._save_portal_document(
            self.db,
            "despesa_secretaria",
            "despesa_secretaria",
            title,
            public_url,
            dict(base_payload, valor="100.00"),
            {"descricao": "Secretaria X", "pago": "100.00"},
            {"ano": "2026"},
            "https://endpoint.local/despesa?ano=2026",
            200,
            "https://endpoint.local/despesa",
        )
        self.assertEqual(first_result, "salvo")
        first_doc = self.db.query(models.DocumentoBruto).filter(
            models.DocumentoBruto.fonte == "portal_transparencia",
            models.DocumentoBruto.tipo_documento == "despesa_secretaria",
            models.DocumentoBruto.url_origem == public_url,
        ).first()
        self.assertIsNotNone(first_doc)
        first_hash = first_doc.hash_arquivo

        second_result = self.collector._save_portal_document(
            self.db,
            "despesa_secretaria",
            "despesa_secretaria",
            title,
            public_url,
            dict(base_payload, valor="200.00"),
            {"descricao": "Secretaria X", "pago": "200.00"},
            {"ano": "2026"},
            "https://endpoint.local/despesa?ano=2026",
            200,
            "https://endpoint.local/despesa",
        )
        self.assertEqual(second_result, "atualizado")

        docs = self.db.query(models.DocumentoBruto).filter(
            models.DocumentoBruto.fonte == "portal_transparencia",
            models.DocumentoBruto.tipo_documento == "despesa_secretaria",
            models.DocumentoBruto.url_origem == public_url,
        ).all()
        self.assertEqual(len(docs), 1)
        self.assertEqual(docs[0].status_processamento, "coletado")
        self.assertNotEqual(docs[0].hash_arquivo, first_hash)

    def test_record_snapshot_is_append_only_for_traceability(self):
        self.collector._record_snapshot(
            self.db,
            categoria="despesa_secretaria",
            tipo_documento="despesa_secretaria",
            ano=2026,
            endpoint="https://endpoint.local/despesa",
            params={"ano": "2026", "page": "1"},
            status_code=200,
            registros_encontrados=18,
            registros_coletados=18,
            registros_novos=0,
            registros_atualizados=0,
            limite_aplicado=150,
            total_itens_informado=18,
            hash_conteudo="hash-1",
            coleta_completa=True,
            nivel_confiabilidade="consolidado",
            observacoes=["primeira coleta"],
        )
        self.collector._record_snapshot(
            self.db,
            categoria="despesa_secretaria",
            tipo_documento="despesa_secretaria",
            ano=2026,
            endpoint="https://endpoint.local/despesa",
            params={"ano": "2026", "page": "1"},
            status_code=200,
            registros_encontrados=18,
            registros_coletados=18,
            registros_novos=1,
            registros_atualizados=0,
            limite_aplicado=150,
            total_itens_informado=18,
            hash_conteudo="hash-2",
            coleta_completa=True,
            nivel_confiabilidade="consolidado",
            observacoes=["segunda coleta"],
        )

        snapshots = self.db.query(models.ColetaSnapshot).filter(
            models.ColetaSnapshot.fonte == "portal_transparencia",
            models.ColetaSnapshot.categoria == "despesa_secretaria",
            models.ColetaSnapshot.ano == 2026,
        ).all()
        self.assertEqual(len(snapshots), 2)

    def test_record_snapshot_stores_month_and_period_metadata(self):
        self.collector._record_snapshot(
            self.db,
            categoria="receita_classificacao",
            tipo_documento="receita_classificacao",
            ano=2026,
            mes=1,
            data_inicio=date(2026, 1, 1),
            data_fim=date(2026, 1, 31),
            granularidade="mensal",
            endpoint="https://endpoint.local/receitas",
            params={"ano": "2026", "mes_inicial": "1", "mes_final": "1"},
            status_code=200,
            registros_encontrados=10,
            registros_coletados=10,
            registros_novos=10,
            registros_atualizados=0,
            limite_aplicado=100,
            total_itens_informado=10,
            hash_conteudo="hash-periodo",
            coleta_completa=True,
            nivel_confiabilidade="consolidado",
            observacoes=["coleta mensal de janeiro"],
        )
        snapshot = self.db.query(models.ColetaSnapshot).filter_by(hash_conteudo="hash-periodo").first()
        self.assertIsNotNone(snapshot)
        self.assertEqual(snapshot.mes, 1)
        self.assertEqual(snapshot.granularidade, "mensal")
        self.assertEqual(snapshot.data_inicio, date(2026, 1, 1))
        self.assertEqual(snapshot.data_fim, date(2026, 1, 31))

    def test_raw_response_saves_hash_content_type_status_and_params(self):
        class DummyResponse:
            status_code = 200
            url = "https://exemplo.local/api/despesas"
            headers = {"Content-Type": "application/json"}
            content = b'[{"descricao":"SECR. SAUDE","empenhado":"1","liquidado":"1","pago":"1"}]'

        raw_entry, validation = self.collector._save_raw_portal_response(
            self.db,
            modulo="despesa_secretaria",
            url_visual="https://exemplo.local/despesas",
            url_real="https://exemplo.local/api/despesas",
            metodo="GET",
            params={"ano": "2026"},
            response=DummyResponse(),
            ano=2026,
            mes=None,
            data_inicio=date(2026, 1, 1),
            data_fim=date(2026, 12, 31),
            granularidade="anual",
        )
        self.assertIsNotNone(raw_entry)
        self.assertTrue(bool(raw_entry.hash_conteudo))
        self.assertEqual(raw_entry.status_http, 200)
        self.assertEqual(raw_entry.content_type, "application/json")
        self.assertIn('"ano":"2026"', raw_entry.parametros_json)
        self.assertEqual(validation["status"], "json_valido")

    def test_monthly_expense_documents_do_not_overwrite_each_other(self):
        base_record = {
            "descricao": "SECR. SAUDE",
            "secretaria": "14",
            "empenhado": "100.00",
            "liquidado": "80.00",
            "pago": "70.00",
        }

        jan_result = self.collector._save_portal_document(
            self.db,
            "despesa_secretaria",
            "despesa_secretaria",
            "Despesa 2026/01 - SECR. SAUDE",
            "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/ClassificacaoOrcamentaria?ano=2026&data_inicial=1&data_final=1&tipo=1&secretaria=14&granularidade=mensal",
            {
                "fonte": "portal_transparencia",
                "tipo_documento": "despesa_secretaria",
                "titulo": "Despesa 2026/01 - SECR. SAUDE",
                "ano": 2026,
                "mes": 1,
                "granularidade": "mensal",
            },
            dict(base_record),
            {"ano": "2026", "data_inicial": "1", "data_final": "1", "tipo": "1"},
            "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesasPorClassificacao",
            200,
            "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesasPorClassificacao",
        )
        feb_result = self.collector._save_portal_document(
            self.db,
            "despesa_secretaria",
            "despesa_secretaria",
            "Despesa 2026/02 - SECR. SAUDE",
            "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/ClassificacaoOrcamentaria?ano=2026&data_inicial=2&data_final=2&tipo=1&secretaria=14&granularidade=mensal",
            {
                "fonte": "portal_transparencia",
                "tipo_documento": "despesa_secretaria",
                "titulo": "Despesa 2026/02 - SECR. SAUDE",
                "ano": 2026,
                "mes": 2,
                "granularidade": "mensal",
            },
            dict(base_record),
            {"ano": "2026", "data_inicial": "2", "data_final": "2", "tipo": "1"},
            "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesasPorClassificacao",
            200,
            "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesasPorClassificacao",
        )

        self.assertEqual(jan_result, "salvo")
        self.assertEqual(feb_result, "salvo")
        docs = self.db.query(models.DocumentoBruto).filter(
            models.DocumentoBruto.fonte == "portal_transparencia",
            models.DocumentoBruto.tipo_documento == "despesa_secretaria",
        ).all()
        self.assertEqual(len(docs), 2)
        self.assertNotEqual(docs[0].url_origem, docs[1].url_origem)

    def test_monthly_revenue_documents_do_not_overwrite_each_other(self):
        base_record = {
            "rubrica_receita": "111111111111111",
            "descricao": "RECEITA TESTE",
            "orcado": "1000.00",
            "arrecadado": "100.00",
            "percentual": "10.0",
        }

        jan_result = self.collector._save_portal_document(
            self.db,
            "receita_classificacao",
            "receita_classificacao",
            "Receita 2026/01 - RECEITA TESTE",
            "https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/ClassificacaoOrcamentaria?ano=2026&mes_inicial=1&mes_final=1&rubrica=111111111111111&granularidade=mensal",
            {
                "fonte": "portal_transparencia",
                "tipo_documento": "receita_classificacao",
                "titulo": "Receita 2026/01 - RECEITA TESTE",
                "ano": 2026,
                "mes": 1,
                "granularidade": "mensal",
            },
            dict(base_record),
            {"ano": "2026", "mes_inicial": "1", "mes_final": "1"},
            "https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/GetReceitasPorClassificacao",
            200,
            "https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/GetReceitasPorClassificacao",
        )
        feb_result = self.collector._save_portal_document(
            self.db,
            "receita_classificacao",
            "receita_classificacao",
            "Receita 2026/02 - RECEITA TESTE",
            "https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/ClassificacaoOrcamentaria?ano=2026&mes_inicial=2&mes_final=2&rubrica=111111111111111&granularidade=mensal",
            {
                "fonte": "portal_transparencia",
                "tipo_documento": "receita_classificacao",
                "titulo": "Receita 2026/02 - RECEITA TESTE",
                "ano": 2026,
                "mes": 2,
                "granularidade": "mensal",
            },
            dict(base_record),
            {"ano": "2026", "mes_inicial": "2", "mes_final": "2"},
            "https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/GetReceitasPorClassificacao",
            200,
            "https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/GetReceitasPorClassificacao",
        )

        self.assertEqual(jan_result, "salvo")
        self.assertEqual(feb_result, "salvo")
        docs = self.db.query(models.DocumentoBruto).filter(
            models.DocumentoBruto.fonte == "portal_transparencia",
            models.DocumentoBruto.tipo_documento == "receita_classificacao",
        ).all()
        self.assertEqual(len(docs), 2)
        self.assertNotEqual(docs[0].titulo, docs[1].titulo)

    def test_invalid_raw_template_is_stored_but_does_not_generate_financial_document(self):
        class DummyTemplateResponse:
            status_code = 200
            url = "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/ClassificacaoOrcamentaria?ano=2026&tipo_download=CSV"
            headers = {"Content-Type": "text/html; charset=utf-8"}
            content = b"<html><body>{{result.pago}} <button>Download em CSV</button></body></html>"

        original_fetch_csv = self.collector._fetch_expense_summary_csv
        try:
            self.collector._fetch_expense_summary_csv = lambda config: (
                [{"descricao": "SECR. SAUDE", "secretaria": "14", "empenhado": "1", "liquidado": "1", "pago": "1"}],
                {"ano": "2026", "data_inicial": "1", "data_final": "1", "tipo": "1", "tipo_download": "CSV"},
                DummyTemplateResponse(),
            )
            stats = self.collector._collect_expense_summaries(
                self.db,
                {
                    "ano": 2026,
                    "mes": 1,
                    "granularidade": "mensal",
                    "despesas_secretaria_limit": 10,
                },
            )
        finally:
            self.collector._fetch_expense_summary_csv = original_fetch_csv

        self.assertEqual(stats.get("fonte_invalida"), 1)
        self.assertEqual(stats.get("salvo"), 0)
        self.assertEqual(
            self.db.query(models.DocumentoBruto).filter(
                models.DocumentoBruto.fonte == "portal_transparencia",
                models.DocumentoBruto.tipo_documento == "despesa_secretaria",
            ).count(),
            0,
        )
        self.assertEqual(self.db.query(models.Despesa).count(), 0)
        self.assertEqual(self.db.query(models.Receita).count(), 0)
        self.assertEqual(self.db.query(models.IndicadorFinanceiroMensal).count(), 0)

        raw = self.db.query(models.RawPortalResponse).filter(
            models.RawPortalResponse.modulo == "despesa_secretaria"
        ).first()
        self.assertIsNotNone(raw)
        self.assertFalse(raw.passou_validacao)
        self.assertEqual(raw.status_validacao, "html_template_detectado")


if __name__ == "__main__":
    unittest.main()
