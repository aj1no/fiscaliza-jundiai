import json
import os
import unittest
from datetime import date, datetime
from unittest.mock import patch

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")

import pymupdf
from sqlalchemy import text
from sqlalchemy.orm import sessionmaker

from app import pipeline, publicacao, relatorio
from app.analytics import contratos, silver_normalizer
from app.collectors import camara_sessoes, imprensa_oficial, portal_transparencia
from app.database.database import criar_engine
from app.ingestion import conteudo_bruto
from app.ingestion.http import FonteBloqueada
from app.ingestion.resultado import ResultadoColeta
from app.models import models
from app.processors import documentos
from app.processors.pdf_extractor import PDFExtractor
from app.setup_db import init_db


def pdf(*textos):
    arquivo = pymupdf.open()
    for conteudo in textos:
        pagina = arquivo.new_page()
        if conteudo:
            pagina.insert_text((72, 72), conteudo)
    return arquivo.tobytes()


class Resposta:
    def __init__(self, conteudo=b"", dados=None, headers=None, status=200, url="https://x"):
        self.content = json.dumps(dados).encode() if dados is not None else conteudo
        self.text = self.content.decode("utf-8", errors="replace")
        self.headers = headers or {}
        self.status_code = status
        self.url = url

    def json(self):
        return json.loads(self.content)

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")


class SessaoFalsa:
    def __init__(self, responder):
        self.responder, self.urls = responder, []

    def get(self, url, **kwargs):
        self.urls.append(url)
        resposta = self.responder(url, kwargs.get("params") or {})
        if isinstance(resposta, Exception):
            raise resposta
        return resposta


class BancoTestCase(unittest.TestCase):
    def setUp(self):
        self.engine = criar_engine("sqlite:///:memory:")
        init_db(self.engine)
        self.Sessao = sessionmaker(bind=self.engine, autoflush=False)
        self.db = self.Sessao()
        for modulo in (pipeline, imprensa_oficial, camara_sessoes, portal_transparencia):
            patcher = patch.object(modulo, "SessionLocal", self.Sessao)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.addCleanup(self.engine.dispose)
        self.addCleanup(self.db.close)

    def documento(self, paginas, **campos):
        padrao = dict(fonte="imprensa_oficial", titulo="Edição", url_origem="https://x/1.pdf",
                      data_publicacao=datetime(2025, 3, 1), formato="PDF")
        doc = models.DocumentoBruto(**{**padrao, **campos})
        self.db.add(doc)
        documentos.salvar_paginas(self.db, doc, paginas)
        self.db.commit()
        return doc


class PDFTest(unittest.TestCase):
    def test_extrai_por_pagina_e_mantem_posicao_da_pagina_vazia(self):
        paginas = PDFExtractor.extract_pages(pdf("Primeira", "", "Terceira"))
        self.assertEqual([p.strip() for p in paginas], ["Primeira", "", "Terceira"])

    def test_pdf_corrompido_nao_vira_documento_sem_texto(self):
        with self.assertRaises(Exception):
            PDFExtractor.extract_pages(b"<html>erro</html>")


class BuscaTest(BancoTestCase):
    def test_ignora_acento_e_aponta_pagina_trecho_e_mandato(self):
        self.documento(["nada aqui", "Compra de MERENDA para a Saúde pública"])
        [item] = documentos.buscar(self.db, "saude merenda")
        self.assertEqual((item["pagina"], item["mandato"], item["data"]), (2, "2025-2028", "2025-03-01"))
        self.assertIn("[Saúde]", item["trecho"])

    def test_documento_do_portal_usa_o_exercicio_para_mandato_e_periodo(self):
        self.documento(["obra"], data_publicacao=None, ano_referencia=2023)
        [item] = documentos.buscar(self.db, "obra", desde=date(2023, 1, 1), ate=date(2023, 12, 31))
        self.assertEqual((item["mandato"], item["ano"]), ("2021-2024", 2023))

    def test_frase_exata(self):
        self.documento(["merenda escolar"], url_origem="a")
        self.documento(["escolar sem merenda"], url_origem="b")
        self.assertEqual(len(documentos.buscar(self.db, "merenda escolar")), 2)
        self.assertEqual([i["url"] for i in documentos.buscar(self.db, '"merenda escolar"')], ["a"])

    def test_filtros_de_mandato_e_periodo(self):
        self.documento(["obra"], url_origem="a", data_publicacao=datetime(2022, 5, 1))
        self.documento(["obra"], url_origem="b", data_publicacao=datetime(2025, 5, 1, 17, 30))
        self.assertEqual([i["url"] for i in documentos.buscar(self.db, "obra", mandato="2021-2024")], ["a"])
        self.assertEqual([i["url"] for i in documentos.buscar(
            self.db, "obra", desde=date(2025, 5, 1), ate=date(2025, 5, 1))], ["b"])

    def test_termos_com_sintaxe_especial_nao_quebram(self):
        self.documento(["processo 42646/2024"])
        self.assertEqual(len(documentos.buscar(self.db, "42646/2024")), 1)
        for termo in ('"', "*", "a OR", "NEAR(", "x:y", '"aberta', "'; --"):
            documentos.buscar(self.db, termo)

    def test_indice_acompanha_troca_e_remocao(self):
        doc = self.documento(["antigo"])
        documentos.salvar_paginas(self.db, doc, ["novo"])
        self.assertEqual(documentos.buscar(self.db, "antigo"), [])
        self.assertEqual(len(documentos.buscar(self.db, "novo")), 1)

    def test_pagina_vazia_nao_ocupa_linha_mas_conta(self):
        doc = self.documento(["", ""])
        self.assertEqual((doc.paginas, doc.tem_texto), (2, False))
        self.assertEqual(self.db.query(models.DocumentoPagina).count(), 0)


