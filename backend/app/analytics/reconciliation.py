import argparse
import json
import logging
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Dict, Iterable, List, Optional, Tuple

from sqlalchemy.orm import Session

from app.database.database import SessionLocal
from app.models import models

logger = logging.getLogger(__name__)

SUPPORTED_MODULES = {"despesa_secretaria", "receita_classificacao"}
TOLERANCIA_RECONCILIACAO = Decimal("0.01")


def _to_decimal(value):
    if value is None:
        return None
    if isinstance(value, Decimal):
        return value
    try:
        return Decimal(str(value))
    except Exception:
        return None


def _sum_decimal(values: Iterable[Optional[Decimal]]) -> Optional[Decimal]:
    total = Decimal("0")
    found = False
    for value in values:
        parsed = _to_decimal(value)
        if parsed is None:
            continue
        total += parsed
        found = True
    return total if found else None


def _merge_levels(levels: Iterable[str]) -> str:
    normalized = [str(level or "").strip().lower() for level in levels if str(level or "").strip()]
    if not normalized:
        return "parcial"
    if "inseguro_para_soma" in normalized:
        return "inseguro_para_soma"
    if "parcial" in normalized:
        return "parcial"
    return "consolidado"


def reconcile_financial_values(
    *,
    valor_mensal_coletado,
    valor_anual_por_soma_mensal,
    valor_total_oficial,
    seguro_para_soma,
    possui_dados_parciais=False,
):
    mensal = _to_decimal(valor_mensal_coletado)
    anual_soma = _to_decimal(valor_anual_por_soma_mensal)
    oficial = _to_decimal(valor_total_oficial)

    if not seguro_para_soma:
        return {
            "status": "inseguro_para_soma",
            "diferenca_absoluta": None,
            "diferenca_percentual": None,
            "observacoes": ["soma bloqueada por regra de confiabilidade"],
            "valor_mensal_coletado": mensal,
            "valor_anual_por_soma_mensal": anual_soma,
            "valor_total_oficial": oficial,
        }

    if oficial is None:
        return {
            "status": "sem_total_oficial",
            "diferenca_absoluta": None,
            "diferenca_percentual": None,
            "observacoes": ["nao existe total oficial confiavel para reconciliar"],
            "valor_mensal_coletado": mensal,
            "valor_anual_por_soma_mensal": anual_soma,
            "valor_total_oficial": oficial,
        }

    if possui_dados_parciais:
        return {
            "status": "parcial",
            "diferenca_absoluta": None,
            "diferenca_percentual": None,
            "observacoes": ["dados parciais na origem impedem reconciliacao conclusiva"],
            "valor_mensal_coletado": mensal,
            "valor_anual_por_soma_mensal": anual_soma,
            "valor_total_oficial": oficial,
        }

    if anual_soma is None:
        return {
            "status": "parcial",
            "diferenca_absoluta": None,
            "diferenca_percentual": None,
            "observacoes": ["soma mensal incompleta para reconciliacao"],
            "valor_mensal_coletado": mensal,
            "valor_anual_por_soma_mensal": anual_soma,
            "valor_total_oficial": oficial,
        }

    diff = anual_soma - oficial
    if oficial == 0:
        diff_pct = None
    else:
        diff_pct = (diff / oficial) * Decimal("100")

    status = "reconciliado" if abs(diff) <= TOLERANCIA_RECONCILIACAO else "divergente"
    return {
        "status": status,
        "diferenca_absoluta": diff,
        "diferenca_percentual": diff_pct,
        "observacoes": [],
        "valor_mensal_coletado": mensal,
        "valor_anual_por_soma_mensal": anual_soma,
        "valor_total_oficial": oficial,
    }


def _module_fields(modulo: str) -> Tuple[str, str]:
    if modulo == "despesa_secretaria":
        return "valor_pago_coletado", "total_pago"
    if modulo == "receita_classificacao":
        return "valor_arrecadado_coletado", "total_arrecadado"
    raise ValueError(f"Modulo nao suportado para reconciliacao: {modulo}")


