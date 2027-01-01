import csv
import hashlib
import io
import json
import logging
import os
import re
import unicodedata
from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database.database import SessionLocal
from app.ingestion import conteudo_bruto
from app.models import models

logger = logging.getLogger(__name__)

SUPPORTED_MODULES = {"despesa_secretaria", "receita_classificacao"}
ALLOWED_LEVELS = {"consolidado", "parcial", "inseguro_para_soma"}

RECEITA_TOTAL_ORCAMENTARIA = "total_receita_orcamentaria"
RECEITA_TOTAL_EXTRA_ORCAMENTARIA = "total_receita_extra_orcamentaria"
RECEITA_TOTAL_GERAL = "total_geral_das_receitas"


def parse_money_decimal(value: Any) -> Optional[Decimal]:
    if value is None:
        return None
    if isinstance(value, Decimal):
        return value
    if isinstance(value, int):
        return Decimal(value)
    if isinstance(value, float):
        return Decimal(str(value))

    text = str(value).strip()
    if not text:
        return None
    if text.lower() in {"nan", "none", "null", "n/a", "-", "--", "sem dado", "indisponivel"}:
        return None

    text = text.replace("R$", "").replace("\u00a0", "").replace(" ", "")
    if "," in text and "." in text:
        if text.rfind(",") > text.rfind("."):
            text = text.replace(".", "").replace(",", ".")
        else:
            text = text.replace(",", "")
    elif "," in text:
        text = text.replace(".", "").replace(",", ".")
    text = re.sub(r"[^\d\-.]", "", text)
    if text in {"", "-", "."}:
        return None
    try:
        return Decimal(text)
    except (InvalidOperation, ValueError):
        return None