class ConteudoBrutoTest(BancoTestCase):
    def test_guarda_uma_vez_e_le_igual(self):
        ref = conteudo_bruto.guardar(self.db, "h", b"abc" * 100, "json")
        self.assertEqual(conteudo_bruto.guardar(self.db, "h", b"abc" * 100, "json"), ref)
        self.assertEqual(conteudo_bruto.ler(self.db, ref), b"abc" * 100)
        self.assertEqual(self.db.query(models.ConteudoBruto).count(), 1)

    def test_so_remove_quando_ninguem_usa(self):
        ref = conteudo_bruto.guardar(self.db, "h", b"abc", "json")
        doc = self.documento(["x"], caminho_arquivo=ref)
        conteudo_bruto.remover_se_orfao(self.db, ref)
        self.assertIsNotNone(conteudo_bruto.ler(self.db, ref))
        doc.caminho_arquivo = None
        conteudo_bruto.remover_se_orfao(self.db, ref)
        self.assertIsNone(conteudo_bruto.ler(self.db, ref))


def post(numero, link_pdf):
    return {"date": "2025-01-08T09:15:00", "link": f"https://io/edicao-{numero}/",
            "title": {"rendered": f"Edi&ccedil;ão {numero}"},
            "content": {"rendered": f'<a href="{link_pdf}">Baixe</a>' if link_pdf else ""}}


class ImprensaOficialTest(BancoTestCase):
    def coletar(self, responder):
        sessao = SessaoFalsa(responder)
        coletor = imprensa_oficial.ImprensaOficialCollector(sessao)
        return coletor.collect(date(2025, 1, 1), date(2025, 1, 31)), sessao

    def test_percorre_paginas_guarda_texto_e_nao_baixa_de_novo(self):
        def responder(url, params):
            if "wp-json" in url:
                n = params["page"]
                return Resposta(dados=[post(n, f"http://io/{n}.pdf")], headers={"X-WP-TotalPages": "2"})
            return Resposta(pdf(f"conteudo {url}"))

        resultado, sessao = self.coletar(responder)
        self.assertEqual((resultado.status, resultado.novos), ("sucesso", 2))
        self.assertIn("https://io/1.pdf", sessao.urls)
        doc = self.db.query(models.DocumentoBruto).first()
        self.assertEqual(doc.titulo, "Imprensa Oficial - Edição 1")
        self.assertIsNone(doc.caminho_arquivo)
        self.assertGreater(doc.tamanho_bytes, 0)

        resultado, sessao = self.coletar(responder)
        self.assertEqual(resultado.novos, 0)
        self.assertFalse([u for u in sessao.urls if u.endswith(".pdf")])

    def test_uma_edicao_com_falha_nao_impede_as_outras_e_e_tentada_de_novo(self):
        def responder(url, params, quebrado=True):
            if "wp-json" in url:
                return Resposta(dados=[post(1, "https://io/1.pdf"), post(2, "https://io/2.pdf")])
            if quebrado and url.endswith("1.pdf"):
                return Resposta(b"nao e pdf")
            return Resposta(pdf(url))

        resultado, _ = self.coletar(responder)
        self.assertEqual((resultado.status, resultado.novos, len(resultado.erros)), ("parcial", 1, 1))
        resultado, _ = self.coletar(lambda u, p: responder(u, p, quebrado=False))
        self.assertEqual((resultado.status, resultado.novos), ("sucesso", 1))

    def test_link_quebrado_nao_impede_o_segundo_link_da_edicao(self):
        def responder(url, params):
            if "wp-json" in url:
                item = post(1, "https://io/quebrado.pdf")
                item["content"]["rendered"] += '<a href="https://io/bom.pdf">Baixe</a>'
                return Resposta(dados=[item])
            return Resposta(status=404) if "quebrado" in url else Resposta(pdf("ok"))

        for novos in (1, 0):
            resultado, _ = self.coletar(responder)
            self.assertEqual((resultado.status, resultado.novos), ("sucesso", novos))

    def test_bloqueio_e_informado(self):
        resultado, _ = self.coletar(lambda url, params: FonteBloqueada("403"))
        self.assertEqual(resultado.status, "bloqueado")


