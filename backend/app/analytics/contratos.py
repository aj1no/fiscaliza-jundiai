"""Licitacoes, contratos, empenhos, aditivos e fornecedores, montados a partir da Bronze.

O Portal devolve uma linha por empenho e por secretaria, e cada linha repete os valores do
contrato inteiro. Por isso os totais do contrato vem uma vez so, dos campos oficiais, e nunca
da soma das linhas.
"""
import gzip
import json
import re
from collections import Counter
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import func
from sqlalchemy.orm import joinedload, selectinload

from app.analytics.entity_extractor import normalize_text
from app.models import models

CAMPOS_TERMO = ("data_termo", "descricao_termo", "valor_aditado_contrato", "valor_fim_contrato")


def _data(valor):
    """O Portal usa 01/01/0001 para "sem data"."""
    try:
        dia = datetime.strptime(str(valor or "").strip(), "%d/%m/%Y").date()
    except ValueError:
        return None
    return dia if dia.year > 1900 else None


def _dinheiro(valor):
    return Decimal(str(valor or 0)).quantize(Decimal("0.01"))


def _inteiro(valor):
    return int(valor) if str(valor or "").strip() else None


def _texto(valor):
    return re.sub(r"\s+", " ", str(valor or "")).strip() or None


def _registros(db, tipo):
    """(documento_id, url, registro) do mais recente para o mais antigo."""
    doc, bruto = models.DocumentoBruto, models.ConteudoBruto
    linhas = (
        db.query(doc.id, doc.url_origem, bruto.conteudo_gzip)
        .join(bruto, bruto.referencia == doc.caminho_arquivo)
        .filter(doc.fonte == "portal_transparencia", doc.tipo_documento == tipo)
        .order_by(doc.data_coleta.desc(), doc.id.desc())
    )
    for doc_id, url, conteudo in linhas:
        yield doc_id, url, json.loads(gzip.decompress(conteudo))["registro_bruto"]


def _licitacoes(db):
    linhas = {}
    for doc_id, url, r in _registros(db, "licitacao"):
        chave = f"{r['exercicio']}-{r['codigo_modalidade']}-{r['licitacao']}"
        linhas.setdefault(chave, dict(
            id=chave, documento_id=doc_id, ano=int(r["exercicio"]), numero=int(r["licitacao"]),
            codigo_modalidade=int(r["codigo_modalidade"]), modalidade=_texto(r.get("modalidade")),
            objeto=_texto(r.get("descricao")), registro_preco=r.get("registro_preco") == "SIM",
            url_origem=url, texto_busca=normalize_text(f"{r.get('descricao')} {r.get('modalidade')}"),
        ))
    return linhas


