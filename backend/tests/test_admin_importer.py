import os
import sys
import unittest
from datetime import date
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from app.analytics.admin_importer import (
    build_periodo_label,
    infer_granularidade,
    normalize_header,
    parse_and_validate_csv,
    salvar_raw_receitas_csv,
    validar_periodo,
)
from app.models import models
from app.analytics import silver_normalizer, gold_indicators
from app.analytics import reconciliation as reconciliation_svc


class AdminImporterTestCase(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite:///:memory:")
        models.Base.metadata.create_all(bind=self.engine)
        self.Session = sessionmaker(bind=self.engine)
        self.db = self.Session()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_normalize_header(self):
        self.assertEqual(normalize_header("Descrição"), "descricao")
        self.assertEqual(normalize_header("Valor Orçado"), "orcado")
        self.assertEqual(normalize_header("Valor Previsto"), "orcado")
        self.assertEqual(normalize_header("Classificação"), "classificacao")
        self.assertEqual(normalize_header("Arrecadado"), "arrecadado")
        self.assertEqual(normalize_header("Tipo"), "tipo")

    def test_infer_granularidade_por_regras(self):
        self.assertEqual(infer_granularidade(1, 1, None), "mensal")
        self.assertEqual(infer_granularidade(1, 12, None), "anual")
        self.assertEqual(infer_granularidade(1, 5, None), "acumulado_periodo")
        self.assertEqual(infer_granularidade(2, 4, None), "acumulado_periodo")
        self.assertEqual(infer_granularidade(1, 5, "acumulado_periodo"), "acumulado_periodo")

    def test_validar_periodo_e_label(self):
        ano, mi, mf = validar_periodo(2025, 1, 12)
        self.assertEqual((ano, mi, mf), (2025, 1, 12))
        self.assertEqual(build_periodo_label(2025, 1, 12, "anual"), "Ano 2025")
        self.assertEqual(build_periodo_label(2026, 1, 5, "acumulado_periodo"), "Janeiro a Maio de 2026")
        self.assertEqual(build_periodo_label(2026, 5, 5, "mensal"), "Maio de 2026")

    def test_parse_and_validate_csv_success(self):
        csv_content = (
            "Classificação;Descrição;Valor Previsto;Valor Arrecadado;Tipo\n"
            "1.1.0.0;Receita Teste;1000,00;850,50;1\n"
            "3.0.0.0;TOTAL RECEITA ORÇAMENTÁRIA;1000,00;850,50;3\n"
        )
        parsed = parse_and_validate_csv(csv_content, 2025, 1, 5)
        self.assertTrue(parsed["has_tipo_3"])
        self.assertTrue(parsed["tem_hierarquia"])
        self.assertEqual(len(parsed["rows"]), 2)
        self.assertEqual(parsed["rows"][0]["classificacao"], "1.1.0.0")
        self.assertEqual(parsed["rows"][0]["descricao"], "Receita Teste")
        self.assertEqual(parsed["rows"][0]["orcado"], "1000,00")
        self.assertEqual(parsed["rows"][0]["arrecadado"], "850,50")

    def test_parse_and_validate_csv_missing_columns(self):
        csv_content = (
            "Descrição;Valor Arrecadado\n"
            "Receita Teste;850,50\n"
        )
        with self.assertRaises(ValueError) as ctx:
            parse_and_validate_csv(csv_content, 2025, 1, 5)
        self.assertIn("CSV faltando colunas obrigatórias", str(ctx.exception))

    def test_salvar_raw_receitas_csv(self):
        csv_content = (
            "Classificação;Descrição;Valor Previsto;Valor Arrecadado;Tipo\n"
            "1.0.0.0;Receita Teste;1000,00;850,50;1\n"
            "3.0.0.0;TOTAL RECEITA ORÇAMENTÁRIA;1000,00;850,50;3\n"
        )
        
        # Salvando
        raw_res = salvar_raw_receitas_csv(
            db=self.db,
            csv_text=csv_content,
            ano=2025,
            mes_inicial=1,
            mes_final=5,
            granularidade="acumulado_periodo",
            url_origem="test.csv",
        )
        
        self.assertIsNotNone(raw_res.id)
        self.assertEqual(raw_res.ano, 2025)
        self.assertEqual(raw_res.mes_inicial, 1)
        self.assertEqual(raw_res.mes_final, 5)
        self.assertEqual(raw_res.granularidade, "acumulado_periodo")
        self.assertEqual(raw_res.data_inicio, date(2025, 1, 1))
        self.assertEqual(raw_res.data_fim, date(2025, 5, 31))
        self.assertTrue(raw_res.tem_total_geral)
        self.assertTrue(raw_res.seguro_para_indicador)
        self.assertEqual(
            raw_res.url_visual,
            "https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/ClassificacaoOrcamentaria#barra-superior",
        )

        params = raw_res.parametros_json or ""
        self.assertIn('"granularidade": "acumulado_periodo"', params)
        self.assertIn('"periodo_label": "Janeiro a Maio de 2025"', params)

        # 1. Normalizar Silver
        silver_stats = silver_normalizer.normalizar_silver_pendentes(self.db, target_year=2025)
        self.assertEqual(silver_stats["receitas_criadas"], 2)

        # Verificar se dados normalizados contêm os metadados de período
        norm_receitas = self.db.query(models.ReceitaNormalizada).all()
        self.assertEqual(len(norm_receitas), 2)
        for r in norm_receitas:
            self.assertEqual(r.mes_inicial, 1)
            self.assertEqual(r.mes_final, 5)
            self.assertEqual(r.granularidade, "acumulado_periodo")

        # 2. Gerar Gold
        gold_stats = gold_indicators.gerar_indicadores_mensais(self.db, ano=2025)
        self.assertEqual(gold_stats["indicadores_criados"], 1)

        # Verificar se indicador financeiro tem metadados de período corretos
        indicator = self.db.query(models.IndicadorFinanceiroMensal).first()
        self.assertIsNotNone(indicator)
        self.assertEqual(indicator.ano, 2025)
        self.assertEqual(indicator.mes, 5)
        self.assertEqual(indicator.mes_inicial, 1)
        self.assertEqual(indicator.mes_final, 5)
        self.assertEqual(indicator.granularidade, "acumulado_periodo")
        self.assertEqual(indicator.total_arrecadado, 850.50)

        # 3. Gerar Reconciliação
        reconcile_stats = reconciliation_svc.gerar_reconciliacao_financeira(self.db, ano=2025)
        self.assertEqual(reconcile_stats["reconciliacoes_criadas"], 1)

        # Verificar se reconciliacao tem metadados corretos
        recon = self.db.query(models.ReconciliacaoFinanceira).first()
        self.assertIsNotNone(recon)
        self.assertEqual(recon.ano, 2025)
        self.assertEqual(recon.mes, 5)
        self.assertEqual(recon.mes_inicial, 1)
        self.assertEqual(recon.mes_final, 5)
        self.assertEqual(recon.granularidade, "acumulado_periodo")

    def test_csv_sem_tipo_3_mantem_inseguro_para_indicador(self):
        csv_content = (
            "Classificação;Descrição;Valor Previsto;Valor Arrecadado;Tipo\n"
            "1.0.0.0;Rubrica A;1000,00;450,00;1\n"
            "1.1.0.0;Rubrica B;800,00;350,00;2\n"
        )
        raw = salvar_raw_receitas_csv(
            db=self.db,
            csv_text=csv_content,
            ano=2026,
            mes_inicial=1,
            mes_final=5,
            granularidade=None,
            url_origem="sem-total.csv",
        )
        self.assertFalse(raw.tem_total_geral)
        self.assertFalse(raw.seguro_para_indicador)
        self.assertEqual(raw.granularidade, "acumulado_periodo")

    def test_importacao_jan_dez_inferida_como_anual(self):
        csv_content = (
            "Classificação;Descrição;Valor Previsto;Valor Arrecadado;Tipo\n"
            "3.0.0.0;TOTAL RECEITA ORÇAMENTÁRIA;1000,00;850,50;3\n"
        )
        raw = salvar_raw_receitas_csv(
            db=self.db,
            csv_text=csv_content,
            ano=2025,
            mes_inicial=1,
            mes_final=12,
            granularidade=None,
            url_origem="ano-completo.csv",
        )
        self.assertEqual(raw.granularidade, "anual")
        self.assertEqual(raw.mes_inicial, 1)
        self.assertEqual(raw.mes_final, 12)
        self.assertIn('"periodo_label": "Ano 2025"', raw.parametros_json or "")

    def test_importacao_jan_maio_inferida_como_acumulado_periodo(self):
        csv_content = (
            "Classificação;Descrição;Valor Previsto;Valor Arrecadado;Tipo\n"
            "3.0.0.0;TOTAL RECEITA ORÇAMENTÁRIA;1000,00;850,50;3\n"
        )
        raw = salvar_raw_receitas_csv(
            db=self.db,
            csv_text=csv_content,
            ano=2026,
            mes_inicial=1,
            mes_final=5,
            granularidade=None,
            url_origem="jan-maio.csv",
        )
        self.assertEqual(raw.granularidade, "acumulado_periodo")
        self.assertEqual(raw.mes_inicial, 1)
        self.assertEqual(raw.mes_final, 5)
        self.assertIn('"periodo_label": "Janeiro a Maio de 2026"', raw.parametros_json or "")


if __name__ == "__main__":
    unittest.main()