class CamaraTest(BancoTestCase):
    def pagina(self, itens, proxima=None):
        html = "".join(
            f'<li class="list-group-item"><a href="/s/{i}"><p class="card-title">Sessão {i}</p></a>'
            f"{dia} de março de 2025</li>" for i, dia in itens)
        if proxima:
            html += f'<ul class="pagination"><a class="page-link" href="{proxima}">&gt;&gt;</a></ul>'
        return Resposta(html.encode())

    def test_historico_percorre_ate_a_data_e_falha_e_repetida(self):
        def responder(url, params, quebrado=True):
            if url.endswith("/p2"):
                return self.pagina([(2, 5), (1, 1)])
            if "/s/" in url:
                return RuntimeError("caiu") if quebrado and url.endswith("/2") else Resposta(f"<p>{url}</p>".encode())
            return self.pagina([(4, 20), (3, 10)], "/p2")

        def coletar(quebrado):
            sessao = SessaoFalsa(lambda u, p: responder(u, p, quebrado))
            return camara_sessoes.CamaraSessoesCollector(sessao).collect(date(2025, 3, 4), date(2025, 3, 15))

        resultado = coletar(True)
        self.assertEqual((resultado.status, resultado.novos), ("parcial", 1))
        resultado = coletar(False)
        self.assertEqual((resultado.status, resultado.novos), ("sucesso", 1))

    def test_pagina_sem_lista_de_sessoes_vira_alerta(self):
        sessao = SessaoFalsa(lambda u, p: Resposta("<p>Carregando o calendário…</p>".encode()))
        resultado = camara_sessoes.CamaraSessoesCollector(sessao).collect()
        self.assertEqual(resultado.status, "erro")
        self.assertIn("nenhuma sessão", resultado.erros[0])
        dados = relatorio.gerar(self.db, [resultado], {"documentos": 0, "erros": []})
        self.assertIn("camara_sessoes: erro", dados["alertas"])

    def test_periodo_sem_sessoes_nao_e_erro(self):
        sessao = SessaoFalsa(lambda u, p: self.pagina([(4, 20)]))
        resultado = camara_sessoes.CamaraSessoesCollector(sessao).collect(date(2025, 4, 1), date(2025, 4, 30))
        self.assertEqual((resultado.status, resultado.novos), ("sucesso", 0))