def _parse_datetime(value: Any) -> Optional[datetime]:
    if value in (None, ""):
        return None
    if isinstance(value, datetime):
        return value
    text = str(value).strip()
    for fmt in ("%d/%m/%Y %H:%M:%S", "%d/%m/%Y", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%d", "%Y-%m-%d %H:%M:%S"):
        try:
            return datetime.strptime(text, fmt)
        except Exception:
            continue
    return None


def _decode_text(payload_bytes: bytes) -> str:
    for encoding in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return payload_bytes.decode(encoding)
        except UnicodeDecodeError:
            continue
    return payload_bytes.decode("utf-8", errors="replace")


def _safe_json_dump(payload: Dict[str, Any]) -> str:
    return json.dumps(payload, ensure_ascii=False, sort_keys=True, default=str, separators=(",", ":"))


def _as_int_or_none(value: Any) -> Optional[int]:
    try:
        if value is None or value == "":
            return None
        return int(value)
    except Exception:
        return None


def _canonical_period_fields(
    *,
    mes: Any,
    mes_inicial: Any,
    mes_final: Any,
    granularidade: Any,
) -> Dict[str, Any]:
    month = _as_int_or_none(mes)
    month_start = _as_int_or_none(mes_inicial)
    month_end = _as_int_or_none(mes_final)
    gran = str(granularidade or "").strip().lower()

    if month is not None:
        if month_start is None:
            month_start = month
        if month_end is None:
            month_end = month
        return {
            "mes": month,
            "mes_inicial": month_start,
            "mes_final": month_end,
            "granularidade": "mensal",
        }

    if month_start is not None and month_end is not None:
        if month_start == month_end:
            return {
                "mes": month_start,
                "mes_inicial": month_start,
                "mes_final": month_end,
                "granularidade": "mensal",
            }
        if month_start == 1 and month_end == 12:
            return {
                "mes": None,
                "mes_inicial": 1,
                "mes_final": 12,
                "granularidade": "anual",
            }
        return {
            "mes": None,
            "mes_inicial": month_start,
            "mes_final": month_end,
            "granularidade": "acumulado_periodo",
        }

    # Compatibilidade com dados legados: muitos registros antigos vieram com
    # granularidade mensal, mas sem mes/mes_inicial/mes_final.
    if gran in {"mensal", "", "anual"}:
        return {
            "mes": None,
            "mes_inicial": 1,
            "mes_final": 12,
            "granularidade": "anual",
        }

    return {
        "mes": None,
        "mes_inicial": month_start,
        "mes_final": month_end,
        "granularidade": gran or "acumulado_periodo",
    }


def _canonical_json_text(value: Any) -> str:
    if value in (None, ""):
        return ""
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return ""
        try:
            parsed = json.loads(text)
        except Exception:
            return text
        return _safe_json_dump(parsed) if isinstance(parsed, dict) else str(parsed)
    if isinstance(value, dict):
        return _safe_json_dump(value)
    return str(value)


def _raw_logical_signature(raw: Optional[models.RawPortalResponse]) -> str:
    if raw is None:
        return ""
    envelope = {
        "fonte": raw.fonte,
        "modulo": raw.modulo,
        "url_real": raw.url_real or "",
        "metodo": raw.metodo or "",
        "parametros_json": _canonical_json_text(raw.parametros_json),
        "hash_conteudo": raw.hash_conteudo or "",
    }
    return hashlib.sha256(_safe_json_dump(envelope).encode("utf-8")).hexdigest()


def _read_raw_bytes(raw: models.RawPortalResponse) -> bytes:
    conteudo = conteudo_bruto.ler_de(raw)
    if conteudo is not None:
        return conteudo
    if raw.conteudo_texto:
        return str(raw.conteudo_texto).encode("utf-8", errors="replace")
    return b""


def _is_supported_content_type(content_type: str) -> bool:
    lowered = (content_type or "").lower()
    if "html" in lowered:
        return False
    markers = ("json", "csv", "excel", "spreadsheet", "text/plain", "text/csv", "xml")
    return any(marker in lowered for marker in markers)


def _can_process_raw(raw: models.RawPortalResponse) -> bool:
    if raw.modulo not in SUPPORTED_MODULES:
        return False
    if not bool(raw.passou_validacao):
        return False
    if raw.motivo_rejeicao not in (None, ""):
        return False
    if raw.status_http is None or int(raw.status_http) < 200 or int(raw.status_http) >= 300:
        return False
    if raw.tem_template_html:
        return False
    if not (bool(raw.seguro_para_indicador) or bool(raw.tem_dados_tabulares)):
        return False

    suffix = os.path.splitext(raw.caminho_arquivo or "")[1].lower()
    if suffix in {".json", ".csv", ".xls", ".xlsx", ".txt", ".xml"}:
        return True
    return _is_supported_content_type(raw.content_type or "")


def _extract_json_records(payload: Any) -> List[Dict[str, Any]]:
    if isinstance(payload, list):
        return [item for item in payload if isinstance(item, dict)]
    if not isinstance(payload, dict):
        return []
    for key in ("retorno", "data", "items", "licitacoes", "contratos"):
        value = payload.get(key)
        if isinstance(value, list):
            return [item for item in value if isinstance(item, dict)]
    if all(isinstance(v, (str, int, float, bool, type(None))) for v in payload.values()):
        return [payload]
    return []


def _extract_records(raw: models.RawPortalResponse) -> Tuple[List[Dict[str, Any]], str]:
    payload_bytes = _read_raw_bytes(raw)
    if not payload_bytes:
        return [], "empty"

    suffix = os.path.splitext(raw.caminho_arquivo or "")[1].lower()
    content_type = (raw.content_type or "").lower()
    text_payload = _decode_text(payload_bytes)

    if "json" in content_type or suffix == ".json" or text_payload.strip().startswith(("{", "[")):
        payload = json.loads(text_payload)
        return _extract_json_records(payload), "json"

    if "csv" in content_type or suffix in {".csv", ".txt"}:
        try:
            dialect = csv.Sniffer().sniff(text_payload[:4096], delimiters=";,")
            reader = csv.DictReader(io.StringIO(text_payload), dialect=dialect)
        except csv.Error:
            reader = csv.DictReader(io.StringIO(text_payload), delimiter=";")
        records = [row for row in reader if isinstance(row, dict)]
        return records, "csv"

    if suffix in {".xls", ".xlsx"} or "excel" in content_type or "spreadsheet" in content_type:
        return [], "xls"

    return [], "unknown"


def _infer_confidence_level(db: Session, raw: models.RawPortalResponse) -> str:
    snapshot_query = db.query(models.ColetaSnapshot).filter(
        models.ColetaSnapshot.fonte == "portal_transparencia",
        models.ColetaSnapshot.categoria == raw.modulo,
    )
    if raw.ano is not None:
        snapshot_query = snapshot_query.filter(models.ColetaSnapshot.ano == raw.ano)
    if raw.mes is not None:
        snapshot_query = snapshot_query.filter(models.ColetaSnapshot.mes == raw.mes)
    snapshot = snapshot_query.order_by(models.ColetaSnapshot.criado_em.desc()).first()
    if snapshot and (snapshot.nivel_confiabilidade or "").lower() in ALLOWED_LEVELS:
        return snapshot.nivel_confiabilidade.lower()

    if raw.modulo == "receita_classificacao" and raw.possui_hierarquia and not raw.tem_total_geral:
        return "inseguro_para_soma"
    if raw.seguro_para_indicador:
        return "parcial"
    return "inseguro_para_soma"


def _normalize_text_token(value: Any) -> str:
    text = str(value or "")
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode("ascii")
    text = re.sub(r"\s+", " ", text).strip().upper()
    return text


def _tipo_is_total(value: Any) -> bool:
    token = str(value or "").strip().replace(",", ".")
    if not token:
        return False
    if token.endswith(".0"):
        token = token[:-2]
    return token == "3"


def _detect_receita_total_kind(row: Dict[str, Any]) -> Optional[str]:
    if not isinstance(row, dict):
        return None
    if not _tipo_is_total(row.get("tipo")):
        return None

    descricao = _normalize_text_token(row.get("descricao"))
    if "TOTAL RECEITA ORCAMENTARIA" in descricao:
        return RECEITA_TOTAL_ORCAMENTARIA
    if "TOTAL RECEITA EXTRA" in descricao and "ORCAMENTARIA" in descricao:
        return RECEITA_TOTAL_EXTRA_ORCAMENTARIA
    if "TOTAL GERAL DAS RECEITAS" in descricao:
        return RECEITA_TOTAL_GERAL
    return None


def _normalize_despesa_row(
    raw: models.RawPortalResponse,
    row: Dict[str, Any],
    confidence: str,
) -> Dict[str, Any]:
    secretaria = (
        row.get("descricao")
        or row.get("descricao_secretaria")
        or row.get("secretaria")
        or row.get("nome_secretaria")
    )
    data_referencia = (
        _parse_datetime(row.get("data_referencia"))
        or _parse_datetime(row.get("data_fim"))
        or _parse_datetime(row.get("data_atualizacao"))
    )
    return {
        "raw_response_id": raw.id,
        "ano": raw.ano,
        "mes": raw.mes,
        "mes_inicial": raw.mes_inicial,
        "mes_final": raw.mes_final,
        "data_inicio": raw.data_inicio,
        "data_fim": raw.data_fim,
        "granularidade": raw.granularidade,
        "secretaria": secretaria,
        "funcao": row.get("funcao"),
        "subfuncao": row.get("subfuncao"),
        "programa": row.get("programa"),
        "projeto": row.get("projeto"),
        "elemento": row.get("elemento"),
        "fonte_recurso": row.get("fonte_recurso") or row.get("fonte"),
        "fornecedor": row.get("fornecedor") or row.get("nome_fornecedor"),
        "valor_empenhado": parse_money_decimal(row.get("empenhado") or row.get("valor_empenhado")),
        "valor_liquidado": parse_money_decimal(row.get("liquidado") or row.get("valor_liquidado")),
        "valor_pago": parse_money_decimal(row.get("pago") or row.get("valor_pago")),
        "data_referencia": data_referencia or raw.data_fim or raw.data_coleta,
        "fonte_url": row.get("url_origem") or raw.url_visual or raw.url_real,
        "nivel_confiabilidade": confidence,
        "observacoes": raw.observacoes,
    }



def _normalize_receita_row(
    raw: models.RawPortalResponse,
    row: Dict[str, Any],
    confidence: str,
) -> Dict[str, Any]:
    descricao = row.get("descricao")
    total_kind = _detect_receita_total_kind(row)
    possui_total_geral = bool(raw.tem_total_geral) or ("total geral" in str(descricao or "").lower()) or total_kind is not None
    nivel = confidence
    if total_kind == RECEITA_TOTAL_ORCAMENTARIA:
        nivel = "consolidado"
    elif raw.possui_hierarquia and not possui_total_geral:
        nivel = "inseguro_para_soma"

    data_referencia = (
        _parse_datetime(row.get("data_referencia"))
        or _parse_datetime(row.get("data_atualizacao"))
    )
    categoria = row.get("tipo")

    observacoes = []
    if raw.observacoes:
        observacoes.append(str(raw.observacoes))
    if total_kind:
        observacoes.append(f"linha_total_oficial={total_kind}")

    return {
        "raw_response_id": raw.id,
        "ano": raw.ano,
        "mes": raw.mes,
        "mes_inicial": raw.mes_inicial,
        "mes_final": raw.mes_final,
        "data_inicio": raw.data_inicio,
        "data_fim": raw.data_fim,
        "granularidade": raw.granularidade,
        "categoria": categoria,
        "origem": row.get("situacao"),
        "especie": row.get("especie"),
        "rubrica": row.get("rubrica_receita") or row.get("rubrica") or row.get("classificacao"),
        "descricao": descricao,
        "valor_previsto": parse_money_decimal(row.get("orcado") or row.get("valor_previsto")),
        "valor_arrecadado": parse_money_decimal(row.get("arrecadado") or row.get("valor_arrecadado")),
        "data_referencia": data_referencia or raw.data_fim or raw.data_coleta,
        "fonte_url": row.get("url_origem") or raw.url_visual or raw.url_real,
        "possui_total_geral": possui_total_geral,
        "nivel_confiabilidade": nivel,
        "observacoes": " | ".join(observacoes) if observacoes else None,
    }


def _build_hash(raw: Optional[models.RawPortalResponse], tipo: str, payload: Dict[str, Any]) -> str:
    period = _canonical_period_fields(
        mes=payload.get("mes"),
        mes_inicial=payload.get("mes_inicial"),
        mes_final=payload.get("mes_final"),
        granularidade=payload.get("granularidade"),
    )
    envelope = {
        "fonte": "portal_transparencia",
        "modulo": "despesa_secretaria" if tipo == "despesa" else "receita_classificacao",
        "raw_logical_signature": _raw_logical_signature(raw),
        "tipo": tipo,
        "ano": payload.get("ano"),
        "mes": period.get("mes"),
        "mes_inicial": period.get("mes_inicial"),
        "mes_final": period.get("mes_final"),
        "granularidade": period.get("granularidade"),
        "secretaria": payload.get("secretaria"),
        "rubrica": payload.get("rubrica"),
        "descricao": payload.get("descricao"),
        "valor_empenhado": str(payload.get("valor_empenhado") or ""),
        "valor_liquidado": str(payload.get("valor_liquidado") or ""),
        "valor_pago": str(payload.get("valor_pago") or ""),
        "valor_previsto": str(payload.get("valor_previsto") or ""),
        "valor_arrecadado": str(payload.get("valor_arrecadado") or ""),
    }
    return hashlib.sha256(_safe_json_dump(envelope).encode("utf-8")).hexdigest()


def _existing_hashes_for_year(db: Session, model, ano: Optional[int]) -> set:
    query = db.query(model.hash_registro).filter(model.hash_registro.is_not(None))
    if ano is not None:
        query = query.filter(model.ano == int(ano))
    return {item[0] for item in query.all() if item and item[0]}


def _confidence_rank(level: Optional[str]) -> int:
    token = str(level or "").strip().lower()
    if token == "consolidado":
        return 3
    if token == "parcial":
        return 2
    if token == "inseguro_para_soma":
        return 1
    return 0


def _dedupe_key_for_despesa_row(
    row: models.DespesaNormalizada,
    raw: Optional[models.RawPortalResponse],
) -> str:
    payload = {
        "ano": row.ano,
        "mes": row.mes,
        "mes_inicial": row.mes_inicial,
        "mes_final": row.mes_final,
        "granularidade": row.granularidade,
        "secretaria": row.secretaria,
        "valor_empenhado": row.valor_empenhado,
        "valor_liquidado": row.valor_liquidado,
        "valor_pago": row.valor_pago,
    }
    return _build_hash(raw, "despesa", payload)


def _dedupe_key_for_receita_row(
    row: models.ReceitaNormalizada,
    raw: Optional[models.RawPortalResponse],
) -> str:
    payload = {
        "ano": row.ano,
        "mes": row.mes,
        "mes_inicial": row.mes_inicial,
        "mes_final": row.mes_final,
        "granularidade": row.granularidade,
        "categoria": row.categoria,
        "rubrica": row.rubrica,
        "descricao": row.descricao,
        "valor_previsto": row.valor_previsto,
        "valor_arrecadado": row.valor_arrecadado,
    }
    return _build_hash(raw, "receita", payload)


def _to_float(value: Optional[Decimal]) -> Optional[float]:
    if value is None:
        return None
    try:
        return float(value)
    except Exception:
        return None


def _sum_field(
    rows: List[Tuple[object, Optional[models.RawPortalResponse]]],
    field_name: str,
) -> Decimal:
    total = Decimal("0")
    for model_row, _ in rows:
        value = getattr(model_row, field_name, None)
        if value is None:
            continue
        total += Decimal(value)
    return total


def _apply_common_filters(
    query,
    *,
    model,
    target_year: Optional[int],
    mes_inicial: Optional[int],
    mes_final: Optional[int],
    granularidade: Optional[str],
):
    if target_year is not None:
        query = query.filter(model.ano == int(target_year))
    if mes_inicial is not None:
        query = query.filter(model.mes_inicial == int(mes_inicial))
    if mes_final is not None:
        query = query.filter(model.mes_final == int(mes_final))
    if granularidade:
        query = query.filter(model.granularidade == str(granularidade))
    return query


def _deduplicar_rows_generic(
    *,
    rows: List[Tuple[object, Optional[models.RawPortalResponse]]],
    build_key,
    get_level,
    get_value_for_sum,
    dry_run: bool,
    db: Optional[Session],
    model,
) -> Dict[str, Any]:
    stats: Dict[str, Any] = {
        "registros_analisados": len(rows),
        "registros_removidos": 0,
        "registros_mantidos": 0,
        "grupos_duplicados": 0,
        "hash_atualizado": 0,
        "hash_atualizaria": 0,
        "valor_antes": None,
        "valor_depois": None,
    }
    if not rows:
        return stats

    groups: Dict[str, List[Tuple[object, Optional[models.RawPortalResponse]]]] = {}
    for model_row, raw_row in rows:
        key = build_key(model_row, raw_row)
        groups.setdefault(key, []).append((model_row, raw_row))

    value_before = Decimal("0")
    value_after = Decimal("0")
    ids_to_delete: List[int] = []

    for key, items in groups.items():
        if len(items) > 1:
            stats["grupos_duplicados"] += 1

        ranked = sorted(
            items,
            key=lambda item: (
                _confidence_rank(get_level(item[0])),
                getattr(item[1], "data_coleta", None) or datetime.min,
                getattr(item[0], "criado_em", None) or datetime.min,
                int(getattr(item[0], "id", 0) or 0),
            ),
            reverse=True,
        )
        keeper = ranked[0][0]
        keeper_value = get_value_for_sum(keeper)
        if keeper_value is not None:
            value_after += Decimal(keeper_value)

        if getattr(keeper, "hash_registro", None) != key:
            if dry_run:
                stats["hash_atualizaria"] += 1
            else:
                keeper.hash_registro = key
                stats["hash_atualizado"] += 1

        for duplicated, _ in ranked[1:]:
            duplicated_value = get_value_for_sum(duplicated)
            if duplicated_value is not None:
                value_before += Decimal(duplicated_value)
            ids_to_delete.append(int(duplicated.id))

    # soma total antes: kept + duplicates
    value_before += value_after
    stats["valor_antes"] = _to_float(value_before)
    stats["valor_depois"] = _to_float(value_after)
    stats["registros_removidos"] = len(ids_to_delete)
    stats["registros_mantidos"] = max(len(rows) - len(ids_to_delete), 0)

    if not dry_run and ids_to_delete and db is not None:
        db.query(model).filter(model.id.in_(ids_to_delete)).delete(synchronize_session=False)

    return stats


def deduplicar_despesas_normalizadas(
    db: Session,
    *,
    target_year: Optional[int] = None,
    mes_inicial: Optional[int] = None,
    mes_final: Optional[int] = None,
    granularidade: Optional[str] = None,
) -> Dict[str, Any]:
    return _deduplicar_despesas_normalizadas_impl(
        db,
        target_year=target_year,
        mes_inicial=mes_inicial,
        mes_final=mes_final,
        granularidade=granularidade,
        dry_run=False,
    )


def _deduplicar_despesas_normalizadas_impl(
    db: Session,
    *,
    target_year: Optional[int] = None,
    mes_inicial: Optional[int] = None,
    mes_final: Optional[int] = None,
    granularidade: Optional[str] = None,
    dry_run: bool = False,
) -> Dict[str, Any]:
    stats = {
        "registros_analisados": 0,
        "registros_removidos": 0,
        "registros_mantidos": 0,
        "grupos_duplicados": 0,
        "hash_atualizado": 0,
        "hash_atualizaria": 0,
        # Compatibilidade retroativa com respostas antigas da API/admin.
        "linhas_removidas": 0,
        "linhas_restantes": 0,
        "linhas_hash_atualizado": 0,
        "linhas_hash_atualizaria": 0,
        "valor_pago_antes": None,
        "valor_pago_depois": None,
    }

    query = db.query(models.DespesaNormalizada, models.RawPortalResponse).outerjoin(
        models.RawPortalResponse,
        models.DespesaNormalizada.raw_response_id == models.RawPortalResponse.id,
    )
    query = _apply_common_filters(
        query,
        model=models.DespesaNormalizada,
        target_year=target_year,
        mes_inicial=mes_inicial,
        mes_final=mes_final,
        granularidade=granularidade,
    )

    rows = query.all()
    dedupe = _deduplicar_rows_generic(
        rows=rows,
        build_key=_dedupe_key_for_despesa_row,
        get_level=lambda row: getattr(row, "nivel_confiabilidade", None),
        get_value_for_sum=lambda row: getattr(row, "valor_pago", None),
        dry_run=dry_run,
        db=db,
        model=models.DespesaNormalizada,
    )
    stats.update(dedupe)
    stats["linhas_removidas"] = int(dedupe.get("registros_removidos", 0))
    stats["linhas_restantes"] = int(dedupe.get("registros_mantidos", 0))
    stats["linhas_hash_atualizado"] = int(dedupe.get("hash_atualizado", 0))
    stats["linhas_hash_atualizaria"] = int(dedupe.get("hash_atualizaria", 0))
    stats["valor_pago_antes"] = dedupe.get("valor_antes")
    stats["valor_pago_depois"] = dedupe.get("valor_depois")
    return stats


def deduplicar_receitas_normalizadas(
    db: Session,
    *,
    target_year: Optional[int] = None,
    mes_inicial: Optional[int] = None,
    mes_final: Optional[int] = None,
    granularidade: Optional[str] = None,
    dry_run: bool = False,
) -> Dict[str, Any]:
    stats = {
        "registros_analisados": 0,
        "registros_removidos": 0,
        "registros_mantidos": 0,
        "grupos_duplicados": 0,
        "hash_atualizado": 0,
        "hash_atualizaria": 0,
        # Compatibilidade retroativa com respostas antigas da API/admin.
        "linhas_removidas": 0,
        "linhas_restantes": 0,
        "linhas_hash_atualizado": 0,
        "linhas_hash_atualizaria": 0,
        "valor_arrecadado_antes": None,
        "valor_arrecadado_depois": None,
    }

    query = db.query(models.ReceitaNormalizada, models.RawPortalResponse).outerjoin(
        models.RawPortalResponse,
        models.ReceitaNormalizada.raw_response_id == models.RawPortalResponse.id,
    )
    query = _apply_common_filters(
        query,
        model=models.ReceitaNormalizada,
        target_year=target_year,
        mes_inicial=mes_inicial,
        mes_final=mes_final,
        granularidade=granularidade,
    )
    rows = query.all()
    dedupe = _deduplicar_rows_generic(
        rows=rows,
        build_key=_dedupe_key_for_receita_row,
        get_level=lambda row: getattr(row, "nivel_confiabilidade", None),
        get_value_for_sum=lambda row: getattr(row, "valor_arrecadado", None),
        dry_run=dry_run,
        db=db,
        model=models.ReceitaNormalizada,
    )
    stats.update(dedupe)
    stats["linhas_removidas"] = int(dedupe.get("registros_removidos", 0))
    stats["linhas_restantes"] = int(dedupe.get("registros_mantidos", 0))
    stats["linhas_hash_atualizado"] = int(dedupe.get("hash_atualizado", 0))
    stats["linhas_hash_atualizaria"] = int(dedupe.get("hash_atualizaria", 0))
    stats["valor_arrecadado_antes"] = dedupe.get("valor_antes")
    stats["valor_arrecadado_depois"] = dedupe.get("valor_depois")
    return stats


def deduplicar_silver(
    db: Session,
    *,
    target_year: int,
    modulo: Optional[str] = None,
    mes_inicial: Optional[int] = None,
    mes_final: Optional[int] = None,
    granularidade: Optional[str] = None,
    dry_run: bool = True,
) -> Dict[str, Any]:
    if modulo and modulo not in SUPPORTED_MODULES:
        raise ValueError(f"Modulo nao suportado para deduplicacao Silver: {modulo}")

    selected_modules = [modulo] if modulo else sorted(SUPPORTED_MODULES)
    result: Dict[str, Any] = {
        "ano": target_year,
        "modulo": modulo or "todos",
        "dry_run": bool(dry_run),
        "raw_preservado": True,
        "detalhes_modulo": {},
        "observacoes": [],
    }

    for module_name in selected_modules:
        if module_name == "despesa_secretaria":
            module_stats = _deduplicar_despesas_normalizadas_impl(
                db,
                target_year=target_year,
                mes_inicial=mes_inicial,
                mes_final=mes_final,
                granularidade=granularidade,
                dry_run=dry_run,
            )
        else:
            module_stats = deduplicar_receitas_normalizadas(
                db,
                target_year=target_year,
                mes_inicial=mes_inicial,
                mes_final=mes_final,
                granularidade=granularidade,
                dry_run=dry_run,
            )
        result["detalhes_modulo"][module_name] = module_stats

    if not dry_run:
        db.commit()
    else:
        db.rollback()

    if modulo in SUPPORTED_MODULES:
        module_stats = result["detalhes_modulo"][modulo]
        result.update({
            "grupos_duplicados": module_stats.get("grupos_duplicados", 0),
            "registros_analisados": module_stats.get("registros_analisados", 0),
            "registros_mantidos": module_stats.get("registros_mantidos", 0),
            "registros_removidos": module_stats.get("registros_removidos", 0),
        })
        if modulo == "despesa_secretaria":
            result["valor_pago_antes"] = module_stats.get("valor_pago_antes")
            result["valor_pago_depois"] = module_stats.get("valor_pago_depois")
        if modulo == "receita_classificacao":
            result["valor_arrecadado_antes"] = module_stats.get("valor_arrecadado_antes")
            result["valor_arrecadado_depois"] = module_stats.get("valor_arrecadado_depois")
    else:
        result["grupos_duplicados"] = sum(
            int(item.get("grupos_duplicados", 0)) for item in result["detalhes_modulo"].values()
        )
        result["registros_analisados"] = sum(
            int(item.get("registros_analisados", 0)) for item in result["detalhes_modulo"].values()
        )
        result["registros_mantidos"] = sum(
            int(item.get("registros_mantidos", 0)) for item in result["detalhes_modulo"].values()
        )
        result["registros_removidos"] = sum(
            int(item.get("registros_removidos", 0)) for item in result["detalhes_modulo"].values()
        )

    return result


def normalizar_despesas_do_raw(db: Session, raw: models.RawPortalResponse, records: List[Dict[str, Any]]) -> Tuple[int, int]:
    created = 0
    ignored = 0
    confidence = _infer_confidence_level(db, raw)
    existing_hashes = _existing_hashes_for_year(db, models.DespesaNormalizada, raw.ano)

    for row in records:
        payload = _normalize_despesa_row(raw, row, confidence)
        hash_registro = _build_hash(raw, "despesa", payload)
        if hash_registro in existing_hashes:
            ignored += 1
            continue
        payload["hash_registro"] = hash_registro
        db.add(models.DespesaNormalizada(**payload))
        existing_hashes.add(hash_registro)
        created += 1
    return created, ignored


def normalizar_receitas_do_raw(db: Session, raw: models.RawPortalResponse, records: List[Dict[str, Any]]) -> Tuple[int, int]:
    created = 0
    ignored = 0
    confidence = _infer_confidence_level(db, raw)
    existing_hashes = _existing_hashes_for_year(db, models.ReceitaNormalizada, raw.ano)

    for row in records:
        payload = _normalize_receita_row(raw, row, confidence)
        hash_registro = _build_hash(raw, "receita", payload)
        if hash_registro in existing_hashes:
            ignored += 1
            continue
        payload["hash_registro"] = hash_registro
        db.add(models.ReceitaNormalizada(**payload))
        existing_hashes.add(hash_registro)
        created += 1
    return created, ignored


def descartar_raws_superados(db: Session) -> set:
    """
    Quando a mesma consulta e refeita em outro dia, so a resposta valida mais recente vale.
    Remove da Silver as linhas das respostas antigas (que continuam guardadas na Bronze) e
    devolve os ids das respostas atuais.
    """
    raw = models.RawPortalResponse
    atuais = {
        row[0] for row in db.query(func.max(raw.id))
        .filter(raw.modulo.in_(SUPPORTED_MODULES), raw.passou_validacao.is_(True))
        .group_by(raw.modulo, raw.url_real, raw.parametros_json)
    }
    superados = {
        row[0] for row in db.query(raw.id).filter(raw.modulo.in_(SUPPORTED_MODULES))
    } - atuais
    for raw_id in superados:
        for model in (models.DespesaNormalizada, models.ReceitaNormalizada):
            db.query(model).filter(model.raw_response_id == raw_id).delete(synchronize_session=False)
    db.commit()
    return atuais


def normalizar_silver_pendentes(
    db: Session,
    raw_limit: Optional[int] = None,
    target_year: Optional[int] = None,
    mes_inicial: Optional[int] = None,
    mes_final: Optional[int] = None,
    granularidade: Optional[str] = None,
) -> Dict[str, Any]:
    stats = {
        "raws_processados": 0,
        "despesas_criadas": 0,
        "receitas_criadas": 0,
        "registros_ignorados": 0,
        "erros": 0,
        "observacoes": [],
    }

    query = db.query(models.RawPortalResponse).filter(
        models.RawPortalResponse.fonte == "portal_transparencia",
        models.RawPortalResponse.modulo.in_(SUPPORTED_MODULES),
        models.RawPortalResponse.id.in_(descartar_raws_superados(db)),
    )
    if target_year is not None:
        query = query.filter(models.RawPortalResponse.ano == target_year)
    if mes_inicial is not None:
        query = query.filter(models.RawPortalResponse.mes_inicial == int(mes_inicial))
    if mes_final is not None:
        query = query.filter(models.RawPortalResponse.mes_final == int(mes_final))
    if granularidade:
        query = query.filter(models.RawPortalResponse.granularidade == str(granularidade))
    query = query.order_by(models.RawPortalResponse.data_coleta.asc())
    if raw_limit:
        query = query.limit(int(raw_limit))
    raws = query.all()

    for raw in raws:
        if not _can_process_raw(raw):
            stats["registros_ignorados"] += 1
            stats["observacoes"].append(
                f"raw_id={raw.id} ignorado por validacao/compatibilidade (status_validacao={raw.status_validacao})"
            )
            continue
        try:
            records, parsed_format = _extract_records(raw)
            if parsed_format in {"xls", "unknown"}:
                stats["registros_ignorados"] += 1
                stats["observacoes"].append(
                    f"raw_id={raw.id} ignorado: formato {parsed_format} ainda sem parser nesta etapa"
                )
                continue
            if not records:
                stats["registros_ignorados"] += 1
                stats["observacoes"].append(f"raw_id={raw.id} sem registros tabulares para normalizar")
                continue

            stats["raws_processados"] += 1
            if raw.modulo == "despesa_secretaria":
                created, ignored = normalizar_despesas_do_raw(db, raw, records)
                stats["despesas_criadas"] += created
                stats["registros_ignorados"] += ignored
            elif raw.modulo == "receita_classificacao":
                created, ignored = normalizar_receitas_do_raw(db, raw, records)
                stats["receitas_criadas"] += created
                stats["registros_ignorados"] += ignored
            else:
                stats["registros_ignorados"] += len(records)
                stats["observacoes"].append(f"raw_id={raw.id} modulo nao suportado no Silver minimo: {raw.modulo}")
                continue
            db.commit()
        except Exception as exc:
            db.rollback()
            stats["erros"] += 1
            logger.error("Erro ao normalizar RAW id=%s: %s", raw.id, exc, exc_info=True)
            stats["observacoes"].append(f"raw_id={raw.id} erro={exc}")

    dedupe_stats = deduplicar_despesas_normalizadas(
        db,
        target_year=target_year,
        mes_inicial=mes_inicial,
        mes_final=mes_final,
        granularidade=granularidade,
    )
    if int(dedupe_stats.get("registros_removidos", 0)) > 0:
        stats["observacoes"].append(
            "deduplicacao_silver_despesa: "
            f"removidas={dedupe_stats.get('registros_removidos', 0)} "
            f"grupos={dedupe_stats['grupos_duplicados']} "
            f"hash_atualizado={dedupe_stats.get('hash_atualizado', 0)}"
        )
    db.commit()
    stats["silver_despesa_deduplicacao"] = dedupe_stats

    return stats


def main() -> None:
    db = SessionLocal()
    try:
        result = normalizar_silver_pendentes(db)
        print(json.dumps(result, ensure_ascii=False, default=str))
    finally:
        db.close()


if __name__ == "__main__":
    main()
