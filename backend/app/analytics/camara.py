"""Consultas sobre vereadores, sessoes, votacoes e proposicoes da Camara."""
from collections import Counter
from datetime import date

from sqlalchemy import func
from sqlalchemy.orm import joinedload, selectinload

from app.analytics.entity_extractor import normalize_text
from app.models import models

OBSERVACAO = (
    "Dados do site da Câmara. \"Ausente\" em uma votação não é falta na sessão, e quem preside não vota. "
    "Compareceu quem foi registrado como presente em qualquer momento da sessão. "
    "Os números não medem a qualidade do trabalho e não servem para montar ranking."
)


def _pagina(consulta, limite, inicio, montar):
    return {"total": consulta.order_by(None).count(),
            "itens": [montar(x) for x in consulta.offset(inicio).limit(limite)]}


def _no_ano(consulta, coluna, ano):
    return consulta.filter(coluna >= date(ano, 1, 1), coluna <= date(ano, 12, 31)) if ano else consulta


def _vereador(v):
    return {"id": v.id, "nome": v.nome, "nome_completo": v.nome_completo, "partido": v.partido,
            "em_exercicio": v.em_exercicio, "url_foto": v.url_foto, "url_origem": v.url_origem}


def _proposicao(p):
    return {"id": p.id, "tipo": p.tipo, "titulo": p.titulo, "ementa": p.ementa, "numero": p.numero, "ano": p.ano,
            "data_apresentacao": p.data_apresentacao, "situacao": p.situacao, "data_situacao": p.data_situacao,
            "em_tramitacao": p.em_tramitacao, "norma": p.norma, "url_norma": p.url_norma, "url_origem": p.url_origem,
            "autores": [{"nome": a.nome, "vereador_id": a.vereador_id, "principal": a.principal} for a in p.autorias]}


def _sessao(s):
    return {"id": s.id, "titulo": s.titulo, "tipo": s.tipo, "numero": s.numero, "data": s.data,
            "url_origem": s.url_origem, "url_video": s.url_video, "completa": s.completa}


def _votacao(v):
    return {"id": v.id, "sessao_id": v.sessao_id, "data": v.sessao.data, "fase": v.fase, "titulo": v.titulo,
            "ementa": v.ementa, "proposicao_id": v.proposicao_id, "resultado": v.resultado, "nominal": v.nominal,
            "votos_registrados": v.votos_registrados}


def _presencas_por_sessao(db, vereador_id, ano=None):
    """[(sessao, {fase: situacao}, situacao geral)], da mais nova para a mais antiga."""
    consulta = db.query(models.Presenca, models.Sessao).join(
        models.Sessao, models.Sessao.id == models.Presenca.sessao_id).filter(models.Presenca.vereador_id == vereador_id)
    consulta = _no_ano(consulta, models.Sessao.data, ano).order_by(models.Sessao.data.desc(), models.Sessao.id.desc())
    sessoes = {}
    for presenca, sessao in consulta:
        sessoes.setdefault(sessao.id, (sessao, {}))[1][presenca.fase] = presenca.situacao
    resultado = []
    for sessao, fases in sessoes.values():
        geral = next(s for s in ("presente", "ausencia_justificada", "falta") if s in fases.values())
        resultado.append((sessao, fases, geral))
    return resultado


def listar_vereadores(db, em_exercicio=None):
    consulta = db.query(models.Vereador)
    if em_exercicio is not None:
        consulta = consulta.filter(models.Vereador.em_exercicio.is_(em_exercicio))
    return [_vereador(v) for v in sorted(consulta, key=lambda v: normalize_text(v.nome))]