def reconstruir(db) -> dict:
    """Refaz as tabelas em uma transacao. Repetir da o mesmo resultado, com os mesmos ids."""
    licitacoes = _licitacoes(db)
    fornecedores, contratos, empenhos, secretarias, termos = {}, {}, {}, {}, {}

    for doc_id, url, r in _registros(db, "contrato"):
        chave = f"{r['ano_contrato']}-{r['tipo_contrato']}-{r['numero_contrato']}"
        if chave not in contratos:
            nome = _texto(r.get("nome_fornecedor")) or "NAO INFORMADO"
            fornecedor_id = re.sub(r"[^a-z0-9]+", "-", normalize_text(nome)).strip("-")
            fornecedores.setdefault(fornecedor_id, dict(
                id=fornecedor_id, nome=nome, nome_normalizado=normalize_text(nome)))
            licitacao = f"{r.get('exercicio_licitacao')}-{r.get('codigo_modal_licitacao')}-{r.get('numero_licitacao')}"
            contratos[chave] = dict(
                id=chave, documento_id=doc_id, ano=int(r["ano_contrato"]), tipo=int(r["tipo_contrato"]), numero=int(r["numero_contrato"]),
                fornecedor_id=fornecedor_id, objeto=_texto(r.get("desc_resu_contrato")),
                licitacao_id=licitacao if licitacao in licitacoes else None,
                licitacao_ano=_inteiro(r.get("exercicio_licitacao")),
                licitacao_numero=_inteiro(r.get("numero_licitacao")),
                modalidade=_texto(r.get("desc_modal_licitacao")), processo_sei=_texto(r.get("nr_processo_sei")),
                data_assinatura=_data(r.get("data_ass_contrato")), data_fim_prevista=_data(r.get("data_prev_final")),
                data_prorrogacao=_data(r.get("data_prorrogacao")),
                valor_original=_dinheiro(r.get("valor_original_contrato")),
                valor_atual=_dinheiro(r.get("valor_atual_contrato")),
                valor_empenhado=_dinheiro(r.get("valor_empenho")),
                saldo_a_empenhar=_dinheiro(r.get("saldo_empenho")),
                gestores=_texto(r.get("gestores")), fiscais=_texto(r.get("fiscais")), url_origem=url,
                texto_busca=normalize_text(f"{r.get('desc_resu_contrato')} {nome}"),
            )
        secretaria = int(r["codigo_Secretaria"])
        secretarias.setdefault((chave, secretaria), dict(
            contrato_id=chave, codigo_secretaria=secretaria, secretaria=_texto(r.get("desc_dotacao"))))
        # Os termos vem repetidos em cada secretaria: "|" fica com a maior contagem, sem somar.
        do_documento = Counter(tuple(t.get(c) for c in CAMPOS_TERMO) for t in r.get("termos") or [])
        termos[chave] = termos.get(chave, Counter()) | do_documento
        if r.get("numero_empenho"):
            ano, numero = int(r["exercicio_empenho"]), int(r["numero_empenho"])
            empenhos.setdefault((ano, numero), dict(
                id=f"{ano}-{numero}", contrato_id=chave, documento_id=doc_id, ano=ano, numero=numero,
                data=_data(r.get("data_empenho")), codigo_secretaria=secretaria,
                codigo_natureza=_inteiro(r.get("codigo_categoria_economica")),
                natureza=_texto(r.get("descricao_categoria_economica")),
                observacao=_texto(r.get("observacao_solicitacao")),
                valor=_dinheiro(r.get("valor_item_empenho")),
            ))

    aditivos = []
    for chave, contagem in termos.items():
        linhas = [dict(contrato_id=chave, data=_data(data), descricao=_texto(descricao),
                       valor=_dinheiro(valor), novo_fim=_data(fim))
                  for data, descricao, valor, fim in contagem.elements()]
        linhas.sort(key=lambda t: (t["data"] or date.min, t["descricao"] or ""))
        aditivos += [dict(linha, ordem=ordem) for ordem, linha in enumerate(linhas, 1)]

    tabelas = (
        (models.Fornecedor, fornecedores.values()), (models.Licitacao, licitacoes.values()),
        (models.Contrato, contratos.values()), (models.ContratoSecretaria, secretarias.values()),
        (models.ContratoAditivo, aditivos), (models.Empenho, empenhos.values()),
    )
    for modelo, _ in reversed(tabelas):
        db.query(modelo).delete(synchronize_session=False)
    for modelo, linhas in tabelas:
        db.bulk_insert_mappings(modelo, list(linhas))
    db.commit()
    db.expire_all()
    return {"licitacoes": len(licitacoes), "contratos": len(contratos), "empenhos": len(empenhos),
            "aditivos": len(aditivos), "fornecedores": len(fornecedores)}


# --- consultas da API ---------------------------------------------------------------------

def _num(valor):
    return float(valor) if valor is not None else None


def _filtrar_termo(consulta, coluna, termo):
    """Exige todas as palavras, sem diferenciar acentos."""
    for palavra in normalize_text(termo).split():
        consulta = consulta.filter(coluna.contains(palavra, autoescape=True))
    return consulta


def _com_relacoes(consulta):
    """Carrega fornecedor e secretarias de uma vez, sem uma consulta por contrato."""
    return consulta.options(joinedload(models.Contrato.fornecedor), selectinload(models.Contrato.secretarias))


def resumo_contrato(c) -> dict:
    return {
        "id": c.id, "ano": c.ano, "tipo": c.tipo, "numero": c.numero, "objeto": c.objeto,
        "fornecedor": {"id": c.fornecedor_id, "nome": c.fornecedor.nome},
        "secretarias": [{"codigo": s.codigo_secretaria, "nome": s.secretaria} for s in c.secretarias],
        "modalidade": c.modalidade, "licitacao_id": c.licitacao_id,
        "data_assinatura": c.data_assinatura,
        "data_fim": max(filter(None, (c.data_fim_prevista, c.data_prorrogacao)), default=None),
        "valor_original": _num(c.valor_original), "valor_atual": _num(c.valor_atual),
        "valor_empenhado": _num(c.valor_empenhado), "saldo_a_empenhar": _num(c.saldo_a_empenhar),
        "url_origem": c.url_origem,
    }


def resumo_licitacao(item) -> dict:
    return {campo: getattr(item, campo) for campo in (
        "id", "ano", "numero", "codigo_modalidade", "modalidade", "objeto", "registro_preco", "url_origem")}


