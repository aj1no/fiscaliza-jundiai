"""Vereadores, sessoes, presencas, votos e proposicoes, pelas consultas publicas da Camara (SAPL).

Os PDFs do site pedem um codigo contra robos e nao sao baixados.
"""
import logging
import re
from calendar import monthrange
from datetime import date, datetime, timedelta
from urllib.parse import parse_qs, urlparse

from app.analytics.entity_extractor import normalize_text
from app.database.database import SessionLocal
from app.ingestion.http import FonteBloqueada, SessaoEducada
from app.ingestion.resultado import ResultadoColeta
from app.models import models

logger = logging.getLogger(__name__)

BASE = "https://sapl.jundiai.sp.leg.br/"
MATERIAS = "consultas/materia/materias_legislativas_json"
# Codigos de tipo que o site usa no filtro; os que nao existem voltam vazios.
TIPOS_DE_MATERIA = range(1, 21)
NOMINAL = 2
GRAFIAS = {"Nao": "Não", "Abstencao": "Abstenção"}  # o site usa as duas formas
SEM_VOTO = (None, "", "0")  # em 2021 e 2022 o campo vazio vem como "0"
FASES_PRESENCA = ("abertura", "ordem_dia", "encerramento")
SITUACOES = {"presentes": "presente", "faltas": "falta", "ausencias_justificadas": "ausencia_justificada"}


def dia(valor):
    """Aceita 2025-01-31 e 31/01/2025, com ou sem hora."""
    texto = str(valor or "").strip()[:10]
    for formato in ("%Y-%m-%d", "%d/%m/%Y"):
        try:
            return datetime.strptime(texto, formato).date()
        except ValueError:
            pass
    return None


def _limpo(valor):
    return re.sub(r"\s+", " ", str(valor or "")).strip() or None


def _data_sessao(item):
    parametros = parse_qs(urlparse(item.get("title_link") or "").query)
    return dia(parametros.get("dat_sessao", [None])[0])


