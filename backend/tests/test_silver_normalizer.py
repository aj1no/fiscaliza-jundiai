import json
import os
import sys
import tempfile
import unittest
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from app.analytics import gold_indicators, silver_normalizer
from app.models import models


class SilverNormalizerTestCase(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        models.Base.metadata.create_all(bind=self.engine)
        self.Session = sessionmaker(bind=self.engine)
        self.db = self.Session()
        self.tmp_dir = tempfile.TemporaryDirectory()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()
        self.tmp_dir.cleanup()

    def _write_temp(self, name, content, mode="wb"):
        path = os.path.join(self.tmp_dir.name, name)
        with open(path, mode) as file:
            file.write(content)
        return path

    def _raw_base(self, **overrides):
        payload = {
            "fonte": "portal_transparencia",
            "modulo": "despesa_secretaria",
            "url_visual": "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/ClassificacaoOrcamentaria",
            "url_real": "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesasPorClassificacao",
            "metodo": "GET",
            "parametros_json": json.dumps({"ano": "2026", "data_inicial": "1", "data_final": "1", "tipo": "1"}),
            "ano": 2026,
            "mes": 1,
            "data_inicio": date(2026, 1, 1),
            "data_fim": date(2026, 1, 31),
            "granularidade": "mensal",
            "status_http": 200,
            "content_type": "application/json",
            "tamanho_bytes": 0,
            "hash_conteudo": "rawhash",
            "caminho_arquivo": None,
            "conteudo_texto": None,
            "data_coleta": datetime.utcnow(),
            "passou_validacao": True,
            "status_validacao": "json_valido",
            "motivo_rejeicao": None,
            "tem_template_html": False,
            "tem_dados_tabulares": True,
            "tem_total_geral": False,
            "possui_hierarquia": False,
            "seguro_para_indicador": True,
            "observacoes": "raw teste",
        }
        payload.update(overrides)
        return models.RawPortalResponse(**payload)

    def test_raw_invalido_nao_gera_silver(self):
        json_path = self._write_temp(
            "invalid.json",
            json.dumps([{"descricao": "SECR", "empenhado": "100"}], ensure_ascii=False).encode("utf-8"),
        )
        raw = self._raw_base(
            caminho_arquivo=json_path,
            passou_validacao=False,
            status_validacao="html_template_detectado",
            content_type="text/html",
            tem_template_html=True,
            seguro_para_indicador=False,
        )
        self.db.add(raw)
        self.db.commit()

        result = silver_normalizer.normalizar_silver_pendentes(self.db)
        self.assertEqual(result["raws_processados"], 0)
        self.assertEqual(self.db.query(models.DespesaNormalizada).count(), 0)
        self.assertEqual(self.db.query(models.ReceitaNormalizada).count(), 0)

    def test_raw_despesa_valido_gera_despesas_normalizadas(self):
        records = [{
            "descricao": "SECR. SAUDE",
            "empenhado": "R$ 1.234,56",
            "liquidado": "R$ 900,00",
            "pago": "R$ 800,10",
            "data_fim": "31/01/2026",
        }]
        json_path = self._write_temp("despesa.json", json.dumps(records, ensure_ascii=False).encode("utf-8"))
        raw = self._raw_base(caminho_arquivo=json_path)
        self.db.add(raw)
        self.db.add(models.ColetaSnapshot(
            fonte="portal_transparencia",
            categoria="despesa_secretaria",
            tipo_documento="despesa_secretaria",
            ano=2026,
            mes=1,
            nivel_confiabilidade="parcial",
            coleta_completa=False,
            criado_em=datetime.utcnow(),
        ))
        self.db.commit()

        result = silver_normalizer.normalizar_silver_pendentes(self.db)
        self.assertEqual(result["despesas_criadas"], 1)
        saved = self.db.query(models.DespesaNormalizada).first()
        self.assertEqual(saved.secretaria, "SECR. SAUDE")
        self.assertEqual(saved.valor_empenhado, Decimal("1234.56"))
        self.assertEqual(saved.valor_pago, Decimal("800.10"))
        self.assertEqual(saved.nivel_confiabilidade, "parcial")

    def test_raw_receita_valido_gera_receitas_normalizadas(self):
        records = [{
            "rubrica_receita": "111111111111111",
            "descricao": "RECEITA X",
            "orcado": "2.000,00",
            "arrecadado": "1.500,30",
            "situacao": "ARRECADADO",
            "tipo": "TRIBUTARIA",
        }]
        json_path = self._write_temp("receita.json", json.dumps(records, ensure_ascii=False).encode("utf-8"))
        raw = self._raw_base(
            modulo="receita_classificacao",
            caminho_arquivo=json_path,
            url_visual="https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/ClassificacaoOrcamentaria",
            url_real="https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/GetReceitasPorClassificacao",
            parametros_json=json.dumps({"ano": "2026", "mes_inicial": "1", "mes_final": "1"}),
        )
        self.db.add(raw)
        self.db.add(models.ColetaSnapshot(
            fonte="portal_transparencia",
            categoria="receita_classificacao",
            tipo_documento="receita_classificacao",
            ano=2026,
            mes=1,
            nivel_confiabilidade="parcial",
            coleta_completa=False,
            criado_em=datetime.utcnow(),
        ))
        self.db.commit()

        result = silver_normalizer.normalizar_silver_pendentes(self.db)
        self.assertEqual(result["receitas_criadas"], 1)
        saved = self.db.query(models.ReceitaNormalizada).first()
        self.assertEqual(saved.rubrica, "111111111111111")
        self.assertEqual(saved.valor_previsto, Decimal("2000.00"))
        self.assertEqual(saved.valor_arrecadado, Decimal("1500.30"))

    def test_rodar_duas_vezes_nao_duplica_silver(self):
        records = [{"descricao": "SECR. EDUCACAO", "empenhado": "100,00", "liquidado": "90,00", "pago": "80,00"}]
        json_path = self._write_temp("dedupe.json", json.dumps(records, ensure_ascii=False).encode("utf-8"))
        raw = self._raw_base(caminho_arquivo=json_path)
        self.db.add(raw)
        self.db.commit()

        silver_normalizer.normalizar_silver_pendentes(self.db)
        silver_normalizer.normalizar_silver_pendentes(self.db)
        self.assertEqual(self.db.query(models.DespesaNormalizada).count(), 1)

    def test_parse_monetario_brasileiro(self):
        self.assertEqual(silver_normalizer.parse_money_decimal("R$ 1.234,56"), Decimal("1234.56"))
        self.assertEqual(silver_normalizer.parse_money_decimal("2.000,00"), Decimal("2000.00"))
        self.assertIsNone(silver_normalizer.parse_money_decimal("sem dado"))

    def test_dado_parcial_permanece_parcial_no_silver(self):
        records = [{"descricao": "SECR. CULTURA", "empenhado": "10,00", "liquidado": "9,00", "pago": "8,00"}]
        json_path = self._write_temp("parcial.json", json.dumps(records, ensure_ascii=False).encode("utf-8"))
        raw = self._raw_base(caminho_arquivo=json_path)
        self.db.add(raw)
        self.db.add(models.ColetaSnapshot(
            fonte="portal_transparencia",
            categoria="despesa_secretaria",
            tipo_documento="despesa_secretaria",
            ano=2026,
            mes=1,
            nivel_confiabilidade="parcial",
            coleta_completa=False,
            criado_em=datetime.utcnow(),
        ))
        self.db.commit()

        silver_normalizer.normalizar_silver_pendentes(self.db)
        saved = self.db.query(models.DespesaNormalizada).first()
        self.assertEqual(saved.nivel_confiabilidade, "parcial")

    def test_receita_hierarquica_sem_total_geral_permanece_insegura(self):
        records = [{
            "rubrica_receita": "111111111111111",
            "descricao": "Receita detalhada sem total",
            "orcado": "500,00",
            "arrecadado": "200,00",
        }]
        json_path = self._write_temp("receita-insegura.json", json.dumps(records, ensure_ascii=False).encode("utf-8"))
        raw = self._raw_base(
            modulo="receita_classificacao",
            caminho_arquivo=json_path,
            possui_hierarquia=True,
            tem_total_geral=False,
            seguro_para_indicador=False,
            url_visual="https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/ClassificacaoOrcamentaria",
            url_real="https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/GetReceitasPorClassificacao",
        )
        self.db.add(raw)
        self.db.add(models.ColetaSnapshot(
            fonte="portal_transparencia",
            categoria="receita_classificacao",
            tipo_documento="receita_classificacao",
            ano=2026,
            mes=1,
            nivel_confiabilidade="consolidado",
            coleta_completa=True,
            criado_em=datetime.utcnow(),
        ))
        self.db.commit()

        silver_normalizer.normalizar_silver_pendentes(self.db)
        saved = self.db.query(models.ReceitaNormalizada).first()
        self.assertEqual(saved.nivel_confiabilidade, "inseguro_para_soma")

    def test_csv_receita_tipo_3_reconhece_linhas_oficiais_de_total(self):
        csv_payload = (
            "tipo;descricao;orcado;arrecadado;rubrica_receita\n"
            "1;RECEITA DETALHADA;1000.00;500.00;111111111111111\n"
            "3;TOTAL RECEITA OR\u00c7AMENT\u00c1RIA;0.00;1380969151.56;\n"
            "3;TOTAL RECEITA EXTRA - OR\u00c7AMENT\u00c1RIA;0.00;78166550.18;\n"
            "3;TOTAL GERAL DAS RECEITAS;0.00;1459135701.74;\n"
        )
        csv_path = self._write_temp("receitas-classificacao-orcamentaria-de-1-a-5-de-2026.csv", csv_payload, mode="w")
        raw = self._raw_base(
            modulo="receita_classificacao",
            caminho_arquivo=csv_path,
            content_type="text/csv",
            possui_hierarquia=True,
            tem_total_geral=True,
            seguro_para_indicador=True,
            url_visual="https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/ClassificacaoOrcamentaria#barra-superior",
            url_real="https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/GetReceitasPorClassificacao",
            parametros_json=json.dumps({"ano": "2026", "mes_inicial": "1", "mes_final": "5"}),
        )
        self.db.add(raw)
        self.db.add(models.ColetaSnapshot(
            fonte="portal_transparencia",
            categoria="receita_classificacao",
            tipo_documento="receita_classificacao",
            ano=2026,
            mes=5,
            nivel_confiabilidade="parcial",
            coleta_completa=False,
            criado_em=datetime.utcnow(),
        ))
        self.db.commit()

        result = silver_normalizer.normalizar_silver_pendentes(self.db)
        self.assertEqual(result["receitas_criadas"], 4)

        receitas = self.db.query(models.ReceitaNormalizada).all()
        total_orc = next(item for item in receitas if "TOTAL RECEITA ORÇAMENTÁRIA" in str(item.descricao or ""))
        total_extra = next(item for item in receitas if "TOTAL RECEITA EXTRA - ORÇAMENTÁRIA" in str(item.descricao or ""))
        total_geral = next(item for item in receitas if "TOTAL GERAL DAS RECEITAS" in str(item.descricao or ""))

        self.assertEqual(total_orc.valor_arrecadado, Decimal("1380969151.56"))
        self.assertEqual(total_extra.valor_arrecadado, Decimal("78166550.18"))
        self.assertEqual(total_geral.valor_arrecadado, Decimal("1459135701.74"))
        self.assertEqual(total_orc.nivel_confiabilidade, "consolidado")
        self.assertIn("linha_total_oficial=total_receita_orcamentaria", str(total_orc.observacoes or ""))
        self.assertIn("linha_total_oficial=total_receita_extra_orcamentaria", str(total_extra.observacoes or ""))
        self.assertIn("linha_total_oficial=total_geral_das_receitas", str(total_geral.observacoes or ""))

    def test_dois_raws_identicos_nao_duplicam_despesas_na_silver(self):
        records = [{
            "descricao": "SECR. SAUDE",
            "empenhado": "1.000,00",
            "liquidado": "900,00",
            "pago": "800,00",
            "data_inicio": "01/01/2025",
            "data_fim": "31/12/2025",
        }]
        json_path = self._write_temp("despesa-raw-logico.json", json.dumps({"retorno": records}, ensure_ascii=False).encode("utf-8"))
        raw_1 = self._raw_base(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            caminho_arquivo=json_path,
            hash_conteudo="same-hash-2025",
            parametros_json=json.dumps({"ano": "2025", "data_inicial": "1", "data_final": "12", "tipo": "1"}, sort_keys=True),
        )
        raw_2 = self._raw_base(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            caminho_arquivo=json_path,
            hash_conteudo="same-hash-2025",
            parametros_json=json.dumps({"data_final": "12", "data_inicial": "1", "tipo": "1", "ano": "2025"}, sort_keys=True),
            data_coleta=datetime.utcnow(),
        )
        self.db.add_all([raw_1, raw_2])
        self.db.commit()

        result = silver_normalizer.normalizar_silver_pendentes(
            self.db,
            target_year=2025,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
        )

        # Vale so a resposta mais recente da mesma consulta.
        self.assertEqual(
            [d.raw_response_id for d in self.db.query(models.DespesaNormalizada)], [raw_2.id]
        )
        self.assertEqual(result["silver_despesa_deduplicacao"]["linhas_removidas"], 0)

    def test_reprocessar_silver_duas_vezes_com_raws_duplicados_nao_duplica(self):
        records = [{
            "descricao": "SECR. EDUCACAO",
            "empenhado": "500,00",
            "liquidado": "400,00",
            "pago": "300,00",
            "data_inicio": "01/01/2025",
            "data_fim": "31/12/2025",
        }]
        json_path = self._write_temp("despesa-raw-dup-reprocess.json", json.dumps({"retorno": records}, ensure_ascii=False).encode("utf-8"))
        raw_1 = self._raw_base(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            caminho_arquivo=json_path,
            hash_conteudo="same-hash-2025-reprocess",
        )
        raw_2 = self._raw_base(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            caminho_arquivo=json_path,
            hash_conteudo="same-hash-2025-reprocess",
        )
        self.db.add_all([raw_1, raw_2])
        self.db.commit()

        silver_normalizer.normalizar_silver_pendentes(self.db, target_year=2025, mes_inicial=1, mes_final=12, granularidade="anual")
        silver_normalizer.normalizar_silver_pendentes(self.db, target_year=2025, mes_inicial=1, mes_final=12, granularidade="anual")
        self.assertEqual(self.db.query(models.DespesaNormalizada).count(), 1)

    def test_deduplicacao_legacy_remove_duplicatas_existentes_da_silver(self):
        raw_1 = self._raw_base(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            hash_conteudo="legacy-dup-hash",
        )
        raw_2 = self._raw_base(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            hash_conteudo="legacy-dup-hash",
            data_coleta=datetime.utcnow(),
        )
        self.db.add_all([raw_1, raw_2])
        self.db.flush()

        common = {
            "ano": 2025,
            "mes": None,
            "mes_inicial": 1,
            "mes_final": 12,
            "granularidade": "anual",
            "secretaria": "SECR. SAUDE",
            "valor_empenhado": Decimal("1000.00"),
            "valor_liquidado": Decimal("900.00"),
            "valor_pago": Decimal("800.00"),
            "fonte_url": "https://exemplo.local/despesa",
            "nivel_confiabilidade": "parcial",
        }
        self.db.add(models.DespesaNormalizada(raw_response_id=raw_1.id, hash_registro="legacy-hash-1", **common))
        self.db.add(models.DespesaNormalizada(raw_response_id=raw_2.id, hash_registro="legacy-hash-2", **common))
        self.db.commit()

        before = self.db.query(models.DespesaNormalizada).count()
        stats = silver_normalizer.deduplicar_despesas_normalizadas(
            self.db,
            target_year=2025,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
        )
        self.db.commit()
        after = self.db.query(models.DespesaNormalizada).count()

        self.assertEqual(before, 2)
        self.assertEqual(after, 1)
        self.assertEqual(stats["linhas_removidas"], 1)
        self.assertEqual(stats["grupos_duplicados"], 1)

    def test_gold_nao_reapresenta_valor_dobrado_quando_raw_duplicado(self):
        records = {
            "retorno": [
                {"descricao": "SECR. A", "empenhado": "1000000000.00", "liquidado": "950000000.00", "pago": "900000000.00", "data_inicio": "01/01/2025", "data_fim": "31/12/2025"},
                {"descricao": "SECR. B", "empenhado": "900000000.00", "liquidado": "850000000.00", "pago": "800000000.00", "data_inicio": "01/01/2025", "data_fim": "31/12/2025"},
                {"descricao": "SECR. C", "empenhado": "700000000.00", "liquidado": "650000000.00", "pago": "600000000.00", "data_inicio": "01/01/2025", "data_fim": "31/12/2025"},
                {"descricao": "SECR. D", "empenhado": "900000000.00", "liquidado": "850000000.00", "pago": "814350993.12", "data_inicio": "01/01/2025", "data_fim": "31/12/2025"},
            ]
        }
        json_path = self._write_temp("despesa-2025-valor-esperado.json", json.dumps(records, ensure_ascii=False).encode("utf-8"))
        raw_1 = self._raw_base(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            caminho_arquivo=json_path,
            hash_conteudo="hash-3114",
            parametros_json=json.dumps({"ano": "2025", "data_inicial": "1", "data_final": "12", "tipo": "1"}, sort_keys=True),
        )
        raw_2 = self._raw_base(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            caminho_arquivo=json_path,
            hash_conteudo="hash-3114",
            parametros_json=json.dumps({"ano": "2025", "data_inicial": "1", "data_final": "12", "tipo": "1"}, sort_keys=True),
        )
        self.db.add_all([raw_1, raw_2])
        self.db.commit()

        silver_normalizer.normalizar_silver_pendentes(self.db, target_year=2025, mes_inicial=1, mes_final=12, granularidade="anual")
        gold_indicators.gerar_indicadores_mensais(self.db, ano=2025)

        rows = self.db.query(models.IndicadorFinanceiroMensal).filter(
            models.IndicadorFinanceiroMensal.ano == 2025,
            models.IndicadorFinanceiroMensal.modulo == "despesa_secretaria",
        ).all()
        total = sum((row.valor_pago_coletado or Decimal("0")) for row in rows)
        self.assertEqual(total, Decimal("3114350993.12"))
        self.assertNotEqual(total, Decimal("6228701986.24"))

    def test_deduplicar_silver_dry_run_nao_remove_registros(self):
        raw_1 = self._raw_base(ano=2025, mes=None, mes_inicial=1, mes_final=12, granularidade="anual", hash_conteudo="dup-dry")
        raw_2 = self._raw_base(ano=2025, mes=None, mes_inicial=1, mes_final=12, granularidade="anual", hash_conteudo="dup-dry")
        self.db.add_all([raw_1, raw_2])
        self.db.flush()

        common = {
            "ano": 2025,
            "mes": None,
            "mes_inicial": 1,
            "mes_final": 12,
            "granularidade": "anual",
            "secretaria": "SECR. TESTE",
            "valor_empenhado": Decimal("100.00"),
            "valor_liquidado": Decimal("90.00"),
            "valor_pago": Decimal("80.00"),
            "fonte_url": "https://exemplo.local/despesa",
            "nivel_confiabilidade": "parcial",
        }
        self.db.add(models.DespesaNormalizada(raw_response_id=raw_1.id, hash_registro="dry-1", **common))
        self.db.add(models.DespesaNormalizada(raw_response_id=raw_2.id, hash_registro="dry-2", **common))
        self.db.commit()

        raw_before = self.db.query(models.RawPortalResponse).count()
        silver_before = self.db.query(models.DespesaNormalizada).count()

        stats = silver_normalizer.deduplicar_silver(
            self.db,
            target_year=2025,
            modulo="despesa_secretaria",
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            dry_run=True,
        )

        raw_after = self.db.query(models.RawPortalResponse).count()
        silver_after = self.db.query(models.DespesaNormalizada).count()

        self.assertEqual(raw_before, raw_after)
        self.assertEqual(silver_before, silver_after)
        self.assertEqual(stats["grupos_duplicados"], 1)
        self.assertEqual(stats["registros_removidos"], 1)
        self.assertEqual(stats["registros_mantidos"], 1)
        self.assertEqual(stats["valor_pago_antes"], 160.0)
        self.assertEqual(stats["valor_pago_depois"], 80.0)
        self.assertTrue(stats["raw_preservado"])

    def test_deduplicar_silver_execucao_real_remove_duplicatas_e_preserva_raw(self):
        raw_1 = self._raw_base(ano=2025, mes=None, mes_inicial=1, mes_final=12, granularidade="anual", hash_conteudo="dup-real")
        raw_2 = self._raw_base(ano=2025, mes=None, mes_inicial=1, mes_final=12, granularidade="anual", hash_conteudo="dup-real")
        self.db.add_all([raw_1, raw_2])
        self.db.flush()

        common = {
            "ano": 2025,
            "mes": None,
            "mes_inicial": 1,
            "mes_final": 12,
            "granularidade": "anual",
            "secretaria": "SECR. TESTE REAL",
            "valor_empenhado": Decimal("500.00"),
            "valor_liquidado": Decimal("450.00"),
            "valor_pago": Decimal("400.00"),
            "fonte_url": "https://exemplo.local/despesa-real",
            "nivel_confiabilidade": "parcial",
        }
        self.db.add(models.DespesaNormalizada(raw_response_id=raw_1.id, hash_registro="real-1", **common))
        self.db.add(models.DespesaNormalizada(raw_response_id=raw_2.id, hash_registro="real-2", **common))
        self.db.commit()

        raw_before = self.db.query(models.RawPortalResponse).count()
        stats = silver_normalizer.deduplicar_silver(
            self.db,
            target_year=2025,
            modulo="despesa_secretaria",
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            dry_run=False,
        )

        raw_after = self.db.query(models.RawPortalResponse).count()
        silver_after = self.db.query(models.DespesaNormalizada).count()

        self.assertEqual(raw_before, raw_after)
        self.assertEqual(silver_after, 1)
        self.assertEqual(stats["registros_removidos"], 1)
        self.assertEqual(stats["valor_pago_antes"], 800.0)
        self.assertEqual(stats["valor_pago_depois"], 400.0)
        self.assertTrue(stats["raw_preservado"])

    def test_deduplicacao_sem_grupo_duplicado_retorna_zero_removidos(self):
        raw = self._raw_base(ano=2025, mes=None, mes_inicial=1, mes_final=12, granularidade="anual", hash_conteudo="no-dup")
        self.db.add(raw)
        self.db.flush()
        self.db.add(models.DespesaNormalizada(
            raw_response_id=raw.id,
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            secretaria="SECR. UNICA",
            valor_empenhado=Decimal("100.00"),
            valor_liquidado=Decimal("90.00"),
            valor_pago=Decimal("80.00"),
            fonte_url="https://exemplo.local/unica",
            hash_registro="no-dup-hash",
            nivel_confiabilidade="parcial",
        ))
        self.db.commit()

        stats = silver_normalizer.deduplicar_silver(
            self.db,
            target_year=2025,
            modulo="despesa_secretaria",
            dry_run=False,
        )
        self.assertEqual(stats["grupos_duplicados"], 0)
        self.assertEqual(stats["registros_removidos"], 0)
        self.assertEqual(self.db.query(models.DespesaNormalizada).count(), 1)

    def test_deduplicar_despesa_nao_altera_receita_tipo_3(self):
        raw_despesa_1 = self._raw_base(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            hash_conteudo="dup-despesa-x",
        )
        raw_despesa_2 = self._raw_base(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            hash_conteudo="dup-despesa-x",
        )
        raw_receita = self._raw_base(
            modulo="receita_classificacao",
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            hash_conteudo="receita-total-oficial",
        )
        self.db.add_all([raw_despesa_1, raw_despesa_2, raw_receita])
        self.db.flush()

        self.db.add(models.DespesaNormalizada(
            raw_response_id=raw_despesa_1.id,
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            secretaria="SECR. DUP",
            valor_empenhado=Decimal("100.00"),
            valor_liquidado=Decimal("90.00"),
            valor_pago=Decimal("80.00"),
            fonte_url="https://exemplo.local/dup",
            hash_registro="dup-a",
            nivel_confiabilidade="parcial",
        ))
        self.db.add(models.DespesaNormalizada(
            raw_response_id=raw_despesa_2.id,
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            secretaria="SECR. DUP",
            valor_empenhado=Decimal("100.00"),
            valor_liquidado=Decimal("90.00"),
            valor_pago=Decimal("80.00"),
            fonte_url="https://exemplo.local/dup",
            hash_registro="dup-b",
            nivel_confiabilidade="parcial",
        ))
        self.db.add(models.ReceitaNormalizada(
            raw_response_id=raw_receita.id,
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            categoria="tipo=3::total_receita_orcamentaria",
            descricao="TOTAL RECEITA ORÇAMENTÁRIA",
            valor_arrecadado=Decimal("1380969151.56"),
            possui_total_geral=True,
            nivel_confiabilidade="consolidado",
            hash_registro="receita-total-hash",
            observacoes="linha_total_oficial=total_receita_orcamentaria",
        ))
        self.db.commit()

        receita_before = self.db.query(models.ReceitaNormalizada).count()
        silver_normalizer.deduplicar_silver(
            self.db,
            target_year=2025,
            modulo="despesa_secretaria",
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            dry_run=False,
        )
        receita_after = self.db.query(models.ReceitaNormalizada).count()

        self.assertEqual(receita_before, 1)
        self.assertEqual(receita_after, 1)

    def test_cenario_32_para_16_linhas_com_soma_corrigida(self):
        raw_1 = self._raw_base(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            hash_conteudo="dup-32-16",
        )
        raw_2 = self._raw_base(
            ano=2025,
            mes=None,
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            hash_conteudo="dup-32-16",
            data_coleta=datetime.utcnow(),
        )
        self.db.add_all([raw_1, raw_2])
        self.db.flush()

        for i in range(1, 17):
            secretaria = f"SECR. {i:02d}"
            valor_pago = Decimal("100000000.00") if i < 16 else Decimal("1614350993.12")
            common = {
                "ano": 2025,
                "mes": None,
                "mes_inicial": 1,
                "mes_final": 12,
                "granularidade": "anual",
                "secretaria": secretaria,
                "valor_empenhado": valor_pago,
                "valor_liquidado": valor_pago,
                "valor_pago": valor_pago,
                "fonte_url": "https://exemplo.local/2025",
                "nivel_confiabilidade": "parcial",
            }
            self.db.add(models.DespesaNormalizada(raw_response_id=raw_1.id, hash_registro=f"r1-{i}", **common))
            self.db.add(models.DespesaNormalizada(raw_response_id=raw_2.id, hash_registro=f"r2-{i}", **common))
        self.db.commit()

        before = self.db.query(models.DespesaNormalizada).filter(models.DespesaNormalizada.ano == 2025).count()
        stats = silver_normalizer.deduplicar_silver(
            self.db,
            target_year=2025,
            modulo="despesa_secretaria",
            mes_inicial=1,
            mes_final=12,
            granularidade="anual",
            dry_run=False,
        )
        after = self.db.query(models.DespesaNormalizada).filter(models.DespesaNormalizada.ano == 2025).count()

        total_final = self.db.query(models.DespesaNormalizada).filter(
            models.DespesaNormalizada.ano == 2025
        ).all()
        soma_final = sum((item.valor_pago or Decimal("0")) for item in total_final)

        self.assertEqual(before, 32)
        self.assertEqual(after, 16)
        self.assertEqual(stats["registros_removidos"], 16)
        self.assertEqual(stats["grupos_duplicados"], 16)
        self.assertEqual(Decimal(str(stats["valor_pago_antes"])), Decimal("6228701986.24"))
        self.assertEqual(Decimal(str(stats["valor_pago_depois"])), Decimal("3114350993.12"))
        self.assertEqual(soma_final, Decimal("3114350993.12"))


if __name__ == "__main__":
    unittest.main()