def _annual_context(
    db: Session,
    ano: int,
    modulo: str,
    *,
    mes_inicial: Optional[int] = None,
    mes_final: Optional[int] = None,
    granularidade: Optional[str] = None,
) -> Dict[str, object]:
    collected_field, total_field = _module_fields(modulo)
    annual_rows = db.query(models.IndicadorFinanceiroMensal).filter(
        models.IndicadorFinanceiroMensal.ano == ano,
        models.IndicadorFinanceiroMensal.modulo == modulo,
    ).all()
    if mes_inicial is not None:
        annual_rows = [row for row in annual_rows if row.mes_inicial == int(mes_inicial)]
    if mes_final is not None:
        annual_rows = [row for row in annual_rows if row.mes_final == int(mes_final)]
    if granularidade:
        annual_rows = [row for row in annual_rows if str(row.granularidade or "") == str(granularidade)]

    annual_sum = _sum_decimal(getattr(row, collected_field, None) for row in annual_rows)
    official_total = _sum_decimal(
        getattr(row, total_field, None)
        for row in annual_rows
        if bool(row.totais_consolidados) and getattr(row, total_field, None) is not None
    )
    merged_level = _merge_levels(getattr(row, "nivel_confiabilidade", None) for row in annual_rows)
    return {
        "rows": annual_rows,
        "annual_sum": annual_sum,
        "official_total": official_total,
        "merged_level": merged_level,
    }


def _comparar_com_meses(db: Session, ano: int, linhas) -> Optional[Dict[str, object]]:
    """Soma dos meses contra o valor do ano, os dois do mesmo portal: mostra coerencia, nao e total oficial."""
    meses = db.query(models.DespesaMensal).filter_by(ano=ano).all()
    if not meses:
        return None
    coleta = meses[0].coletado_em
    numeros = {m.mes for m in meses}
    if numeros != set(range(1, max(numeros) + 1)):
        return None
    if coleta.year == ano:
        # O ano corrente muda todo dia: so vale comparar o que foi lido na mesma coleta.
        anual = linhas[0].fonte_snapshot
        if anual is None or abs(anual.criado_em - coleta) > timedelta(hours=2):
            return None
    elif len(numeros) != 12:
        return None
    somas, observacoes = {}, []
    for campo in ("pago", "empenhado", "liquidado"):
        somas[campo] = _sum_decimal(getattr(m, f"valor_{campo}") for m in meses)
        anual = _sum_decimal(getattr(r, f"valor_{campo}_coletado") for r in linhas)
        diferenca = None if anual is None else somas[campo] - anual
        if diferenca is None or abs(diferenca) > TOLERANCIA_RECONCILIACAO:
            observacoes.append(f"{campo}: soma dos meses difere do ano em {diferenca}")
        if campo == "pago":
            diferenca_paga, anual_pago = diferenca, anual
    if diferenca_paga is None:
        return None
    return {
        "soma": somas["pago"],
        "diferenca": diferenca_paga,
        "percentual": diferenca_paga / anual_pago * 100 if anual_pago else None,
        "observacoes": observacoes or ["soma dos meses igual ao ano em empenhado, liquidado e pago"],
    }