class PortalTest(BancoTestCase):
    def test_resposta_identica_nao_cria_nova_linha_na_bronze(self):
        coletor = portal_transparencia.PortalTransparenciaCollector()

        def salvar(valor):
            return coletor._save_raw_portal_response(
                self.db, modulo="receita_classificacao", url_visual="v", url_real="r", metodo="GET",
                params={"ano": "2025"}, ano=2025,
                response=Resposta(dados=[{"rubrica_receita": 1, "descricao": "X", "arrecadado": valor}],
                                  headers={"Content-Type": "application/json"}))[0]

        primeira = salvar(10)
        self.assertEqual(salvar(10).id, primeira.id)
        self.assertNotEqual(salvar(20).id, primeira.id)

    def test_resposta_nova_substitui_a_antiga_na_prata_e_preserva_a_bronze(self):
        for valor in (10, 20):
            ref = conteudo_bruto.guardar(self.db, str(valor), json.dumps(
                [{"rubrica_receita": 1, "descricao": "X", "arrecadado": valor}]).encode(), "json")
            self.db.add(models.RawPortalResponse(
                modulo="receita_classificacao", url_real="r", parametros_json="{}", ano=2025,
                status_http=200, content_type="application/json", caminho_arquivo=ref,
                hash_conteudo=str(valor), passou_validacao=True, tem_dados_tabulares=True))
            self.db.commit()
            silver_normalizer.normalizar_silver_pendentes(self.db)
        self.assertEqual([int(r.valor_arrecadado) for r in self.db.query(models.ReceitaNormalizada)], [20])
        self.assertEqual(self.db.query(models.RawPortalResponse).count(), 2)


    def test_aditivos_do_mesmo_contrato_viram_um_documento_estavel(self):
        base = {"numero_contrato": 89, "ano_contrato": "2025", "codigo_Secretaria": 3, "tipo_contrato": 1,
                "numero_empenho": 0, "nome_fornecedor": "F", "desc_resu_contrato": "O", "valor_empenho": 100}
        linhas = [{**base, "descricao_termo": t, "data_termo": "01/01/2026"} for t in ("PRIMEIRO", "SEGUNDO")]
        coletor = portal_transparencia.PortalTransparenciaCollector()
        coletor.session = SessaoFalsa(lambda u, p: Resposta(
            dados={"contratos": linhas}, headers={"Content-Type": "application/json"}))
        config = {**coletor._collect_config(), "ano": 2025}

        self.assertEqual(coletor._collect_contracts(self.db, config)["salvo"], 1)
        stats = coletor._collect_contracts(self.db, config)
        self.assertEqual((stats["salvo"], stats["atualizado"], stats["hash"]), (0, 0, 1))

        documentos.processar_pendentes(self.db)
        contratos.reconstruir(self.db)
        self.assertEqual([int(c.valor_empenhado) for c in self.db.query(models.Contrato)], [100])
        self.assertEqual(self.db.query(models.ContratoAditivo).count(), 2)
        for termo in ("PRIMEIRO", "SEGUNDO"):
            self.assertEqual(len(documentos.buscar(self.db, termo)), 1)

    def test_folha_de_pagamento_pode_ser_desligada(self):
        coletor = portal_transparencia.PortalTransparenciaCollector()
        for metodo in ("_collect_expense_summaries", "_collect_contracts", "_collect_revenues"):
            setattr(coletor, metodo, lambda db, config: {})
        chamadas = []
        coletor._collect_remuneration = lambda db, config: chamadas.append(1) or {}
        with patch.dict(os.environ, {"COLETAR_REMUNERACAO": "0"}):
            self.assertNotIn("remuneracao_servidores", coletor._collect_financial_categories(self.db, {}))
        self.assertEqual(chamadas, [])
        with patch.dict(os.environ, {"COLETAR_REMUNERACAO": "1"}):
            self.assertIn("remuneracao_servidores", coletor._collect_financial_categories(self.db, {}))

    def test_banco_com_folha_de_pagamento_nao_e_publicado(self):
        self.assertEqual(publicacao.problemas(self.db.connection().connection), [])
        self.documento([], tipo_documento="remuneracao_servidores", formato="CSV")
        self.db.add(models.RawPortalResponse(modulo="remuneracao_servidores", url_real="r"))
        self.db.add(models.ServidorRemuneracao(ano=2025, mes=1, nome_funcionario="X"))
        self.db.commit()
        self.assertEqual(len(publicacao.problemas(self.db.connection().connection)), 3)

    def test_receitas_sem_codigo_nao_se_sobrescrevem(self):
        coletor = portal_transparencia.PortalTransparenciaCollector()
        coletor.session = SessaoFalsa(lambda u, p: Resposta(
            dados=[{"tipo": 2, "rubrica_receita": None, "descricao": d, "arrecadado": 1, "orcado": 0}
                   for d in ("INSS", "IPREJUN")], headers={"Content-Type": "application/json"}))
        stats = coletor._collect_revenues(self.db, {**coletor._collect_config(), "ano": 2025})
        self.assertEqual((stats["salvo"], stats["atualizado"]), (2, 0))


