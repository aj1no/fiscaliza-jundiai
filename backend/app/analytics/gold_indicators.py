import argparse
import json
import logging
import re
import unicodedata
from datetime import datetime
from decimal import Decimal
from typing import Dict, Iterable, List, Optional, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database.database import SessionLocal
from app.models import models

logger = logging.getLogger(__name__)

ALLOWED_LEVELS = {"consolidado", "parcial", "inseguro_para_soma"}
MODULO_DESPESA = "despesa_secretaria"
MODULO_RECEITA = "receita_classificacao"

RECEITA_TOTAL_ORCAMENTARIA = "total_receita_orcamentaria"
RECEITA_TOTAL_EXTRA_ORCAMENTARIA = "total_receita_extra_orcamentaria"
RECEITA_TOTAL_GERAL = "total_geral_das_receitas"


def _normalize_level(value: Optional[str]) -> str:
    level = str(value or "").strip().lower()
    if level in ALLOWED_LEVELS:
        return level
    return "parcial"


def _merge_levels(levels: Iterable[str]) -> str:
    values = [_normalize_level(item) for item in levels]
    if not values:
        return "parcial"
    if "inseguro_para_soma" in values:
        return "inseguro_para_soma"
    if "parcial" in values:
        return "parcial"
    return "consolidado"


def _sum_decimal(values: Iterable[Optional[Decimal]]) -> Optional[Decimal]:
    total = Decimal("0")
    found = False
    for value in values:
        if value is None:
            continue
        total += Decimal(value)
        found = True
    return total if found else None


def _normalize_text_token(value: Optional[str]) -> str:
    text = str(value or "")
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    text = re.sub(r"\s+", " ", text).strip().upper()
    return text


def _tipo_is_total(categoria: Optional[str]) -> bool:
    token = str(categoria or "").strip().replace(",", ".")
    if not token:
        return False
    if token.startswith("tipo=3::"):
        return True
    if token.endswith(".0"):
        token = token[:-2]
    return token == "3"


def _detect_receita_total_kind(item: models.ReceitaNormalizada) -> Optional[str]:
    categoria = str(getattr(item, "categoria", "") or "").strip().lower()
    if categoria.startswith("tipo=3::"):
        return categoria.split("::", 1)[1]
    observations = str(getattr(item, "observacoes", "") or "").lower()
    if "linha_total_oficial=total_receita_orcamentaria" in observations:
        return RECEITA_TOTAL_ORCAMENTARIA
    if "linha_total_oficial=total_receita_extra_orcamentaria" in observations:
        return RECEITA_TOTAL_EXTRA_ORCAMENTARIA
    if "linha_total_oficial=total_geral_das_receitas" in observations:
        return RECEITA_TOTAL_GERAL
    if not _tipo_is_total(getattr(item, "categoria", None)):
        return None

    descricao = _normalize_text_token(getattr(item, "descricao", None))
    if "TOTAL RECEITA ORCAMENTARIA" in descricao:
        return RECEITA_TOTAL_ORCAMENTARIA
    if "TOTAL RECEITA EXTRA" in descricao and "ORCAMENTARIA" in descricao:
        return RECEITA_TOTAL_EXTRA_ORCAMENTARIA
    if "TOTAL GERAL DAS RECEITAS" in descricao:
        return RECEITA_TOTAL_GERAL
    return None


def _fmt_money(value: Optional[Decimal]) -> str:
    if value is None:
        return "null"
    return f"{Decimal(value):.2f}"


def _is_despesa_total_row(secretaria: Optional[str]) -> bool:
    token = _normalize_text_token(secretaria)
    if "TOTAL" not in token:
        return False
    return any(marker in token for marker in ("DESPESA", "PAGO", "GERAL"))