def _upsert_reconciliacao(
    db: Session,
    *,
    ano: int,
    mes: Optional[int],
    modulo: str,
    payload: Dict[str, object],
) -> str:
    query = db.query(models.ReconciliacaoFinanceira).filter(
        models.ReconciliacaoFinanceira.ano == ano,
        models.ReconciliacaoFinanceira.modulo == modulo,
    )
    if mes is None:
        query = query.filter(models.ReconciliacaoFinanceira.mes.is_(None))
    else:
        query = query.filter(models.ReconciliacaoFinanceira.mes == mes)
    existing = query.first()

    if existing:
        existing.valor_mensal_coletado = payload.get("valor_mensal_coletado")
        existing.valor_anual_por_soma_mensal = payload.get("valor_anual_por_soma_mensal")
        existing.valor_total_oficial = payload.get("valor_total_oficial")
        existing.diferenca_absoluta = payload.get("diferenca_absoluta")
        existing.diferenca_percentual = payload.get("diferenca_percentual")
        existing.status = payload.get("status")
        existing.observacoes = payload.get("observacoes")
        existing.data_reconciliacao = payload.get("data_reconciliacao")
        existing.mes_inicial = payload.get("mes_inicial")
        existing.mes_final = payload.get("mes_final")
        existing.data_inicio = payload.get("data_inicio")
        existing.data_fim = payload.get("data_fim")
        existing.granularidade = payload.get("granularidade")
        return "atualizado"

    db.add(models.ReconciliacaoFinanceira(
        ano=ano,
        mes=mes,
        modulo=modulo,
        valor_mensal_coletado=payload.get("valor_mensal_coletado"),
        valor_anual_por_soma_mensal=payload.get("valor_anual_por_soma_mensal"),
        valor_total_oficial=payload.get("valor_total_oficial"),
        diferenca_absoluta=payload.get("diferenca_absoluta"),
        diferenca_percentual=payload.get("diferenca_percentual"),
        status=payload.get("status"),
        observacoes=payload.get("observacoes"),
        data_reconciliacao=payload.get("data_reconciliacao"),
        mes_inicial=payload.get("mes_inicial"),
        mes_final=payload.get("mes_final"),
        data_inicio=payload.get("data_inicio"),
        data_fim=payload.get("data_fim"),
        granularidade=payload.get("granularidade"),
    ))
    return "criado"


