import os
import unittest
from datetime import date
from unittest.mock import patch

os.environ.setdefault("DATABASE_URL", "sqlite:///:memory:")

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import sessionmaker

from app import relatorio
from app.collectors import camara
from app.database.database import criar_engine, get_db
from app.ingestion.http import FonteBloqueada
from app.models import models
from app.setup_db import init_db

ANA, BIA, CAIO = 1, 2, 3
NOMES = {ANA: "Ana Lima", BIA: "Bia Souza", CAIO: "Caio Reis"}


def pessoa(cod):
    return {"cod_parlamentar": cod, "nom_parlamentar": NOMES[cod]}


def materia(cod, autores="Ana Lima", tipo="Projeto de Lei", dia="10/03/2025", tramita=1, **campos):
    return {"cod_materia": cod, "cod_item": cod, "tipo_item": "principal", "des_tipo_materia": tipo,
            "sgl_tipo_materia": "PL", "num_ident_basica": cod, "ano_ident_basica": 2025, "txt_ementa": "Praça São João",
            "dat_apresentacao": dia, "identificacao": f"{tipo} n° {cod}/2025", "autores": autores,
            "detail_url": f"https://c/{cod}", "ind_tramitacao": tramita, "norma_derivada": None,
            "ult_tramitacao": {"des_status": "Em análise", "dat_tramitacao": "11/03/2025 10:00:00"}, **campos}


