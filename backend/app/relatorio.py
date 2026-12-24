"""Relatorio de qualidade de cada rodada."""
import json
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import func, text

from app.database.database import DEFAULT_DB_PATH, engine
from app.models import models

ORDEM_STATUS = {"reconciliado": 0, "parcial": 1, "divergente": 2}


def _reconciliacoes(db) -> dict:
    return {
        f"{r.modulo} {r.ano}" + (f"/{r.mes:02d}" if r.mes else ""): {
            "status": r.status,
            "diferenca": float(r.diferenca_absoluta) if r.diferenca_absoluta is not None else None,
        }
        for r in db.query(models.ReconciliacaoFinanceira).order_by(
            models.ReconciliacaoFinanceira.modulo,
            models.ReconciliacaoFinanceira.ano,
            models.ReconciliacaoFinanceira.mes,
        )
    }


def _coletas_limitadas(db) -> list:
    """Categorias em que o limite de registros cortou a ultima coleta do ano."""
    snap = models.ColetaSnapshot
    ultimos = db.query(func.max(snap.id)).group_by(snap.categoria, snap.ano)
    return [
        f"{s.categoria} {s.ano}: {s.motivo_incompletude}"
        for s in db.query(snap).filter(snap.id.in_(ultimos)).order_by(snap.categoria, snap.ano)
        if "limite_aplicado" in (s.motivo_incompletude or "")
    ]


def gerar(db, coletas=(), tratamento=None) -> dict:
    doc = models.DocumentoBruto
    anterior = db.query(models.Execucao).order_by(models.Execucao.id.desc()).first()
    anterior = json.loads(anterior.relatorio_json) if anterior else {}

    documentos = {
        fonte: {"total": total, "primeiro_ano": int(primeiro) if primeiro else None}
        for fonte, total, primeiro in db.query(
            doc.fonte, func.count(doc.id), func.min(func.strftime("%Y", doc.data_publicacao))
        ).group_by(doc.fonte)
    }
    primeiro_portal = db.query(func.min(models.RawPortalResponse.ano)).filter(
        models.RawPortalResponse.passou_validacao.is_(True)
    ).scalar()
    if "portal_transparencia" in documentos:
        documentos["portal_transparencia"]["primeiro_ano"] = primeiro_portal

    paginas, tamanho = db.execute(text("PRAGMA page_count")).scalar(), db.execute(text("PRAGMA page_size")).scalar()
    relatorio = {
        "gerado_em": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "coletas": [vars(c) for c in coletas],
        "tratamento": tratamento or {},
        "documentos": documentos,
        "sem_texto": [
            {"titulo": d.titulo, "url": d.url_origem}
            for d in db.query(doc).filter(doc.tem_texto.is_(False)).order_by(doc.id)
        ],
        "por_mandato": {
            mandato or "sem data": total for mandato, total in db.execute(text(
                "SELECT mandato, count(*) FROM vw_documentos_mandato GROUP BY mandato ORDER BY mandato"
            ))
        },
        "reconciliacao": _reconciliacoes(db),
        "coletas_limitadas": _coletas_limitadas(db),
        "camara": {
            nome: db.query(func.count()).select_from(tabela).scalar()
            for nome, tabela in (("sessões", models.Sessao), ("votações", models.Votacao), ("votos", models.Voto),
                                 ("proposições", models.Proposicao), ("vereadores", models.Vereador))
        },
        "tamanho_mb": round(paginas * tamanho / 1e6, 1),
    }
    relatorio["mudancas"] = _mudancas(anterior, relatorio)
    relatorio["alertas"] = _alertas(anterior, relatorio)
    return relatorio


def _mudancas(anterior, atual) -> list:
    if not anterior:
        return ["Primeira rodada registrada."]
    mudancas = []
    for fonte, dados in atual["documentos"].items():
        diferenca = dados["total"] - anterior["documentos"].get(fonte, {}).get("total", 0)
        if diferenca:
            mudancas.append(f"{fonte}: {diferenca:+d} documento(s)")
    for nome, total in atual["camara"].items():
        diferenca = total - anterior.get("camara", {}).get(nome, 0)
        if diferenca:
            mudancas.append(f"Câmara, {nome}: {diferenca:+d}")
    for chave, dados in atual["reconciliacao"].items():
        antes = anterior["reconciliacao"].get(chave)
        if antes and antes["status"] != dados["status"]:
            mudancas.append(f"{chave}: {antes['status']} -> {dados['status']}")
    return mudancas or ["Nada mudou desde a rodada anterior."]