class HistoricoTest(BancoTestCase):
    def historico(self, status_por_ano):
        chamadas = []

        class Coletor:
            def collect(self, desde, ate):
                chamadas.append(desde.year)
                return ResultadoColeta("imprensa_oficial", status=status_por_ano[desde.year])

        with patch.dict(pipeline.FONTES, {"imprensa_oficial": Coletor}):
            pipeline.coletar_historico(2023, 2025, ["imprensa_oficial"], hoje=date(2025, 6, 1))
        return chamadas

    def test_retoma_so_o_que_faltou(self):
        self.assertEqual(self.historico({2025: "sucesso", 2024: "sucesso", 2023: "parcial"}), [2025, 2024, 2023])
        # 2024 concluiu; 2023 falhou; 2025 e o ano corrente.
        self.assertEqual(self.historico({2025: "sucesso", 2023: "sucesso"}), [2025, 2023])

    def test_para_na_fonte_bloqueada(self):
        self.assertEqual(self.historico({2025: "bloqueado"}), [2025])

    def test_fonte_que_quebra_nao_derruba_as_outras(self):
        class Quebra:
            def collect(self, *_):
                raise RuntimeError("bum")

        class Funciona:
            def collect(self, *_):
                return ResultadoColeta("camara_sessoes")

        with patch.dict(pipeline.FONTES, {"imprensa_oficial": Quebra, "camara_sessoes": Funciona}):
            resultados = pipeline.coletar(["imprensa_oficial", "camara_sessoes"])
        self.assertEqual([r.status for r in resultados], ["erro", "sucesso"])


class TratamentoTest(BancoTestCase):
    def test_documento_com_erro_nao_para_os_outros_e_e_repetido(self):
        ruim = self.documento([], url_origem="a", formato="json", caminho_arquivo="db:nao-existe.json").id
        self.documento(["hospital e vacina"], url_origem="b")
        stats = documentos.processar_pendentes(self.db)
        self.assertEqual((stats["processados"], len(stats["erros"])), (1, 1))
        self.assertEqual(self.db.query(models.DocumentoProcessado).one().tema_principal, "saúde")

        ruim = self.db.get(models.DocumentoBruto, ruim)
        ruim.caminho_arquivo = conteudo_bruto.guardar(self.db, "h", b'{"registro_bruto": {"a": "escola"}}', "json")
        self.db.commit()
        self.assertEqual(documentos.processar_pendentes(self.db), {"processados": 1, "erros": []})


class RelatorioTest(BancoTestCase):
    def rodada(self, *coletas):
        dados = relatorio.gerar(self.db, coletas, {"erros": []})
        self.db.add(models.Execucao(relatorio_json=json.dumps(dados)))
        self.db.commit()
        relatorio.em_markdown(dados)
        return dados

    def test_bloqueio_alerta_uma_vez_e_falha_alerta_sempre(self):
        bloqueio = ResultadoColeta("camara_sessoes", status="bloqueado", erros=["403"])
        falha = ResultadoColeta("imprensa_oficial", status="erro", erros=["x"])
        self.assertEqual(len(self.rodada(bloqueio, falha)["alertas"]), 2)
        self.assertEqual(self.rodada(bloqueio, falha)["alertas"], ["imprensa_oficial: erro"])

    def test_reconciliacao_que_piora_alerta(self):
        item = models.ReconciliacaoFinanceira(ano=2025, modulo="despesa_secretaria", status="reconciliado")
        self.db.add(item)
        self.db.commit()
        self.assertEqual(self.rodada()["alertas"], [])
        item.status = "divergente"
        self.db.commit()
        dados = self.rodada()
        self.assertIn("reconciliado -> divergente", dados["alertas"][0])
        self.assertIn("reconciliado -> divergente", dados["mudancas"][0])


class BancoTest(BancoTestCase):
    def test_indicador_recebe_mandato_pela_data(self):
        for ano, mes in ((2024, 12), (2025, 1)):
            self.db.add(models.IndicadorFinanceiroMensal(ano=ano, mes=mes, modulo="m"))
        self.db.commit()
        linhas = self.db.execute(text("SELECT ano, mandato FROM vw_indicadores_mandato ORDER BY ano"))
        self.assertEqual([tuple(l) for l in linhas], [(2024, "2021-2024"), (2025, "2025-2028")])

    def test_init_pode_repetir_e_recusa_versao_diferente(self):
        init_db(self.engine)
        self.assertEqual(self.db.query(models.Mandato).count(), 3)
        self.db.query(models.SchemaVersao).delete()
        self.db.add(models.SchemaVersao(versao=99))
        self.db.commit()
        with self.assertRaises(RuntimeError):
            init_db(self.engine)

    def test_postgres_antigo_da_erro_claro(self):
        with self.assertRaisesRegex(RuntimeError, "SQLite"):
            criar_engine("postgresql://x")


if __name__ == "__main__":
    unittest.main()