def listar_contratos(db, *, termo=None, ano=None, secretaria=None, fornecedor=None, ordem="recentes",
                     limite=50, inicio=0) -> dict:
    c = models.Contrato
    consulta = db.query(c)
    if termo:
        consulta = _filtrar_termo(consulta, c.texto_busca, termo)
    if ano:
        consulta = consulta.filter(c.ano == ano)
    if fornecedor:
        consulta = consulta.filter(c.fornecedor_id == fornecedor)
    if secretaria:
        consulta = consulta.filter(c.secretarias.any(models.ContratoSecretaria.codigo_secretaria == secretaria))
    total, atual, empenhado = consulta.with_entities(
        func.count(c.id), func.sum(c.valor_atual), func.sum(c.valor_empenhado)).one()
    chaves = (c.valor_atual.desc(),) if ordem == "valor" else (c.data_assinatura.desc(),)
    itens = _com_relacoes(consulta).order_by(*chaves, c.id).offset(inicio).limit(limite)
    return {"total": total, "valor_atual": _num(atual) or 0, "valor_empenhado": _num(empenhado) or 0,
            "itens": [resumo_contrato(item) for item in itens]}


def ficha_contrato(db, contrato_id):
    c = db.get(models.Contrato, contrato_id)
    if c is None:
        return None
    return {
        **resumo_contrato(c), "processo_sei": c.processo_sei, "gestores": c.gestores, "fiscais": c.fiscais,
        "licitacao_ano": c.licitacao_ano, "licitacao_numero": c.licitacao_numero,
        "licitacao": resumo_licitacao(c.licitacao) if c.licitacao else None,
        "aditivos": [{"data": a.data, "descricao": a.descricao, "valor": _num(a.valor), "novo_fim": a.novo_fim}
                     for a in c.aditivos],
        "empenhos": [{"id": e.id, "ano": e.ano, "numero": e.numero, "data": e.data,
                      "codigo_secretaria": e.codigo_secretaria, "natureza": e.natureza,
                      "observacao": e.observacao, "valor": _num(e.valor)} for e in c.empenhos],
        "observacao": "Os totais sao os informados pelo Portal. A soma dos empenhos e dos aditivos "
                      "pode ser diferente e nao deve substitui-los.",
    }


def listar_licitacoes(db, *, termo=None, ano=None, modalidade=None, limite=50, inicio=0) -> dict:
    item = models.Licitacao
    consulta = db.query(item)
    if termo:
        consulta = _filtrar_termo(consulta, item.texto_busca, termo)
    if ano:
        consulta = consulta.filter(item.ano == ano)
    if modalidade:
        consulta = consulta.filter(item.codigo_modalidade == modalidade)
    pagina = consulta.order_by(item.ano.desc(), item.codigo_modalidade, item.numero.desc())
    return {"total": consulta.count(),
            "itens": [resumo_licitacao(x) for x in pagina.offset(inicio).limit(limite)]}


def ficha_licitacao(db, licitacao_id):
    item = db.get(models.Licitacao, licitacao_id)
    if item is None:
        return None
    contratos = _com_relacoes(db.query(models.Contrato)).filter_by(licitacao_id=item.id).order_by(models.Contrato.id)
    return {**resumo_licitacao(item), "contratos": [resumo_contrato(c) for c in contratos]}


def listar_fornecedores(db, *, termo=None, limite=50, inicio=0) -> dict:
    f, c = models.Fornecedor, models.Contrato
    consulta = db.query(f)
    if termo:
        consulta = _filtrar_termo(consulta, f.nome_normalizado, termo)
    valor = func.sum(c.valor_atual)
    linhas = (
        consulta.join(c, c.fornecedor_id == f.id).group_by(f.id)
        .with_entities(f.id, f.nome, func.count(c.id), valor, func.sum(c.valor_empenhado))
        .order_by(valor.desc(), f.id).offset(inicio).limit(limite)
    )
    return {"total": consulta.count(), "itens": [
        {"id": i, "nome": nome, "contratos": n, "valor_atual": _num(atual), "valor_empenhado": _num(empenhado)}
        for i, nome, n, atual, empenhado in linhas]}


def ficha_fornecedor(db, fornecedor_id):
    f = db.get(models.Fornecedor, fornecedor_id)
    if f is None:
        return None
    contratos = listar_contratos(db, fornecedor=f.id, limite=1000)
    return {"id": f.id, "nome": f.nome, "total_contratos": contratos["total"],
            "valor_atual": contratos["valor_atual"], "valor_empenhado": contratos["valor_empenhado"],
            "contratos": contratos["itens"]}


def contratos_por_grupos(db, grupos, ano=None) -> list:
    """Contratos em que cada grupo de sinonimos aparece no objeto, fornecedor ou secretaria."""
    consulta = _com_relacoes(db.query(models.Contrato))
    if ano:
        consulta = consulta.filter(models.Contrato.ano == ano)
    achados = []
    for c in consulta.order_by(models.Contrato.id) if grupos else ():
        texto = f"{c.texto_busca} {normalize_text(' '.join(s.secretaria or '' for s in c.secretarias))}"
        if all(any(palavra in texto for palavra in grupo) for grupo in grupos):
            achados.append(c)
    return achados