def _latest_snapshot_id(db: Session, categoria: str, ano: int, mes: int) -> Optional[int]:
    snapshot = db.query(models.ColetaSnapshot).filter(
        models.ColetaSnapshot.fonte == "portal_transparencia",
        models.ColetaSnapshot.categoria == categoria,
        models.ColetaSnapshot.ano == ano,
        models.ColetaSnapshot.mes == mes,
    ).order_by(models.ColetaSnapshot.criado_em.desc()).first()
    if snapshot:
        return snapshot.id

    fallback = db.query(models.ColetaSnapshot).filter(
        models.ColetaSnapshot.fonte == "portal_transparencia",
        models.ColetaSnapshot.categoria == categoria,
        models.ColetaSnapshot.ano == ano,
        models.ColetaSnapshot.mes.is_(None),
    ).order_by(models.ColetaSnapshot.criado_em.desc()).first()
    return fallback.id if fallback else None


def _infer_effective_month(
    *,
    row_month: Optional[int],
    row_month_final: Optional[int],
    row_granularity: Optional[str],
    requested_month: Optional[int],
) -> Optional[int]:
    if row_month is not None:
        return int(row_month)
    if requested_month is not None:
        return int(requested_month)
    gran = str(row_granularity or "").strip().lower()
    if row_month_final is not None:
        return int(row_month_final)
    if gran == "anual":
        return 12
    # Compatibilidade com Silver legado (antes da governanca de periodo):
    # havia registros com granularidade default "mensal", mas sem mes definido.
    # Nesses casos tratamos como fechamento anual (mes 12) para nao perder o ano no Gold.
    if gran in {"mensal", ""} and requested_month is None:
        return 12
    return None


def _build_period_snapshot_key(row, effective_month: int) -> Tuple[int, int, Optional[int], Optional[int], str]:
    return (
        int(getattr(row, "ano")),
        int(effective_month),
        getattr(row, "mes_inicial", None),
        getattr(row, "mes_final", None),
        str(getattr(row, "granularidade", "") or ""),
    )


def _keep_latest_snapshot_rows(rows_with_month: List[Tuple[object, int]]) -> Tuple[List[Tuple[object, int]], int]:
    """
    Evita dupla contagem entre snapshots do mesmo periodo:
    - quando existem multiplos RAWs para o mesmo periodo, mantem apenas o RAW mais recente;
    - preserva linhas sem raw_response_id apenas quando nao ha RAW identificado no periodo.
    """
    latest_raw_by_period: Dict[Tuple[int, int, Optional[int], Optional[int], str], int] = {}
    for row, effective_month in rows_with_month:
        raw_id = getattr(row, "raw_response_id", None)
        if raw_id is None:
            continue
        key = _build_period_snapshot_key(row, effective_month)
        current = latest_raw_by_period.get(key)
        if current is None or int(raw_id) > current:
            latest_raw_by_period[key] = int(raw_id)

    filtered: List[Tuple[object, int]] = []
    dropped = 0
    for row, effective_month in rows_with_month:
        key = _build_period_snapshot_key(row, effective_month)
        expected_raw_id = latest_raw_by_period.get(key)
        row_raw_id = getattr(row, "raw_response_id", None)
        if expected_raw_id is None:
            filtered.append((row, effective_month))
            continue
        if row_raw_id is not None and int(row_raw_id) == expected_raw_id:
            filtered.append((row, effective_month))
            continue
        dropped += 1
    return filtered, dropped


def _fetch_receita_rows_for_period(
    db: Session,
    *,
    ano: Optional[int],
    mes: Optional[int],
    mes_inicial: Optional[int] = None,
    mes_final: Optional[int] = None,
    granularidade: Optional[str] = None,
) -> Tuple[List[models.ReceitaNormalizada], bool]:
    query = db.query(models.ReceitaNormalizada)
    if ano is not None:
        query = query.filter(models.ReceitaNormalizada.ano == ano)
    if mes_inicial is not None:
        query = query.filter(models.ReceitaNormalizada.mes_inicial == int(mes_inicial))
    if mes_final is not None:
        query = query.filter(models.ReceitaNormalizada.mes_final == int(mes_final))
    if granularidade:
        query = query.filter(models.ReceitaNormalizada.granularidade == str(granularidade))

    if mes is None:
        return query.all(), False

    rows_mes = query.filter(models.ReceitaNormalizada.mes == mes).all()
    if rows_mes:
        return rows_mes, False

    # Fallback seguro: quando nao houver Silver mensal para o periodo solicitado,
    # usa Silver anual (mes nulo) do mesmo ano apenas para preencher o periodo
    # explicitamente requisitado.
    rows_annual = query.filter(models.ReceitaNormalizada.mes.is_(None)).all()
    return rows_annual, True