def ficha_vereador(db, vereador_id, ano=None):
    v = db.get(models.Vereador, vereador_id)
    if v is None:
        return None
    aut, prop, voto = models.Autoria, models.Proposicao, models.Voto
    proposicoes, normas = {}, 0
    consulta = db.query(prop.tipo, aut.principal, prop.norma).join(aut, aut.proposicao_id == prop.id).filter(
        aut.vereador_id == vereador_id)
    for tipo, principal, norma in _no_ano(consulta, prop.data_apresentacao, ano):
        linha = proposicoes.setdefault(tipo, {"total": 0, "autor_principal": 0, "coautor": 0, "sem_informacao": 0})
        linha["total"] += 1
        linha[{True: "autor_principal", False: "coautor", None: "sem_informacao"}[principal]] += 1
        normas += bool(norma)
    gerais = Counter()
    for _, fases, geral in _presencas_por_sessao(db, vereador_id, ano):
        gerais[geral] += 1
        gerais["abertura"] += fases.get("abertura") == "presente"
        gerais["sessoes"] += 1
    votos = db.query(voto.voto, func.count()).join(models.Votacao, models.Votacao.id == voto.votacao_id).join(
        models.Sessao, models.Sessao.id == models.Votacao.sessao_id).filter(voto.vereador_id == vereador_id)
    return {
        **_vereador(v),
        "ano": ano,
        "mandatos": [{"legislatura": m.legislatura, "inicio": m.inicio, "fim": m.fim, "natureza": m.natureza,
                      "votos": m.votos} for m in v.mandatos],
        "filiacoes": [{"partido": f.partido, "inicio": f.inicio, "fim": f.fim} for f in v.filiacoes],
        "comissoes": [{"comissao": c.comissao, "cargo": c.cargo, "inicio": c.inicio, "fim": c.fim} for c in v.comissoes],
        "proposicoes": dict(sorted(proposicoes.items())),
        "viraram_norma": normas,
        "presenca": {"sessoes": gerais["sessoes"], "compareceu": gerais["presente"],
                     "presente_na_abertura": gerais["abertura"], "faltas": gerais["falta"],
                     "ausencias_justificadas": gerais["ausencia_justificada"]},
        "votos": dict(_no_ano(votos, models.Sessao.data, ano).group_by(voto.voto).order_by(voto.voto).all()),
        "observacao": OBSERVACAO,
    }


def listar_proposicoes(db, termo=None, tipo=None, ano=None, vereador_id=None, principal=None, situacao=None,
                       limite=50, inicio=0):
    prop = models.Proposicao
    consulta = _no_ano(db.query(prop).options(selectinload(prop.autorias)), prop.data_apresentacao, ano)
    for palavra in normalize_text(termo).split():
        consulta = consulta.filter(prop.texto_busca.contains(palavra, autoescape=True))
    if tipo:
        consulta = consulta.filter(prop.tipo == tipo)
    if situacao:
        consulta = consulta.filter(prop.situacao == situacao)
    if vereador_id is not None:
        condicoes = [models.Autoria.vereador_id == vereador_id]
        if principal is not None:
            condicoes.append(models.Autoria.principal.is_(principal))
        consulta = consulta.filter(prop.autorias.any(*condicoes))
    return _pagina(consulta.order_by(prop.data_apresentacao.desc(), prop.id), limite, inicio, _proposicao)


def ficha_proposicao(db, proposicao_id):
    p = db.get(models.Proposicao, proposicao_id)
    if p is None:
        return None
    votacoes = db.query(models.Votacao).join(models.Votacao.sessao).filter(
        models.Votacao.proposicao_id == p.id).order_by(models.Sessao.data)
    emendas = db.query(models.Proposicao).filter_by(materia_id=p.id).order_by(models.Proposicao.data_apresentacao)
    return {**_proposicao(p), "materia_id": p.materia_id, "votacoes": [_votacao(v) for v in votacoes],
            "emendas": [_proposicao(e) for e in emendas]}


def listar_sessoes(db, ano=None, limite=50, inicio=0):
    s = models.Sessao
    return _pagina(_no_ano(db.query(s), s.data, ano).order_by(s.data.desc(), s.id.desc()), limite, inicio, _sessao)