class Site:
    """Imita as consultas publicas da Camara."""

    def __init__(self):
        self.materias = [materia(10), materia(11, "Ana Lima, Bia Souza"), materia(12, tipo="Indicação", tramita=0),
                         {**materia(12, "Comissão de Obras, Serviços e Praças, Bia Souza", tipo="Aditiva"), "tipo_item": "emenda"}]
        self.coautorias = {BIA: [11]}
        self.sessoes = [{"cod_sessao_plen": 7, "titulo_html": "5ª Sessão Ordinária", "nom_sessao_tipo": "Ordinária",
                         "num_sessao_plen": 5, "title_link": "https://c/s?cod_sessao_plen=7&dat_sessao=11/03/2025"}]
        self.agenda = {
            "sessao": {"url_video": "https://v"},
            "presenca_abertura": {"presentes": [pessoa(ANA)], "faltas": [pessoa(BIA)], "ausencias_justificadas": [pessoa(CAIO)]},
            "presenca_ordem_dia": {"presentes": [pessoa(ANA), pessoa(BIA)], "faltas": [], "ausencias_justificadas": []},
            "presenca_encerramento": {"presentes": [], "faltas": [], "ausencias_justificadas": []},
            "ordem_dia": [self.item(1, 10, 2, 900, "Aprovado(a)"), self.item(2, 11, 2, None, "Adiada")],
            "expediente": [self.item(1, 12, 1, 901, "Despachada", "Indicação")]}
        self.votos = {ANA: "Na Presid.", BIA: "Sim", CAIO: "Ausente"}
        self.quebrar, self.chamadas, self.ignora_emenda = None, [], False
        self.repete_item = self.repete_no_dia = False

    def item(self, ordem, cod, tipo, votacao, resultado, des="Projeto de Lei"):
        return {"cod_ordem": ordem, "cod_materia": cod, "des_tipo_materia": des, "num_ident_basica": cod,
                "ano_ident_basica": 2025, "txt_observacao": "Praça",
                "votacao": {"cod_votacao": votacao, "tip_votacao": tipo, "nom_resultado": resultado}}

    def get(self, url, params=None, **_):
        p = params or {}
        self.chamadas.append((url, p))
        if self.quebrar and self.quebrar[0] in url:
            if isinstance(self.quebrar[1], Exception):
                raise self.quebrar[1]
            return Resposta(self.quebrar[1])
        if "@@vereadores/" in url:
            cod = int(url.rsplit("/", 1)[1])
            return Resposta({"id": str(cod), "title": NOMES[cod], "cod_autor": str(cod + 100), "em_exercicio": True,
                             "partido_atual": {"sgl": "PX"}, "url_foto": "https://f",
                             "mandatos": [{"id": 19, "start": "2025-01-01", "end": "2028-12-31", "natureza": "Titular", "votos": 9}],
                             "filiacoes": [{"token": "PX", "data_filiacao": "2020-01-01", "data_desfiliacao": ""}],
                             "comissoes": [{"id": "5", "comissao": "Obras", "title": "Membro", "start": "2025-02-01", "end": ""}]})
        if "@@vereadores" in url:
            return Resposta({"legislaturas": [{"value": 19, "label": "19ª Legislatura — 2025 a 2028 (Atual)"},
                                              {"value": 18, "label": "18ª Legislatura — 2021 a 2024"}],
                             "grupos": {"titulares": [{"id": ANA, "nom_parlamentar": "Ana"}, {"id": BIA, "nom_parlamentar": "Bia"}]}})
        if "@@calendario_sessao" in url:
            return Resposta({"items": self.sessoes, "pagination": {"page_count": 1}})
        if "@@agenda_sessao" in url:
            return Resposta(self.agenda)
        if "@@painel_votacao" in url:
            return Resposta({"ficha_votacao": [{"cod_votacao": 950 if "cod_emenda" in p and not self.ignora_emenda else 900, "tipo_votacao_des": "Nominal", "num_votos_sim": 1, "num_votos_nao": 0,
                                                "num_abstencao": 0, "num_ausentes": 1}],
                             "parlamentares": [{**pessoa(c), "vot_parlamentar": v} for c, v in self.votos.items()]})
        itens = self.materias
        if "cod_autor" in p:
            itens = [m for m in itens if m["tipo_item"] == "principal"
                     and m["cod_item"] in self.coautorias.get(int(p["cod_autor"]) - 100, [])]
        elif "num_ident_basica" in p:
            itens = [m for m in itens if m["num_ident_basica"] == p["num_ident_basica"]]
        elif "ind_tramitacao" in p:
            # Com este filtro o site real nao manda o codigo do item.
            itens = [{k: v for k, v in m.items() if k != "cod_item"} for m in itens
                     if m["ind_tramitacao"] == 1 and m["tipo_item"] == "principal"]
        else:
            ini, fim = (camara.dia(p[k]) for k in ("dat_apresentacao", "dat_apresentacao2"))
            itens = [m for m in itens if ini <= camara.dia(m["dat_apresentacao"]) <= fim]
        if "tip_id_basica" in p:
            itens = [m for m in itens if m["des_tipo_materia"] == {1: "Projeto de Lei", 8: "Indicação"}.get(p["tip_id_basica"])]
        n, tam = p["pagina"], 2
        pagina = itens[(n - 1) * tam:n * tam]
        um_dia = p.get("dat_apresentacao") == p.get("dat_apresentacao2")
        if n == 2 and (self.repete_no_dia if um_dia else self.repete_item):
            pagina = itens[1:2] + pagina[1:]
        return Resposta({"data": pagina, "total": len(itens), "total_pages": -(-len(itens) // tam)})


class Resposta:
    def __init__(self, dados):
        self.dados, self.text = dados, str(dados)

    def json(self):
        if isinstance(self.dados, str):
            raise ValueError("nao e json")
        return self.dados

    def raise_for_status(self):
        pass


class CamaraTestCase(unittest.TestCase):
    def setUp(self):
        self.engine = criar_engine("sqlite:///:memory:")
        init_db(self.engine)
        self.Sessao = sessionmaker(bind=self.engine, autoflush=False)
        self.db = self.Sessao()
        patcher = patch.object(camara, "SessionLocal", self.Sessao)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(self.engine.dispose)
        self.addCleanup(self.db.close)
        self.site = Site()

    def coletar(self, desde=date(2025, 1, 1), ate=date(2025, 12, 31)):
        resultado = camara.CamaraCollector(self.site).collect(desde, ate)
        self.db.expire_all()
        return resultado


class ColetaTest(CamaraTestCase):
    def test_coleta_e_repetivel(self):
        r = self.coletar()
        self.assertEqual((r.status, r.novos, r.erros), ("sucesso", 5, []))  # 4 proposicoes e 1 sessao
        antes = {t: self.db.query(t).count() for t in (models.Vereador, models.Presenca, models.Votacao, models.Voto, models.Autoria)}
        self.assertEqual(list(antes.values()), [3, 5, 3, 3, 6])
        r = self.coletar()
        self.assertEqual((r.novos, r.atualizados), (0, 0))
        self.assertEqual({t: self.db.query(t).count() for t in antes}, antes)

    def test_autoria_principal_vem_do_site_e_nao_da_ordem_alfabetica(self):
        self.site.coautorias = {ANA: [11]}
        self.coletar()
        autores = {a.nome: a.principal for a in self.db.query(models.Autoria).filter_by(proposicao_id="materia-11")}
        self.assertEqual(autores, {"Ana Lima": False, "Bia Souza": True})

    def test_sem_autor_principal_no_site_a_autoria_fica_nao_informada(self):
        self.site.coautorias = {ANA: [11], BIA: [11]}
        self.coletar()
        self.assertEqual({a.principal for a in self.db.query(models.Autoria).filter_by(proposicao_id="materia-11")}, {None})
        self.assertEqual(self.coletar().atualizados, 0)

    def test_emenda_nao_se_confunde_com_materia_de_mesmo_codigo(self):
        self.coletar()
        emenda = self.db.get(models.Proposicao, "emenda-12")
        self.assertEqual(emenda.tipo, "Emenda")
        self.assertEqual([(a.nome, a.vereador_id, a.principal) for a in emenda.autorias],
                         [("Comissão de Obras, Serviços e Praças", None, None), ("Bia Souza", BIA, None)])

    def test_votacao_adiada_e_simbolica_nao_tem_voto_individual(self):
        self.coletar()
        v = {x.id: (x.nominal, x.resultado, len(x.votos)) for x in self.db.query(models.Votacao)}
        self.assertEqual(v, {"7-ordem_dia-1": (True, "Aprovado(a)", 3), "7-ordem_dia-2": (False, "Adiada", 0),
                             "7-expediente-1": (False, "Despachada", 0)})

    def test_item_pulado_entre_paginas_e_recuperado(self):
        self.site.repete_item = True
        self.assertEqual((self.coletar().status, self.db.query(models.Proposicao).count()), ("sucesso", 4))

    def test_item_pulado_num_dia_so_e_recuperado_pelo_tipo(self):
        self.site.repete_item = self.site.repete_no_dia = True
        self.assertEqual((self.coletar().status, self.db.query(models.Proposicao).count()), ("sucesso", 4))

    def test_dia_que_nao_fecha_nem_pelo_tipo_deixa_a_coleta_parcial(self):
        self.site.repete_item = self.site.repete_no_dia = True
        self.site.materias[2]["des_tipo_materia"] = "Outro"
        self.assertEqual(self.coletar().status, "parcial")

    def test_grafias_do_mesmo_voto_sao_unidas(self):
        self.site.votos[BIA] = "Nao"
        self.coletar()
        votacao = self.db.get(models.Votacao, "7-ordem_dia-1")
        self.assertEqual((votacao.votos_registrados, {v.voto for v in votacao.votos}), (3, {"Na Presid.", "Não", "Ausente"}))

    def test_zero_no_lugar_do_voto_e_campo_vazio(self):
        self.site.votos = {ANA: "0", BIA: "0", CAIO: "0"}
        self.coletar()
        votacao = self.db.get(models.Votacao, "7-ordem_dia-1")
        self.assertEqual((votacao.nominal, votacao.votos_registrados, votacao.votos), (True, 0, []))

    def com_emendas(self):
        self.site.agenda["ordem_dia"][0]["emendas"] = [
            {"cod_emenda": 12, "des_tipo_emenda": "Aditiva", "num_emenda": 1, "votacao_nom": "Aprovado(a)", "votacao_tip": 2, "votacao_kind": None},
            {"cod_emenda": 13, "des_tipo_emenda": "Aditiva", "num_emenda": 2, "votacao_nom": "Retirada", "votacao_tip": 2, "votacao_kind": "desfecho"},
            {"cod_emenda": 14, "des_tipo_emenda": "Aditiva", "num_emenda": 3, "votacao_nom": "", "votacao_tip": 2, "votacao_kind": None}]

    def test_emenda_votada_a_parte_tem_os_proprios_votos(self):
        self.com_emendas()
        self.assertEqual(self.coletar().status, "sucesso")
        v = self.db.get(models.Votacao, "7-ordem_dia-1-emenda-12")
        self.assertEqual((v.titulo, v.proposicao_id, len(v.votos)), ("Emenda Aditiva 1 ao Projeto de Lei 10/2025", "emenda-12", 3))
        self.assertFalse(self.db.get(models.Votacao, "7-ordem_dia-1-emenda-13").nominal)
        self.assertEqual(self.db.query(models.Votacao).count(), 5)

    def test_votos_do_projeto_nunca_sao_guardados_como_da_emenda(self):
        self.com_emendas()
        self.site.ignora_emenda = True
        self.assertEqual(self.coletar().status, "parcial")
        self.assertEqual(len(self.db.get(models.Votacao, "7-ordem_dia-1-emenda-12").votos), 0)

    def test_falha_em_um_voto_deixa_a_sessao_para_a_proxima_rodada(self):
        self.site.quebrar = ("@@painel_votacao", RuntimeError("caiu"))
        self.assertEqual(self.coletar().status, "parcial")
        self.assertFalse(self.db.get(models.Sessao, 7).completa)
        self.site.quebrar = None
        self.assertEqual(self.coletar().status, "sucesso")
        self.assertTrue(self.db.get(models.Sessao, 7).completa)

    def test_formato_mudou_gera_alerta(self):
        self.site.quebrar = ("@@calendario_sessao", "<html>novo site</html>")
        r = self.coletar()
        self.assertEqual(r.status, "parcial")
        self.assertIn("camara: parcial", relatorio.gerar(self.db, [r], {"erros": []})["alertas"])

    def test_relatorio_mostra_o_acervo_da_camara(self):
        dados = relatorio.gerar(self.db, [self.coletar()], {"erros": []})
        self.assertEqual((dados["camara"]["sessões"], dados["camara"]["votos"]), (1, 3))
        self.assertIn("- Câmara, votos: 3", relatorio.em_markdown(dados))

    def test_bloqueio_para_a_coleta(self):
        self.site.quebrar = ("@@vereadores", FonteBloqueada("403"))
        self.assertEqual(self.coletar().status, "bloqueado")
        self.assertEqual(len(self.site.chamadas), 1)

    def test_rotina_diaria_atualiza_projeto_antigo_que_saiu_de_tramitacao(self):
        self.site.materias.append(materia(20, dia="20/08/2025", tramita=0))
        self.coletar()
        self.site.materias[0].update(ind_tramitacao=0, ult_tramitacao={"des_status": "Norma promulgada", "dat_tramitacao": ""},
                                     norma_derivada={"sgl_norma": "LEI", "num_norma": 5, "ano_norma": 2025, "url": "https://n"})
        r = self.coletar(None, date(2025, 9, 1))
        p = self.db.get(models.Proposicao, "materia-10")
        self.assertEqual((r.status, r.atualizados, p.situacao, p.em_tramitacao, p.norma),
                         ("sucesso", 1, "Norma promulgada", False, "LEI 5/2025"))


class MigracaoTest(CamaraTestCase):
    def test_troca_a_tabela_antiga_de_vereadores(self):
        for sql in ("DROP TABLE vereadores", "CREATE TABLE vereadores (id INTEGER PRIMARY KEY, nome TEXT)",
                    "INSERT INTO vereadores VALUES (1, 'antigo')", "CREATE TABLE atuacoes_vereadores (id INTEGER)",
                    "UPDATE schema_versao SET versao = 2"):
            self.db.execute(text(sql))
        self.db.commit()
        init_db(self.engine)
        self.db.expire_all()
        self.assertEqual(self.db.query(models.Vereador).count(), 0)
        self.assertEqual(self.db.query(models.SchemaVersao).one().versao, 3)
        self.assertEqual(self.db.execute(text("SELECT count(*) FROM sqlite_master WHERE name = 'atuacoes_vereadores'")).scalar(), 0)


class RotasTest(CamaraTestCase):
    def setUp(self):
        super().setUp()
        self.coletar()
        from app.main import app
        app.dependency_overrides[get_db] = lambda: self.db
        self.addCleanup(app.dependency_overrides.clear)
        self.api = TestClient(app)

    def ver(self, caminho, **params):
        r = self.api.get(caminho, params=params)
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def test_lista_em_ordem_alfabetica(self):
        self.assertEqual([v["nome"] for v in self.ver("/vereadores")], ["Ana", "Bia", "Caio Reis"])

    def test_ficha_separa_tipos_presenca_e_votos(self):
        ana, bia, caio = (self.ver(f"/vereadores/{c}") for c in NOMES)
        self.assertEqual(ana["proposicoes"], {"Indicação": {"total": 1, "autor_principal": 1, "coautor": 0, "sem_informacao": 0},
                                              "Projeto de Lei": {"total": 2, "autor_principal": 2, "coautor": 0, "sem_informacao": 0}})
        self.assertEqual(bia["proposicoes"]["Projeto de Lei"]["coautor"], 1)
        # Bia chegou depois da abertura: compareceu, nao e falta.
        self.assertEqual(bia["presenca"], {"sessoes": 1, "compareceu": 1, "presente_na_abertura": 0, "faltas": 0, "ausencias_justificadas": 0})
        self.assertEqual(caio["presenca"]["ausencias_justificadas"], 1)
        # Quem preside nao vota e nao pode aparecer como ausente.
        self.assertEqual((ana["votos"], caio["votos"]), ({"Na Presid.": 1}, {"Ausente": 1}))

    def test_detalhes(self):
        self.assertEqual(self.ver("/vereadores/1/proposicoes", tipo="Projeto de Lei", termo="praca")["total"], 2)
        [voto] = self.ver("/vereadores/2/votos")["itens"]
        self.assertEqual((voto["voto"], voto["titulo"], voto["data"]), ("Sim", "Projeto de Lei 10/2025", "2025-03-11"))
        self.assertEqual(self.ver("/vereadores/3/presencas")["itens"][0]["situacao"], "ausencia_justificada")
        self.assertEqual(len(self.ver("/votacoes/7-ordem_dia-1")["votos"]), 3)
        self.assertEqual(len(self.ver("/sessoes/7")["votacoes"]), 3)
        self.assertEqual(self.ver("/sessoes", ano=2025)["total"], 1)
        ficha = self.ver("/proposicoes/materia-10")
        self.assertEqual((ficha["autores"][0]["vereador_id"], ficha["votacoes"][0]["resultado"]), (ANA, "Aprovado(a)"))
        self.assertEqual(self.ver("/proposicoes", tipo="Emenda")["total"], 1)
        self.assertEqual(self.ver("/analytics/vereadores/bia")["vereador"]["id"], BIA)
        for caminho in ("/vereadores/99", "/sessoes/99", "/votacoes/x", "/proposicoes/x"):
            self.assertEqual(self.api.get(caminho).status_code, 404)


if __name__ == "__main__":
    unittest.main()