def _meses_diferem(dados) -> bool:
    return dados["status"] == "sem_total_oficial" and abs(dados["diferenca"] or 0) > 0.01


def _alertas(anterior, atual) -> list:
    """O que merece aviso. Um bloqueio ja conhecido aparece no relatorio, mas nao alerta todo dia."""
    ja_bloqueadas = {c["fonte"] for c in anterior.get("coletas", []) if c["status"] == "bloqueado"}
    alertas = []
    for coleta in atual["coletas"]:
        if coleta["status"] == "sucesso":
            continue
        if coleta["status"] == "bloqueado" and coleta["fonte"] in ja_bloqueadas:
            continue
        alertas.append(f"{coleta['fonte']}: {coleta['status']}")
    if atual["tratamento"].get("erros"):
        alertas.append(f"tratamento: {len(atual['tratamento']['erros'])} erro(s)")
    for chave, dados in atual["reconciliacao"].items():
        antes = anterior.get("reconciliacao", {}).get(chave)
        if antes and ORDEM_STATUS.get(dados["status"], 1) > ORDEM_STATUS.get(antes["status"], 1):
            alertas.append(f"reconciliacao piorou em {chave}: {antes['status']} -> {dados['status']}")
        if _meses_diferem(dados) and not (antes and _meses_diferem(antes)):
            alertas.append(f"soma dos meses difere do ano em {chave}: R$ {dados['diferenca']:,.2f}")
    return alertas


def em_markdown(r: dict) -> str:
    linhas = [f"# Relatório de qualidade — {r['gerado_em']}", ""]

    def secao(titulo, itens, vazio="Nenhum."):
        linhas.extend([f"## {titulo}", ""])
        linhas.extend([f"- {item}" for item in itens] or [vazio])
        linhas.append("")

    secao("Alertas", r["alertas"])
    if r["coletas"]:
        linhas.extend(["## Coleta por fonte", "", "| Fonte | Status | Novos | Atualizados | Erros |",
                       "|---|---|---|---|---|"])
        for c in r["coletas"]:
            linhas.append(f"| {c['fonte']} | {c['status']} | {c['novos']} | {c['atualizados']} | {len(c['erros'])} |")
        linhas.append("")
        secao("Erros da coleta", [f"{c['fonte']}: {e}" for c in r["coletas"] for e in c["erros"]])
    secao("O que mudou", r["mudancas"])
    secao("Erros do tratamento", r["tratamento"].get("erros", []))
    secao("Períodos não reconciliados", [
        f"{chave}: **{d['status']}**" + (f" (diferença de R$ {d['diferenca']:,.2f})" if d["diferenca"] else "")
        for chave, d in r["reconciliacao"].items() if d["status"] != "reconciliado"
    ])
    meses = [(chave.split()[1][:4], d) for chave, d in r["reconciliacao"].items()
             if d["status"] == "sem_total_oficial" and d["diferenca"] is not None]
    if meses:
        secao("Soma dos meses e valor do ano (despesa paga)", [
            f"{ano}: " + (f"difere em R$ {d['diferenca']:,.2f}" if _meses_diferem(d) else "confere") for ano, d in meses])
    secao("Coletas cortadas pelo limite de registros", r["coletas_limitadas"])
    secao("PDFs sem texto (escaneados)", [f"[{d['titulo']}]({d['url']})" for d in r["sem_texto"]])
    secao("Acervo", [
        f"{fonte}: {d['total']} documento(s), desde {d['primeiro_ano'] or 'data desconhecida'}"
        for fonte, d in r["documentos"].items()
    ] + [f"Mandato {m}: {t} documento(s)" for m, t in r["por_mandato"].items()]
      + [f"Câmara, {nome}: {total}" for nome, total in r["camara"].items()]
      + [f"Tamanho do banco: {r['tamanho_mb']} MB"])
    return "\n".join(linhas)


def salvar(db, relatorio: dict, pasta: Path = None) -> Path:
    # Ao lado do banco em uso.
    em_arquivo = engine.url.database not in (None, "", ":memory:")
    pasta = pasta or (Path(engine.url.database).parent if em_arquivo else DEFAULT_DB_PATH.parent)
    pasta.mkdir(parents=True, exist_ok=True)
    conteudo = json.dumps(relatorio, ensure_ascii=False, indent=2)
    db.add(models.Execucao(relatorio_json=conteudo))
    db.commit()
    (pasta / "relatorio.json").write_text(conteudo, encoding="utf-8")
    (pasta / "relatorio.md").write_text(em_markdown(relatorio), encoding="utf-8")
    return pasta / "relatorio.md"