def _upsert_indicator(
    db: Session,
    *,
    ano: int,
    mes: int,
    modulo: str,
    secretaria: Optional[str],
    payload: Dict[str, Optional[Decimal]],
    nivel_confiabilidade: str,
    totais_consolidados: bool,
    fonte_snapshot_id: Optional[int],
    observacoes: List[str],
    mes_inicial: Optional[int] = None,
    mes_final: Optional[int] = None,
    granularidade: Optional[str] = None,
    data_inicio: Optional[datetime] = None,
    data_fim: Optional[datetime] = None,
) -> str:
    secretaria_key = (secretaria or "__GERAL__").strip()
    query = db.query(models.IndicadorFinanceiroMensal).filter(
        models.IndicadorFinanceiroMensal.ano == ano,
        models.IndicadorFinanceiroMensal.mes == mes,
        models.IndicadorFinanceiroMensal.modulo == modulo,
        func.coalesce(models.IndicadorFinanceiroMensal.secretaria, "__GERAL__") == secretaria_key,
    )
    existing = query.first()

    if existing:
        existing.valor_empenhado_coletado = payload.get("valor_empenhado_coletado")
        existing.valor_liquidado_coletado = payload.get("valor_liquidado_coletado")
        existing.valor_pago_coletado = payload.get("valor_pago_coletado")
        existing.valor_previsto_coletado = payload.get("valor_previsto_coletado")
        existing.valor_arrecadado_coletado = payload.get("valor_arrecadado_coletado")
        existing.total_empenhado = payload.get("total_empenhado")
        existing.total_liquidado = payload.get("total_liquidado")
        existing.total_pago = payload.get("total_pago")
        existing.total_arrecadado = payload.get("total_arrecadado")
        existing.totais_consolidados = bool(totais_consolidados)
        existing.nivel_confiabilidade = nivel_confiabilidade
        existing.fonte_snapshot_id = fonte_snapshot_id
        existing.observacoes = "; ".join(observacoes)[:3000] if observacoes else None
        existing.data_atualizacao = datetime.utcnow()
        existing.mes_inicial = mes_inicial
        existing.mes_final = mes_final
        existing.granularidade = granularidade
        existing.data_inicio = data_inicio
        existing.data_fim = data_fim
        return "atualizado"

    db.add(models.IndicadorFinanceiroMensal(
        ano=ano,
        mes=mes,
        modulo=modulo,
        secretaria=secretaria,
        valor_empenhado_coletado=payload.get("valor_empenhado_coletado"),
        valor_liquidado_coletado=payload.get("valor_liquidado_coletado"),
        valor_pago_coletado=payload.get("valor_pago_coletado"),
        valor_previsto_coletado=payload.get("valor_previsto_coletado"),
        valor_arrecadado_coletado=payload.get("valor_arrecadado_coletado"),
        total_empenhado=payload.get("total_empenhado"),
        total_liquidado=payload.get("total_liquidado"),
        total_pago=payload.get("total_pago"),
        total_arrecadado=payload.get("total_arrecadado"),
        totais_consolidados=bool(totais_consolidados),
        nivel_confiabilidade=nivel_confiabilidade,
        fonte_snapshot_id=fonte_snapshot_id,
        observacoes="; ".join(observacoes)[:3000] if observacoes else None,
        data_atualizacao=datetime.utcnow(),
        mes_inicial=mes_inicial,
        mes_final=mes_final,
        granularidade=granularidade,
        data_inicio=data_inicio,
        data_fim=data_fim,
    ))
    return "criado"