def gerar_reconciliacao_financeira(
    db: Session,
    ano: Optional[int] = None,
    mes: Optional[int] = None,
    modulo: Optional[str] = None,
    mes_inicial: Optional[int] = None,
    mes_final: Optional[int] = None,
    granularidade: Optional[str] = None,
) -> Dict[str, object]:
    stats: Dict[str, object] = {
        "reconciliacoes_criadas": 0,
        "reconciliacoes_atualizadas": 0,
        "indicadores_processados": 0,
        "registros_ignorados": 0,
        "erros": 0,
        "observacoes": [],
    }

    modules = [modulo] if modulo else sorted(SUPPORTED_MODULES)
    for module_name in modules:
        if module_name not in SUPPORTED_MODULES:
            stats["registros_ignorados"] = int(stats["registros_ignorados"]) + 1
            stats["observacoes"].append(f"modulo_ignorado={module_name}")
            continue

        base_query = db.query(models.IndicadorFinanceiroMensal).filter(
            models.IndicadorFinanceiroMensal.modulo == module_name,
        )
        if ano is not None:
            base_query = base_query.filter(models.IndicadorFinanceiroMensal.ano == ano)
        if mes is not None:
            base_query = base_query.filter(models.IndicadorFinanceiroMensal.mes == mes)
        if mes_inicial is not None:
            base_query = base_query.filter(models.IndicadorFinanceiroMensal.mes_inicial == int(mes_inicial))
        if mes_final is not None:
            base_query = base_query.filter(models.IndicadorFinanceiroMensal.mes_final == int(mes_final))
        if granularidade:
            base_query = base_query.filter(models.IndicadorFinanceiroMensal.granularidade == str(granularidade))
        candidates = base_query.all()
        stats["indicadores_processados"] = int(stats["indicadores_processados"]) + len(candidates)
        if not candidates:
            continue

        grouped: Dict[Tuple[int, int], List[models.IndicadorFinanceiroMensal]] = {}
        for item in candidates:
            if item.ano is None or item.mes is None:
                stats["registros_ignorados"] = int(stats["registros_ignorados"]) + 1
                continue
            grouped.setdefault((int(item.ano), int(item.mes)), []).append(item)

        for (group_year, group_month), monthly_rows in grouped.items():
            try:
                collected_field, _ = _module_fields(module_name)
                monthly_value = _sum_decimal(getattr(row, collected_field, None) for row in monthly_rows)
                if monthly_value is None:
                    stats["registros_ignorados"] = int(stats["registros_ignorados"]) + 1
                    continue

                annual_ctx = _annual_context(db, group_year, module_name)
                if mes_inicial is not None or mes_final is not None or granularidade:
                    annual_ctx = _annual_context(
                        db,
                        group_year,
                        module_name,
                        mes_inicial=mes_inicial,
                        mes_final=mes_final,
                        granularidade=granularidade,
                    )
                merged_level = _merge_levels(
                    [annual_ctx["merged_level"], _merge_levels(row.nivel_confiabilidade for row in monthly_rows)]
                )

                recon_result = reconcile_financial_values(
                    valor_mensal_coletado=monthly_value,
                    valor_anual_por_soma_mensal=annual_ctx["annual_sum"],
                    valor_total_oficial=annual_ctx["official_total"],
                    seguro_para_soma=merged_level != "inseguro_para_soma",
                    possui_dados_parciais=merged_level == "parcial",
                )

                # Obter os metadados de período
                first_row = monthly_rows[0]
                m_inicial = getattr(first_row, "mes_inicial", None)
                m_final = getattr(first_row, "mes_final", None)
                d_inicio = getattr(first_row, "data_inicio", None)
                d_fim = getattr(first_row, "data_fim", None)
                gran = getattr(first_row, "granularidade", "mensal")

                observations = list(recon_result.get("observacoes", []))
                observations.append(f"nivel_confiabilidade_origem={merged_level}")
                if module_name == "despesa_secretaria" and gran == "anual" and recon_result["status"] == "sem_total_oficial":
                    meses = _comparar_com_meses(db, group_year, monthly_rows)
                    if meses:
                        recon_result.update(valor_anual_por_soma_mensal=meses["soma"],
                                            diferenca_absoluta=meses["diferenca"],
                                            diferenca_percentual=meses["percentual"])
                        observations.extend(meses["observacoes"])
                payload = {
                    "valor_mensal_coletado": recon_result.get("valor_mensal_coletado"),
                    "valor_anual_por_soma_mensal": recon_result.get("valor_anual_por_soma_mensal"),
                    "valor_total_oficial": recon_result.get("valor_total_oficial"),
                    "diferenca_absoluta": recon_result.get("diferenca_absoluta"),
                    "diferenca_percentual": recon_result.get("diferenca_percentual"),
                    "status": recon_result.get("status"),
                    "observacoes": "; ".join([obs for obs in observations if obs]).strip() or None,
                    "data_reconciliacao": datetime.utcnow(),
                    "mes_inicial": m_inicial,
                    "mes_final": m_final,
                    "data_inicio": d_inicio,
                    "data_fim": d_fim,
                    "granularidade": gran,
                }
                outcome = _upsert_reconciliacao(
                    db,
                    ano=group_year,
                    mes=group_month,
                    modulo=module_name,
                    payload=payload,
                )
                if outcome == "criado":
                    stats["reconciliacoes_criadas"] = int(stats["reconciliacoes_criadas"]) + 1
                else:
                    stats["reconciliacoes_atualizadas"] = int(stats["reconciliacoes_atualizadas"]) + 1
            except Exception as exc:
                db.rollback()
                stats["erros"] = int(stats["erros"]) + 1
                stats["observacoes"].append(
                    f"erro_reconciliacao ano={group_year} mes={group_month} modulo={module_name}: {exc}"
                )
                logger.error(
                    "Erro na reconciliacao ano=%s mes=%s modulo=%s: %s",
                    group_year,
                    group_month,
                    module_name,
                    exc,
                    exc_info=True,
                )

    db.commit()
    return stats


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Gera reconciliacao financeira mensal/anual a partir do Gold.")
    parser.add_argument("--ano", type=int, default=None)
    parser.add_argument("--mes", type=int, default=None)
    parser.add_argument("--modulo", type=str, default=None, choices=sorted(SUPPORTED_MODULES))
    return parser


def main() -> None:
    parser = _build_parser()
    args = parser.parse_args()
    db = SessionLocal()
    try:
        result = gerar_reconciliacao_financeira(
            db,
            ano=args.ano,
            mes=args.mes,
            modulo=args.modulo,
        )
        print(json.dumps(result, ensure_ascii=False, default=str))
    finally:
        db.close()


if __name__ == "__main__":
    main()