def ficha_sessao(db, sessao_id):
    s = db.get(models.Sessao, sessao_id)
    if s is None:
        return None
    presencas = {}
    for p in db.query(models.Presenca).options(joinedload(models.Presenca.vereador)).filter_by(sessao_id=s.id):
        presencas.setdefault(p.vereador_id, {"vereador_id": p.vereador_id, "nome": p.vereador.nome, "fases": {}})
        presencas[p.vereador_id]["fases"][p.fase] = p.situacao
    votacoes = db.query(models.Votacao).filter_by(sessao_id=s.id).order_by(models.Votacao.fase, models.Votacao.cod_ordem)
    return {**_sessao(s), "presencas": sorted(presencas.values(), key=lambda p: normalize_text(p["nome"])),
            "votacoes": [_votacao(v) for v in votacoes], "observacao": OBSERVACAO}


def ficha_votacao(db, votacao_id):
    v = db.get(models.Votacao, votacao_id)
    if v is None:
        return None
    votos = db.query(models.Voto).options(joinedload(models.Voto.vereador)).filter_by(votacao_id=v.id)
    return {**_votacao(v), "observacao": OBSERVACAO,
            "votos": sorted(({"vereador_id": x.vereador_id, "nome": x.vereador.nome, "voto": x.voto} for x in votos),
                            key=lambda x: normalize_text(x["nome"]))}


def votos_do_vereador(db, vereador_id, ano=None, voto=None, limite=50, inicio=0):
    if db.get(models.Vereador, vereador_id) is None:
        return None
    consulta = db.query(models.Voto).join(models.Voto.votacao).join(models.Votacao.sessao).options(
        joinedload(models.Voto.votacao).joinedload(models.Votacao.sessao)).filter(models.Voto.vereador_id == vereador_id)
    if voto:
        consulta = consulta.filter(models.Voto.voto == voto)
    consulta = _no_ano(consulta, models.Sessao.data, ano).order_by(models.Sessao.data.desc(), models.Votacao.id)
    return _pagina(consulta, limite, inicio, lambda x: {**_votacao(x.votacao), "voto": x.voto})


def presencas_do_vereador(db, vereador_id, ano=None):
    if db.get(models.Vereador, vereador_id) is None:
        return None
    itens = [{**_sessao(s), "situacao": geral, "fases": fases}
             for s, fases, geral in _presencas_por_sessao(db, vereador_id, ano)]
    return {"total": len(itens), "itens": itens, "observacao": OBSERVACAO}


def vereador_por_nome(db, nome):
    """Mantem o formato antigo de /analytics/vereadores/{nome}."""
    alvo = normalize_text(nome)
    achado = next((v for v in db.query(models.Vereador).order_by(models.Vereador.em_exercicio.desc(), models.Vereador.id)
                   if alvo and (alvo in normalize_text(v.nome) or alvo in normalize_text(v.nome_completo))), None)
    if achado is None:
        return {"vereador": None, "documentos": [], "atuacoes": [], "temas": [], "linha_tempo": [],
                "observacao": "Vereador nao encontrado. Refine o nome."}
    itens = listar_proposicoes(db, vereador_id=achado.id)["itens"]
    return {
        "vereador": {"id": achado.id, "nome": achado.nome, "partido": achado.partido, "ativo": achado.em_exercicio},
        "documentos": [], "temas": [],
        "atuacoes": [{"id": p["id"], "tipo_atuacao": p["tipo"], "titulo": p["titulo"], "descricao": p["ementa"],
                      "data_atuacao": p["data_apresentacao"], "tema": None, "bairro": None,
                      "url_origem": p["url_origem"], "confianca": None, "relacao_provavel": False} for p in itens],
        "linha_tempo": [{"data": p["data_apresentacao"], "titulo": p["titulo"], "tipo_atuacao": p["tipo"],
                         "url_origem": p["url_origem"]} for p in itens],
        "observacao": OBSERVACAO,
    }