def _process_despesas(
    db: Session,
    *,
    ano: Optional[int],
    mes: Optional[int],
    mes_inicial: Optional[int],
    mes_final: Optional[int],
    granularidade: Optional[str],
    stats: Dict[str, object],
) -> None:
    query = db.query(models.DespesaNormalizada)
    if ano is not None:
        query = query.filter(models.DespesaNormalizada.ano == ano)
    if mes is not None:
        query = query.filter(models.DespesaNormalizada.mes == mes)
    if mes_inicial is not None:
        query = query.filter(models.DespesaNormalizada.mes_inicial == int(mes_inicial))
    if mes_final is not None:
        query = query.filter(models.DespesaNormalizada.mes_final == int(mes_final))
    if granularidade:
        query = query.filter(models.DespesaNormalizada.granularidade == str(granularidade))
    rows = query.all()
    stats["despesas_processadas"] = int(stats["despesas_processadas"]) + len(rows)

    rows_with_month: List[Tuple[models.DespesaNormalizada, int]] = []
    for row in rows:
        effective_month = _infer_effective_month(
            row_month=row.mes,
            row_month_final=getattr(row, "mes_final", None),
            row_granularity=getattr(row, "granularidade", None),
            requested_month=mes,
        )
        if row.ano is None or effective_month is None:
            stats["registros_ignorados"] = int(stats["registros_ignorados"]) + 1
            continue
        rows_with_month.append((row, int(effective_month)))

    filtered_rows, dropped = _keep_latest_snapshot_rows(rows_with_month)
    if dropped:
        stats["observacoes"].append(
            f"despesa: {dropped} linha(s) de snapshot antigo ignorada(s) para evitar dupla contagem"
        )

    grouped: Dict[Tuple[int, int, Optional[str]], List[models.DespesaNormalizada]] = {}
    for row, effective_month in filtered_rows:
        key = (int(row.ano), int(effective_month), row.secretaria)
        grouped.setdefault(key, []).append(row)

    for (grp_ano, grp_mes, grp_secretaria), items in grouped.items():
        valor_empenhado = _sum_decimal(item.valor_empenhado for item in items)
        valor_liquidado = _sum_decimal(item.valor_liquidado for item in items)
        valor_pago = _sum_decimal(item.valor_pago for item in items)
        if valor_empenhado is None and valor_liquidado is None and valor_pago is None:
            stats["registros_ignorados"] = int(stats["registros_ignorados"]) + 1
            continue

        level = _merge_levels(item.nivel_confiabilidade for item in items)
        is_total_row = _is_despesa_total_row(grp_secretaria)
        totals_consolidated = bool(
            is_total_row
            and level == "consolidado"
            and (valor_empenhado is not None or valor_liquidado is not None or valor_pago is not None)
        )
        if not totals_consolidated and level == "consolidado":
            level = "parcial"
        observations = []
        if not totals_consolidated:
            observations.append("indicador mensal de despesa parcial; totais oficiais nao preenchidos")
        elif is_total_row:
            observations.append("linha de TOTAL de despesa reconhecida para consolidacao oficial")

        payload = {
            "valor_empenhado_coletado": valor_empenhado,
            "valor_liquidado_coletado": valor_liquidado,
            "valor_pago_coletado": valor_pago,
            "valor_previsto_coletado": None,
            "valor_arrecadado_coletado": None,
            "total_empenhado": valor_empenhado if totals_consolidated else None,
            "total_liquidado": valor_liquidado if totals_consolidated else None,
            "total_pago": valor_pago if totals_consolidated else None,
            "total_arrecadado": None,
        }

        # Obter os metadados de período a partir do Silver record
        first_item = items[0]
        m_inicial = getattr(first_item, "mes_inicial", None)
        m_final = getattr(first_item, "mes_final", None)
        gran = getattr(first_item, "granularidade", "mensal")
        d_inicio = getattr(first_item, "data_inicio", None)
        d_fim = getattr(first_item, "data_fim", None)

        result = _upsert_indicator(
            db,
            ano=grp_ano,
            mes=grp_mes,
            modulo=MODULO_DESPESA,
            secretaria=grp_secretaria,
            payload=payload,
            nivel_confiabilidade=level,
            totais_consolidados=totals_consolidated,
            fonte_snapshot_id=_latest_snapshot_id(db, MODULO_DESPESA, grp_ano, grp_mes),
            observacoes=observations,
            mes_inicial=m_inicial,
            mes_final=m_final,
            granularidade=gran,
            data_inicio=d_inicio,
            data_fim=d_fim,
        )
        if result == "criado":
            stats["indicadores_criados"] = int(stats["indicadores_criados"]) + 1
        else:
            stats["indicadores_atualizados"] = int(stats["indicadores_atualizados"]) + 1