class CamaraCollector:
    FONTE = "camara"
    # A rotina diaria reve os ultimos dias, porque a Camara corrige registros depois.
    JANELA = timedelta(days=30)

    def __init__(self, sessao=None):
        if sessao is None:
            sessao = SessaoEducada()
            sessao.headers["User-Agent"] = "coletor-dados-publicos/1.0"
        self.sessao = sessao

    # Acesso ao site

    def _json(self, caminho, *campos, **params):
        resposta = self.sessao.get(BASE + caminho, params=params)
        resposta.raise_for_status()
        try:
            dados = resposta.json()
        except ValueError:
            dados = None
        if not isinstance(dados, dict) or any(c not in dados for c in campos):
            raise RuntimeError(f"{caminho} respondeu fora do formato esperado; o site pode ter mudado")
        return dados

    def _paginas(self, **filtros):
        itens, pagina, total, paginas = {}, 1, 0, 1
        while pagina <= paginas:
            dados = self._json(MATERIAS, "data", "total", "total_pages", pagina=pagina, itens_por_pagina=24, **filtros)
            total, paginas = dados["total"], dados["total_pages"] or 0
            itens.update({self._id(m): m for m in dados["data"]})
            pagina += 1
        return itens, total

    def _materias(self, **filtros):
        """
        Todas as paginas de uma consulta. O site as vezes repete um item em duas paginas e pula outro;
        quando a conta nao fecha, o periodo e dividido ate fechar. Um dia so e consultado por tipo de projeto.
        """
        itens, total = self._paginas(**filtros)
        if len(itens) >= total:
            return itens
        inicio, fim = dia(filtros.get("dat_apresentacao")), dia(filtros.get("dat_apresentacao2"))
        if inicio and fim and inicio < fim:
            meio = inicio + (fim - inicio) // 2
            return {**self._materias(**{**filtros, **self._periodo(inicio, meio)}),
                    **self._materias(**{**filtros, **self._periodo(meio + timedelta(days=1), fim)})}
        if inicio:
            for tipo in TIPOS_DE_MATERIA:
                itens.update(self._paginas(**filtros, tip_id_basica=tipo)[0])
                if len(itens) >= total:
                    return itens
        raise RuntimeError(f"a consulta de projetos anunciou {total} e entregou {len(itens)} ({inicio})")

    @staticmethod
    def _periodo(inicio, fim):
        return {"dat_apresentacao": inicio.strftime("%d/%m/%Y"), "dat_apresentacao2": fim.strftime("%d/%m/%Y")}

    @staticmethod
    def _id(m):
        # Nas materias os dois codigos sao iguais, e o filtro de tramitacao so traz o da materia.
        if m["tipo_item"] == "principal":
            return f"materia-{m['cod_materia']}"
        return f"{m['tipo_item']}-{m['cod_item']}"

    # Vereadores

    def _coletar_vereadores(self, db, desde, ate):
        inicio = self._json("@@vereadores", "legislaturas", "grupos", op="init")
        galerias = [inicio]
        for leg in inicio["legislaturas"]:
            anos = [int(a) for a in re.findall(r"\b\d{4}\b", leg["label"])]
            if "(Atual)" not in leg["label"] and len(anos) == 2 and anos[0] <= ate.year and anos[1] >= desde.year:
                galerias.append(self._json("@@vereadores", "grupos", op="init", num_legislatura_sel=leg["value"]))
        pessoas = {int(p["id"]): p for g in galerias for grupo in g["grupos"].values() for p in grupo}
        if not pessoas:
            raise RuntimeError("a lista de vereadores veio vazia; o formato pode ter mudado")
        for cod, pessoa in pessoas.items():
            self._gravar_vereador(db, cod, _limpo(pessoa.get("nom_parlamentar")))
        db.commit()

    def _gravar_vereador(self, db, cod, nome=None):
        d = self._json(f"@@vereadores/{cod}", "title", "mandatos")
        v = db.get(models.Vereador, cod)
        if v is None:
            v = models.Vereador(id=cod)
            db.add(v)
        v.nome_completo = _limpo(d["title"])
        v.nome = nome or v.nome or v.nome_completo
        v.partido = (d.get("partido_atual") or {}).get("sgl")
        v.cod_autor = int(d["cod_autor"]) if d.get("cod_autor") else None
        v.em_exercicio = bool(d.get("em_exercicio"))
        v.url_foto = d.get("url_foto")
        v.url_origem = f"{BASE}consultas/parlamentar/parlamentar_mostrar_proc?cod_parlamentar={cod}"
        v.mandatos = [models.VereadorMandato(
            ordem=i, legislatura=m.get("id"), inicio=dia(m.get("start")), fim=dia(m.get("end")),
            natureza=m.get("natureza"), votos=m.get("votos"),
        ) for i, m in enumerate(d["mandatos"])]
        v.filiacoes = [models.VereadorFiliacao(
            ordem=i, partido=f.get("token"), inicio=dia(f.get("data_filiacao")), fim=dia(f.get("data_desfiliacao")),
        ) for i, f in enumerate(d.get("filiacoes") or [])]
        v.comissoes = [models.VereadorComissao(
            ordem=i, comissao=c.get("comissao"), cargo=c.get("title"), inicio=dia(c.get("start")), fim=dia(c.get("end")),
        ) for i, c in enumerate(d.get("comissoes") or [])]
        db.flush()

    def _garantir_vereador(self, db, pessoa):
        """Suplentes aparecem nas sessoes sem estar na lista principal."""
        cod = int(pessoa["cod_parlamentar"])
        if db.get(models.Vereador, cod) is None:
            self._gravar_vereador(db, cod)
        return cod

    # Sessoes, presencas e votos

    def _coletar_sessoes(self, db, desde, ate, resultado):
        for ano in range(desde.year, ate.year + 1):
            pagina = paginas = 1
            while pagina <= paginas:
                dados = self._json("@@calendario_sessao", "items", "pagination", ano_sessao_sel=ano, page=pagina)
                paginas = dados["pagination"]["page_count"]
                pagina += 1
                for item in dados["items"]:
                    quando = _data_sessao(item)
                    if quando is None:
                        resultado.falhou(f"sessão sem data ou sem página: {item.get('titulo_html')}")
                    elif desde <= quando <= ate:
                        self._tentar_sessao(db, item, quando, resultado)

    def _tentar_sessao(self, db, item, quando, resultado):
        try:
            self._coletar_sessao(db, item, quando, resultado)
            db.commit()
        except FonteBloqueada:
            raise
        except Exception as exc:
            db.rollback()
            logger.exception("Falha na sessao %s", item.get("cod_sessao_plen"))
            resultado.falhou(f"sessão {item.get('cod_sessao_plen')}: {exc}")

    def _coletar_sessao(self, db, item, quando, resultado):
        cod = item["cod_sessao_plen"]
        agenda = self._json("@@agenda_sessao", "ordem_dia", "expediente", "presenca_abertura",
                            cod_sessao_plen=cod, dat_sessao=quando.strftime("%d/%m/%Y"))
        presencas = {}
        for fase in FASES_PRESENCA:
            for grupo, situacao in SITUACOES.items():
                for pessoa in (agenda.get(f"presenca_{fase}") or {}).get(grupo) or []:
                    presencas[(self._garantir_vereador(db, pessoa), fase)] = situacao
        pares = [par for fase in ("expediente", "ordem_dia") for item_fase in agenda[fase]
                 for par in self._votacoes(cod, fase, item_fase)]
        votacoes = [v for v, _ in pares]

        campos = {"titulo": _limpo(item["titulo_html"]), "tipo": item.get("nom_sessao_tipo"),
                  "numero": item.get("num_sessao_plen"), "data": quando, "url_origem": item["title_link"],
                  "url_video": (agenda.get("sessao") or {}).get("url_video") or None}
        sessao = db.get(models.Sessao, cod)
        nova = sessao is None
        if nova:
            sessao = models.Sessao(id=cod, completa=False)
            db.add(sessao)
        elif sessao.completa and self._igual(db, sessao, campos, presencas, votacoes):
            return

        for campo, valor in campos.items():
            setattr(sessao, campo, valor)
        db.flush()
        self._apagar_filhos(db, cod)
        db.add_all(models.Presenca(sessao_id=cod, vereador_id=v, fase=f, situacao=s) for (v, f), s in presencas.items())
        completa = True
        for v, consulta in pares:
            votos = []
            if v["nominal"]:
                try:
                    votos = self._votos(db, v, consulta)
                except FonteBloqueada:
                    raise
                except Exception as exc:
                    completa = False
                    resultado.falhou(f"votos de {v['titulo']} na sessão {cod}: {exc}")
            db.add(models.Votacao(**v, votos_registrados=len(votos)))
            db.flush()
            db.add_all(models.Voto(votacao_id=v["id"], vereador_id=cod_v, voto=voto) for cod_v, voto in votos)
        sessao.completa = completa
        if nova:
            resultado.novos += 1
        else:
            resultado.atualizados += 1

    @staticmethod
    def _apagar_filhos(db, cod):
        ids = db.query(models.Votacao.id).filter_by(sessao_id=cod)
        db.query(models.Voto).filter(models.Voto.votacao_id.in_(ids)).delete(synchronize_session=False)
        db.query(models.Votacao).filter_by(sessao_id=cod).delete(synchronize_session=False)
        db.query(models.Presenca).filter_by(sessao_id=cod).delete(synchronize_session=False)
        db.expire_all()

    @staticmethod
    def _igual(db, sessao, campos, presencas, votacoes):
        if any(getattr(sessao, c) != v for c, v in campos.items()):
            return False
        antes = {(p.vereador_id, p.fase): p.situacao for p in db.query(models.Presenca).filter_by(sessao_id=sessao.id)}
        salvas = {v.id: v for v in db.query(models.Votacao).filter_by(sessao_id=sessao.id)}
        return antes == presencas and set(salvas) == {v["id"] for v in votacoes} and all(
            getattr(salvas[v["id"]], c) == valor for v in votacoes for c, valor in v.items())

    @staticmethod
    def _votacoes(sessao_id, fase, item):
        """[(campos da votacao, consulta dos votos)] do item e das emendas votadas a parte."""
        cod, votacao = item.get("cod_materia"), item.get("votacao") or {}
        materia = (f"{_limpo(item.get('des_tipo_materia')) or 'Item'} "
                   f"{item.get('num_ident_basica')}/{item.get('ano_ident_basica')}")
        base = {"sessao_id": sessao_id, "fase": fase, "cod_ordem": item["cod_ordem"], "cod_materia": cod}
        consulta = {"cod_sessao_plen": sessao_id, "cod_ordem": item["cod_ordem"], "cod_materia": cod or "",
                    "tipo_materia": fase}
        pares = []
        if votacao.get("nom_resultado"):
            pares.append(({
                **base, "id": f"{sessao_id}-{fase}-{item['cod_ordem']}",
                "proposicao_id": f"materia-{cod}" if cod else None, "titulo": materia,
                "ementa": _limpo(item.get("txt_ementa") or item.get("txt_observacao")),
                "resultado": votacao["nom_resultado"],
                # Item adiado ou retirado vem marcado como nominal, mas ninguem votou.
                "nominal": votacao.get("tip_votacao") == NOMINAL and votacao.get("cod_votacao") is not None,
            }, {**consulta, "esperada": votacao.get("cod_votacao")}))
        for tipo, lista in (("emenda", item.get("emendas")), ("substitutivo", item.get("substitutivos"))):
            for e in lista or []:
                if not e.get("votacao_nom"):
                    continue
                codigo = e[f"cod_{tipo}"]
                nome = " ".join(str(x) for x in (tipo.capitalize(), e.get(f"des_tipo_{tipo}"), e.get(f"num_{tipo}")) if x)
                pares.append(({
                    **base, "id": f"{sessao_id}-{fase}-{item['cod_ordem']}-{tipo}-{codigo}",
                    "proposicao_id": f"{tipo}-{codigo}", "titulo": f"{nome} ao {materia}",
                    "ementa": _limpo(e.get("txt_ementa")), "resultado": e["votacao_nom"],
                    "nominal": e.get("votacao_tip") == NOMINAL and e.get("votacao_kind") != "desfecho",
                }, {**consulta, f"cod_{tipo}": codigo, "diferente_de": votacao.get("cod_votacao")}))
        return pares

    def _votos(self, db, votacao, consulta):
        esperada, outra = consulta.pop("esperada", None), consulta.pop("diferente_de", None)
        painel = self._json("@@painel_votacao", "parlamentares", "ficha_votacao", **consulta)
        ficha = (painel["ficha_votacao"] or [{}])[0]
        recebida = ficha.get("cod_votacao")
        if recebida is None or (esperada and recebida != esperada) or (outra and recebida == outra):
            raise RuntimeError("o painel não trouxe a votação pedida")
        votos = [(self._garantir_vereador(db, p), GRAFIAS.get(p["vot_parlamentar"], p["vot_parlamentar"]))
                 for p in painel["parlamentares"] if p.get("vot_parlamentar") not in SEM_VOTO]
        sim = sum(voto == "Sim" for _, voto in votos)
        if sim != ficha.get("num_votos_sim"):
            logger.warning("Votacao %s: %s votos Sim por nome e %s no total do site",
                           votacao["id"], sim, ficha.get("num_votos_sim"))
        return votos

    # Proposicoes e autores

    def _coletar_proposicoes(self, db, desde, ate, diaria, resultado):
        prop = models.Proposicao
        for ano in range(desde.year, ate.year + 1):
            itens = {}
            for mes in range(1, 13):
                inicio = max(desde, date(ano, mes, 1))
                fim = min(ate, date(ano, mes, monthrange(ano, mes)[1]))
                if inicio <= fim:
                    itens.update(self._materias(**self._periodo(inicio, fim)))
            self._gravar_proposicoes(db, itens, resultado)
        if not diaria:
            return

        # Projetos antigos continuam andando: reve os que tramitam e os que acabaram de sair.
        tramitando = {p.id: (p.numero, p.ano) for p in db.query(prop).filter(prop.em_tramitacao.is_(True))}
        if not tramitando:
            return
        primeiro = db.query(prop.data_apresentacao).order_by(prop.data_apresentacao).filter(
            prop.data_apresentacao.isnot(None)).first()[0]
        itens = self._materias(ind_tramitacao=1, **self._periodo(primeiro, ate))
        for pid in set(tramitando) - set(itens):
            numero, ano = tramitando[pid]
            achados = self._materias(num_ident_basica=numero, ano_ident_basica=ano)
            if pid in achados:
                itens[pid] = achados[pid]
            else:
                logger.warning("Projeto %s nao foi encontrado no site", pid)
        self._gravar_proposicoes(db, itens, resultado)

    def _gravar_proposicoes(self, db, itens, resultado):
        por_nome = {normalize_text(v.nome_completo): v.id for v in db.query(models.Vereador)}
        autores = {pid: self._autores(m.get("autores"), por_nome) for pid, m in itens.items()}
        salvos = {}
        for a in db.query(models.Autoria).order_by(models.Autoria.proposicao_id, models.Autoria.ordem):
            if a.proposicao_id in itens:
                salvos.setdefault(a.proposicao_id, []).append((a.nome, a.vereador_id, a.principal))
        # O site lista os autores em ordem alfabetica; quem e o principal vem de outra consulta.
        rever = {pid for pid, lista in autores.items() if pid.startswith("materia-") and len(lista) > 1
                 and [(n, v) for n, v, _ in salvos.get(pid, [])] != lista}
        coautorias = self._coautorias(db, rever, itens, autores)

        for pid, m in itens.items():
            lista = autores[pid]
            if pid not in rever and len(salvos.get(pid, [])) == len(lista) > 1:
                novas = [(n, v, antes[2]) for (n, v), antes in zip(lista, salvos[pid])]
            elif len(lista) == 1:
                novas = [(*lista[0], True)]
            else:
                novas = [(n, v, pid not in coautorias[v] if pid in rever and v in coautorias else None)
                         for n, v in lista]
                if all(principal is False for *_, principal in novas):
                    # Em 2021 e 2022 o site marca ate autor unico como coautor: aqui falta a informacao.
                    novas = [(n, v, None) for n, v, _ in novas]
            campos = self._campos(pid, m)
            p = db.get(models.Proposicao, pid)
            if p is None:
                p = models.Proposicao(id=pid)
                db.add(p)
                resultado.novos += 1
            elif novas != salvos.get(pid, []) or any(getattr(p, c) != v for c, v in campos.items()):
                resultado.atualizados += 1
            else:
                continue
            for campo, valor in campos.items():
                setattr(p, campo, valor)
            p.autorias = [models.Autoria(ordem=i, nome=n, vereador_id=v, principal=principal)
                          for i, (n, v, principal) in enumerate(novas)]
        db.commit()

    def _coautorias(self, db, rever, itens, autores):
        """{vereador: ids das materias em que ele e coautor}, so para quem aparece no que e novo."""
        datas = [d for d in (dia(itens[pid]["dat_apresentacao"]) for pid in rever) if d]
        if not datas:
            return {}
        filtros = {**self._periodo(min(datas), max(datas)), "chk_coautor": 1}
        ids = {v for pid in rever for _, v in autores[pid] if v}
        return {v.id: set(self._materias(cod_autor=v.cod_autor, **filtros))
                for v in db.query(models.Vereador).filter(models.Vereador.id.in_(ids)) if v.cod_autor}

    @staticmethod
    def _autores(texto, por_nome):
        """Nomes de comissoes tambem tem virgula: so um vereador conhecido encerra um nome."""
        lista, pendente = [], []
        for parte in (_limpo(texto) or "").split(", "):
            vereador = por_nome.get(normalize_text(parte))
            if vereador is None:
                pendente.append(parte)
                continue
            if pendente:
                lista.append((", ".join(pendente), None))
                pendente = []
            lista.append((parte, vereador))
        if any(pendente):
            lista.append((", ".join(pendente), None))
        return lista

    @staticmethod
    def _campos(pid, m):
        principal = m["tipo_item"] == "principal"
        ultima, norma = m.get("ult_tramitacao") or {}, m.get("norma_derivada") or {}
        titulo, ementa = _limpo(m["identificacao"]), _limpo(m.get("txt_ementa"))
        return {
            "tipo": m["des_tipo_materia"] if principal else m["tipo_item"].capitalize(),
            "titulo": titulo, "ementa": ementa, "numero": m["num_ident_basica"], "ano": m["ano_ident_basica"],
            "data_apresentacao": dia(m["dat_apresentacao"]),
            "materia_id": None if principal else f"materia-{m['cod_materia']}",
            "situacao": _limpo(ultima.get("des_status")), "data_situacao": dia(ultima.get("dat_tramitacao")),
            "em_tramitacao": m.get("ind_tramitacao") == 1 if principal else None,
            "norma": f"{norma['sgl_norma']} {norma['num_norma']}/{norma['ano_norma']}" if norma else None,
            "url_norma": norma.get("url"), "url_origem": m["detail_url"],
            "texto_busca": normalize_text(f"{titulo} {ementa or ''} {m.get('autores') or ''}"),
        }

    # Rodada

    def _inicio_diario(self, db, coluna, ate):
        """Recomeca do ultimo registro guardado, para nao deixar buraco se a rotina ficou parada."""
        ultimo = db.query(coluna).filter(coluna <= ate).order_by(coluna.desc()).first()
        return (ultimo[0] if ultimo else ate) - self.JANELA

    def collect(self, desde=None, ate=None) -> ResultadoColeta:
        resultado = ResultadoColeta(self.FONTE)
        ate, diaria = ate or date.today(), desde is None
        db = SessionLocal()
        try:
            de_sessoes = desde or self._inicio_diario(db, models.Sessao.data, ate)
            de_projetos = desde or self._inicio_diario(db, models.Proposicao.data_apresentacao, ate)
            if diaria:
                pendente = db.query(models.Sessao.data).filter_by(completa=False).order_by(models.Sessao.data).first()
                de_sessoes = min(de_sessoes, pendente[0]) if pendente else de_sessoes
            self._coletar_vereadores(db, min(de_sessoes, de_projetos), ate)
            for nome, etapa in (
                ("sessões", lambda: self._coletar_sessoes(db, de_sessoes, ate, resultado)),
                ("projetos", lambda: self._coletar_proposicoes(db, de_projetos, ate, diaria, resultado)),
            ):
                try:
                    etapa()
                except FonteBloqueada:
                    raise
                except Exception as exc:
                    db.rollback()
                    logger.exception("Falha na coleta da Camara: %s", nome)
                    resultado.falhou(f"{nome}: {exc}")
        except FonteBloqueada as exc:
            db.rollback()
            resultado.falhou(exc, status="bloqueado")
        except Exception as exc:
            db.rollback()
            logger.exception("Erro na coleta da Camara")
            resultado.falhou(exc, status="erro")
        finally:
            db.close()
        return resultado
