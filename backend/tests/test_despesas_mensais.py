import os
import unittest
from datetime import date, datetime
from decimal import Decimal
from unittest.mock import patch

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")

from app import pipeline, relatorio
from app.analytics import reconciliation
from app.collectors import portal_transparencia
from app.ingestion.http import FonteBloqueada
from app.models import models
from tests.test_pipeline_leve import BancoTestCase, Resposta, SessaoFalsa


def resposta(*linhas):
    campos = ("secretaria", "descricao", "empenhado", "liquidado", "pago")
    return Resposta(dados={"retorno": [dict(zip(campos, linha)) for linha in linhas]})


class DespesasMensaisTest(BancoTestCase):
    def coletar(self, ano=2025, hoje=date(2026, 3, 10), responder=None):
        self.meses = []

        def padrao(url, params):
            self.assertEqual(params["data_inicial"], params["data_final"])
            self.meses.append(int(params["data_inicial"]))
            return resposta((3, "CASA CIVIL", 20.5, 15, 10.1), (4, "SAUDE", 2, 1, 0))

        coletor = portal_transparencia.PortalTransparenciaCollector()
        coletor.session = SessaoFalsa(responder or padrao)
        coletor.coletar_despesas_mensais(self.db, ano, hoje)
        return coletor.resultado

    def linhas(self):
        return self.db.query(models.DespesaMensal).count()

    def reconciliar(self, pago, ano=2025, **valores):
        self.db.add(models.IndicadorFinanceiroMensal(
            ano=ano, mes=12, modulo="despesa_secretaria", secretaria="CASA CIVIL", granularidade="anual",
            valor_pago_coletado=Decimal(pago), valor_empenhado_coletado=Decimal(valores.get("empenhado", "270")),
            valor_liquidado_coletado=Decimal(valores.get("liquidado", "192")), totais_consolidados=False,
            nivel_confiabilidade="parcial"))
        self.db.commit()
        reconciliation.gerar_reconciliacao_financeira(self.db, ano=ano)
        return self.db.query(models.ReconciliacaoFinanceira).one()

    def test_guarda_os_doze_meses_e_repetir_nao_duplica(self):
        self.coletar()
        self.assertEqual((self.meses, self.linhas()), (list(range(1, 13)), 24))
        self.coletar()
        self.assertEqual(self.linhas(), 24)

    def test_ano_corrente_para_no_mes_atual(self):
        self.coletar(ano=2026)
        self.assertEqual(self.meses, [1, 2, 3])

    def test_mes_com_falha_mantem_o_que_ja_estava_guardado(self):
        self.coletar()

        def quebrado(url, params):
            return Resposta(b"<html>erro</html>") if params["data_inicial"] == "5" else resposta(
                (3, "CASA CIVIL", 1, 1, 1))

        self.assertEqual(self.coletar(responder=quebrado).status, "parcial")
        self.assertEqual((self.linhas(), self.db.query(models.DespesaMensal).first().valor_pago), (24, Decimal("10.10")))

    def test_mes_passado_vazio_e_falha_e_mes_atual_vazio_nao(self):
        def vazio_no_mes(mes):
            return lambda url, p: resposta() if p["data_inicial"] == mes else resposta((3, "CASA CIVIL", 1, 1, 1))

        self.assertEqual((self.coletar(ano=2026, responder=vazio_no_mes("2")).status, self.linhas()), ("parcial", 0))
        self.assertEqual((self.coletar(ano=2026, responder=vazio_no_mes("3")).status, self.linhas()), ("sucesso", 2))

    def test_bloqueio_sobe_para_parar_a_fonte(self):
        with self.assertRaises(FonteBloqueada):
            self.coletar(responder=lambda *_: FonteBloqueada("403"))

    def test_soma_dos_meses_igual_ao_ano_confere_sem_virar_total_oficial(self):
        self.coletar()
        r = self.reconciliar("121.20", liquidado="190")
        self.assertEqual((r.status, r.valor_mensal_coletado, r.valor_anual_por_soma_mensal, r.diferenca_absoluta),
                         ("sem_total_oficial", Decimal("121.20"), Decimal("121.20"), 0))
        self.assertIsNone(r.valor_total_oficial)
        self.assertIn("liquidado: soma dos meses difere do ano em 2.00", r.observacoes)
        self.assertNotIn("empenhado", r.observacoes)
        self.assertIn("2025: confere", relatorio.em_markdown(relatorio.gerar(self.db)))

    def test_soma_diferente_do_ano_alerta_so_na_primeira_vez(self):
        self.coletar()
        r = self.reconciliar("121.25")
        self.assertEqual((r.status, r.diferenca_absoluta), ("sem_total_oficial", Decimal("-0.05")))
        dados = relatorio.gerar(self.db)
        self.assertEqual(len(dados["alertas"]), 1)
        self.assertEqual(relatorio._alertas(dados, dados), [])

    def test_ano_com_mes_faltando_continua_sem_comparacao(self):
        self.coletar()
        self.db.query(models.DespesaMensal).filter_by(mes=7).delete()
        self.assertIsNone(self.reconciliar("111.10").diferenca_absoluta)
        self.assertNotIn("Soma dos meses", relatorio.em_markdown(relatorio.gerar(self.db)))

    def test_ano_corrente_so_compara_leituras_da_mesma_coleta(self):
        self.coletar(ano=2026)
        self.db.query(models.DespesaMensal).update({"coletado_em": datetime(2026, 3, 10, 12)})
        anual = models.ColetaSnapshot(fonte="portal_transparencia", categoria="despesa_secretaria", ano=2026,
                                      criado_em=datetime(2026, 3, 9, 12))
        self.db.add(anual)
        self.db.commit()
        rec = self.reconciliar("30.30", ano=2026)
        self.assertIsNone(rec.diferenca_absoluta)
        self.db.query(models.IndicadorFinanceiroMensal).update({"fonte_snapshot_id": anual.id})
        for criado, diferenca in ((anual.criado_em, None), (datetime(2026, 3, 10, 12, 5), 0)):
            anual.criado_em = criado
            self.db.commit()
            reconciliation.gerar_reconciliacao_financeira(self.db, ano=2026)
            self.db.refresh(rec)
            self.assertEqual(rec.diferenca_absoluta, diferenca)

    def test_comando_coleta_so_os_meses_dos_anos_pedidos(self):
        anos = []
        with patch.object(portal_transparencia.PortalTransparenciaCollector, "coletar_despesas_mensais",
                          lambda self, db, ano: anos.append(ano)):
            resultado = pipeline.coletar_despesas_mensais(2021, 2023, hoje=date(2026, 3, 1))
        self.assertEqual((anos, resultado.status), ([2023, 2022, 2021], "sucesso"))