def _process_receitas(
    db: Session,
    *,
    ano: Optional[int],
    mes: Optional[int],
    mes_inicial: Optional[int],
    mes_final: Optional[int],
    granularidade: Optional[str],
    stats: Dict[str, object],
) -> None:
    rows, used_annual_fallback = _fetch_receita_rows_for_period(
        db,
        ano=ano,
        mes=mes,
        mes_inicial=mes_inicial,
        mes_final=mes_final,
        granularidade=granularidade,
    )
    stats["receitas_processadas"] = int(stats["receitas_processadas"]) + len(rows)

    rows_with_month: List[Tuple[models.ReceitaNormalizada, int]] = []
    for row in rows:
        if row.ano is None:
            stats["registros_ignorados"] = int(stats["registros_ignorados"]) + 1
            continue
        effective_month = _infer_effective_month(
            row_month=row.mes,
            row_month_final=getattr(row, "mes_final", None),
            row_granularity=getattr(row, "granularidade", None),
            requested_month=mes if used_annual_fallback else mes,
        )

        if effective_month is None:
            stats["registros_ignorados"] = int(stats["registros_ignorados"]) + 1
            continue
        rows_with_month.append((row, int(effective_month)))

    filtered_rows, dropped = _keep_latest_snapshot_rows(rows_with_month)
    if dropped:
        stats["observacoes"].append(
            f"receita: {dropped} linha(s) de snapshot antigo ignorada(s) para evitar dupla contagem"
        )

    grouped: Dict[Tuple[int, int], List[models.ReceitaNormalizada]] = {}
    for row, effective_month in filtered_rows:
        grouped.setdefault((int(row.ano), effective_month), []).append(row)

    for (grp_ano, grp_mes), items in grouped.items():
        total_orcamentaria_row: Optional[models.ReceitaNormalizada] = None
        total_extra_row: Optional[models.ReceitaNormalizada] = None
        total_geral_row: Optional[models.ReceitaNormalizada] = None
        for item in items:
            kind = _detect_receita_total_kind(item)
            if kind == RECEITA_TOTAL_ORCAMENTARIA and total_orcamentaria_row is None:
                total_orcamentaria_row = item
            elif kind == RECEITA_TOTAL_EXTRA_ORCAMENTARIA and total_extra_row is None:
                total_extra_row = item
            elif kind == RECEITA_TOTAL_GERAL and total_geral_row is None:
                total_geral_row = item

        observations = []
        if used_annual_fallback and mes is not None:
            observations.append(
                "dados de receita anual (mes nulo no Silver) reaproveitados para o mes solicitado por fallback seguro"
            )
        if total_orcamentaria_row and total_orcamentaria_row.valor_arrecadado is not None:
            valor_previsto = total_orcamentaria_row.valor_previsto
            valor_arrecadado = total_orcamentaria_row.valor_arrecadado
            level = "consolidado"
            totals_consolidated = True
            observations.append(
                "Total obtido diretamente da linha TOTAL RECEITA ORÇAMENTÁRIA da exportação oficial de Receita por Classificação Orçamentária."
            )
            if total_extra_row and total_extra_row.valor_arrecadado is not None:
                observations.append(
                    f"TOTAL RECEITA EXTRA - ORÇAMENTÁRIA reconhecida: {_fmt_money(total_extra_row.valor_arrecadado)}"
                )
            if total_geral_row and total_geral_row.valor_arrecadado is not None:
                observations.append(
                    f"TOTAL GERAL DAS RECEITAS reconhecida: {_fmt_money(total_geral_row.valor_arrecadado)}"
                )
        else:
            valor_previsto = None
            valor_arrecadado = None
            level = "inseguro_para_soma"
            totals_consolidated = False
            observations.append("receita sem linha tipo=3 TOTAL RECEITA ORÇAMENTÁRIA; rubricas não somadas")
            if total_extra_row and total_extra_row.valor_arrecadado is not None:
                observations.append(
                    f"TOTAL RECEITA EXTRA - ORÇAMENTÁRIA reconhecida (não usada no total principal): {_fmt_money(total_extra_row.valor_arrecadado)}"
                )
            if total_geral_row and total_geral_row.valor_arrecadado is not None:
                observations.append(
                    f"TOTAL GERAL DAS RECEITAS reconhecida (não usada no total orçamentário): {_fmt_money(total_geral_row.valor_arrecadado)}"
                )

        if valor_arrecadado is None and valor_previsto is None:
            stats["registros_ignorados"] = int(stats["registros_ignorados"]) + 1
            # Ainda assim persiste indicador vazio para sinalizar coleta insegura do mês
            payload = {
                "valor_empenhado_coletado": None,
                "valor_liquidado_coletado": None,
                "valor_pago_coletado": None,
                "valor_previsto_coletado": None,
                "valor_arrecadado_coletado": None,
                "total_empenhado": None,
                "total_liquidado": None,
                "total_pago": None,
                "total_arrecadado": None,
            }
        else:
            payload = {
                "valor_empenhado_coletado": None,
                "valor_liquidado_coletado": None,
                "valor_pago_coletado": None,
                "valor_previsto_coletado": valor_previsto,
                "valor_arrecadado_coletado": valor_arrecadado,
                "total_empenhado": None,
                "total_liquidado": None,
                "total_pago": None,
                "total_arrecadado": valor_arrecadado if totals_consolidated else None,
            }

        # Obter os metadados de período a partir do Silver record
        first_item = items[0]
        m_inicial = getattr(first_item, "mes_inicial", None)
        m_final = getattr(first_item, "mes_final", None)
        gran = getattr(first_item, "granularidade", "mensal")
        d_inicio = getattr(first_item, "data_inicio", None)
        d_fim = getattr(first_item, "data_fim", None)

        result = _upsert_indicator(
            db,
            ano=grp_ano,
            mes=grp_mes,
            modulo=MODULO_RECEITA,
            secretaria=None,
            payload=payload,
            nivel_confiabilidade=level,
            totais_consolidados=totals_consolidated,
            fonte_snapshot_id=_latest_snapshot_id(db, MODULO_RECEITA, grp_ano, grp_mes),
            observacoes=observations,
            mes_inicial=m_inicial,
            mes_final=m_final,
            granularidade=gran,
            data_inicio=d_inicio,
            data_fim=d_fim,
        )
        if result == "criado":
            stats["indicadores_criados"] = int(stats["indicadores_criados"]) + 1
        else:
            stats["indicadores_atualizados"] = int(stats["indicadores_atualizados"]) + 1


def gerar_indicadores_mensais(
    db: Session,
    ano: Optional[int] = None,
    mes: Optional[int] = None,
    mes_inicial: Optional[int] = None,
    mes_final: Optional[int] = None,
    granularidade: Optional[str] = None,
) -> Dict[str, object]:
    stats: Dict[str, object] = {
        "indicadores_criados": 0,
        "indicadores_atualizados": 0,
        "despesas_processadas": 0,
        "receitas_processadas": 0,
        "registros_ignorados": 0,
        "erros": 0,
        "observacoes": [],
    }
    try:
        _process_despesas(
            db,
            ano=ano,
            mes=mes,
            mes_inicial=mes_inicial,
            mes_final=mes_final,
            granularidade=granularidade,
            stats=stats,
        )
        _process_receitas(
            db,
            ano=ano,
            mes=mes,
            mes_inicial=mes_inicial,
            mes_final=mes_final,
            granularidade=granularidade,
            stats=stats,
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        stats["erros"] = int(stats["erros"]) + 1
        stats["observacoes"].append(f"erro_geracao_gold={exc}")
        logger.error("Erro ao gerar indicadores mensais Gold: %s", exc, exc_info=True)
    return stats


def reprocessar_receita_classificacao(
    db: Session,
    *,
    ano: int,
    mes: Optional[int] = None,
) -> Dict[str, object]:
    from app.analytics import reconciliation as reconciliation_service
    from app.analytics import silver_normalizer

    stats: Dict[str, object] = {
        "ano": ano,
        "mes": mes,
        "silver_apagados": 0,
        "gold_apagados": 0,
        "reconciliacao_apagada": 0,
        "raw_ids_reprocessados": 0,
        "silver": {},
        "gold": {},
        "reconciliacao": {},
        "observacoes": [],
    }

    raw_query = db.query(models.RawPortalResponse.id).filter(
        models.RawPortalResponse.fonte == "portal_transparencia",
        models.RawPortalResponse.modulo == MODULO_RECEITA,
        models.RawPortalResponse.ano == ano,
    )
    if mes is not None:
        raw_query = raw_query.filter(
            (models.RawPortalResponse.mes == mes) | (models.RawPortalResponse.mes.is_(None))
        )
    raw_ids = [row[0] for row in raw_query.all()]
    stats["raw_ids_reprocessados"] = len(raw_ids)

    if raw_ids:
        stats["silver_apagados"] = db.query(models.ReceitaNormalizada).filter(
            models.ReceitaNormalizada.raw_response_id.in_(raw_ids)
        ).delete(synchronize_session=False)

    gold_query = db.query(models.IndicadorFinanceiroMensal).filter(
        models.IndicadorFinanceiroMensal.modulo == MODULO_RECEITA,
        models.IndicadorFinanceiroMensal.ano == ano,
    )
    if mes is not None:
        gold_query = gold_query.filter(models.IndicadorFinanceiroMensal.mes == mes)
    stats["gold_apagados"] = gold_query.delete(synchronize_session=False)

    recon_query = db.query(models.ReconciliacaoFinanceira).filter(
        models.ReconciliacaoFinanceira.modulo == MODULO_RECEITA,
        models.ReconciliacaoFinanceira.ano == ano,
    )
    if mes is not None:
        recon_query = recon_query.filter(models.ReconciliacaoFinanceira.mes == mes)
    stats["reconciliacao_apagada"] = recon_query.delete(synchronize_session=False)

    db.commit()

    stats["silver"] = silver_normalizer.normalizar_silver_pendentes(db)
    stats["gold"] = gerar_indicadores_mensais(db, ano=ano, mes=mes)
    stats["reconciliacao"] = reconciliation_service.gerar_reconciliacao_financeira(
        db,
        ano=ano,
        mes=mes,
        modulo=MODULO_RECEITA,
    )
    return stats


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Gera indicadores Gold mensais a partir do Silver.")
    parser.add_argument("--ano", type=int, default=None)
    parser.add_argument("--mes", type=int, default=None)
    return parser


def main() -> None:
    parser = _build_parser()
    args = parser.parse_args()
    db = SessionLocal()
    try:
        result = gerar_indicadores_mensais(db, ano=args.ano, mes=args.mes)
        print(json.dumps(result, ensure_ascii=False, default=str))
    finally:
        db.close()


if __name__ == "__main__":
    main()
