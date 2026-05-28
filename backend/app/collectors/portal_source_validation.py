import csv
import io
import json
from decimal import Decimal, InvalidOperation


TEMPLATE_MARKERS = [
    "{{result.",
    "{{soma",
    "ng-repeat",
    "ng-controller",
    "angular",
    "download em csv",
    "download em xls",
    "download em txt",
]

EXPECTED_FIELDS_BY_MODULE = {
    "receita_classificacao": {"rubrica_receita", "descricao", "orcado", "arrecadado"},
    "despesa_secretaria": {"descricao", "empenhado", "liquidado", "pago"},
    "despesa_classificacao_orcamentaria": {"descricao", "empenhado", "liquidado", "pago"},
    "despesa_unidade_gestao_secretaria": {"descricao", "empenhado", "liquidado", "pago"},
    "contrato": {"numero_contrato", "ano_contrato"},
    "contratos": {"numero_contrato", "ano_contrato"},
    "licitacao": {"licitacao", "exercicio"},
    "licitacoes": {"licitacao", "exercicio"},
    "remuneracao_servidores": {"nome", "secretaria", "valor_total_mes"},
    "remuneracao": {"nome", "secretaria", "valor_total_mes"},
}

STATUS_VALUES = {
    "fonte_valida",
    "fonte_invalida",
    "html_template_detectado",
    "sem_dados_tabulares",
    "endpoint_pendente_descoberta",
    "json_valido",
    "csv_valido",
    "xls_valido",
    "erro_http",
    "formato_desconhecido",
}


def safe_money_to_decimal(value):
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    lowered = text.lower()
    if lowered in {"nan", "none", "null", "n/a", "-", "--", "sem dado", "indisponivel"}:
        return None

    clean = (
        text.replace("R$", "")
        .replace(" ", "")
        .replace(".", "")
        .replace(",", ".")
    )
    try:
        return Decimal(clean)
    except (InvalidOperation, ValueError):
        return None


def _decode_text(payload_bytes):
    if not payload_bytes:
        return ""
    for encoding in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return payload_bytes.decode(encoding)
        except UnicodeDecodeError:
            continue
    return payload_bytes.decode("utf-8", errors="replace")


def _records_from_json(payload):
    if isinstance(payload, list):
        return payload
    if isinstance(payload, dict):
        for key in ("retorno", "data", "items", "licitacoes", "contratos"):
            value = payload.get(key)
            if isinstance(value, list):
                return value
    return []


def _classification_hierarchy_detected(records):
    for row in records:
        if not isinstance(row, dict):
            continue
        token = str(
            row.get("rubrica_receita")
            or row.get("classificacao")
            or row.get("codigo")
            or ""
        )
        digits = "".join(ch for ch in token if ch.isdigit())
        if len(digits) >= 8:
            return True
    return False


def _has_total_geral(records):
    for row in records:
        if not isinstance(row, dict):
            continue
        for key in ("descricao", "titulo", "nome"):
            value = str(row.get(key) or "").strip().lower()
            if "total geral" in value:
                return True
    return False


def _detect_template_html(text):
    lowered = (text or "").lower()
    return any(marker in lowered for marker in TEMPLATE_MARKERS)


def validate_portal_response(
    *,
    modulo,
    url_real,
    status_http,
    content_type,
    payload_bytes,
    endpoint_pendente_descoberta=False,
):
    result = {
        "modulo": modulo,
        "url_real": url_real,
        "status": "fonte_invalida",
        "fonte_valida": False,
        "fonte_invalida": True,
        "html_template_detectado": False,
        "sem_dados_tabulares": False,
        "endpoint_pendente_descoberta": bool(endpoint_pendente_descoberta),
        "json_valido": False,
        "csv_valido": False,
        "xls_valido": False,
        "erro_http": False,
        "formato_desconhecido": False,
        "registros_detectados": 0,
        "campos_detectados": [],
        "tem_total_geral": False,
        "tem_template_html": False,
        "tem_dados_tabulares": False,
        "possui_hierarquia": False,
        "seguro_para_indicador": False,
        "observacoes": [],
    }

    if endpoint_pendente_descoberta:
        result["status"] = "endpoint_pendente_descoberta"
        result["observacoes"].append("endpoint real ainda pendente descoberta para este modulo")
        return result

    if status_http is None or int(status_http) >= 400:
        result["status"] = "erro_http"
        result["erro_http"] = True
        result["observacoes"].append(f"status_http={status_http}")
        return result

    if not payload_bytes:
        result["status"] = "sem_dados_tabulares"
        result["sem_dados_tabulares"] = True
        result["observacoes"].append("resposta vazia")
        return result

    normalized_content_type = (content_type or "").lower()
    text_payload = _decode_text(payload_bytes)
    lowered = text_payload.lower()

    if "html" in normalized_content_type or "<html" in lowered or "<!doctype html" in lowered:
        result["tem_template_html"] = _detect_template_html(text_payload)
        result["html_template_detectado"] = result["tem_template_html"]
        result["tem_dados_tabulares"] = "<table" in lowered and "</table>" in lowered
        if result["tem_template_html"]:
            result["status"] = "html_template_detectado"
            result["observacoes"].append("padroes de template/angular detectados em HTML")
            return result
        result["status"] = "sem_dados_tabulares"
        result["sem_dados_tabulares"] = True
        result["observacoes"].append("html visual detectado sem dados estruturados validos")
        return result

    if "json" in normalized_content_type or lowered.strip().startswith(("{", "[")):
        try:
            payload = json.loads(text_payload)
        except json.JSONDecodeError:
            result["status"] = "formato_desconhecido"
            result["formato_desconhecido"] = True
            result["observacoes"].append("conteudo informado como json, mas parse falhou")
            return result

        records = _records_from_json(payload)
        if not records:
            result["status"] = "sem_dados_tabulares"
            result["sem_dados_tabulares"] = True
            result["observacoes"].append("json sem lista de registros")
            return result

        first = next((row for row in records if isinstance(row, dict)), None)
        if not first:
            result["status"] = "sem_dados_tabulares"
            result["sem_dados_tabulares"] = True
            result["observacoes"].append("json com itens nao tabulares")
            return result

        expected = EXPECTED_FIELDS_BY_MODULE.get(modulo, set())
        detected = set(first.keys())
        has_expected = not expected or bool(expected.intersection(detected))
        if not has_expected:
            result["status"] = "sem_dados_tabulares"
            result["sem_dados_tabulares"] = True
            result["observacoes"].append("json sem campos esperados para o modulo")
            result["campos_detectados"] = sorted(detected)
            return result

        result["status"] = "json_valido"
        result["json_valido"] = True
        result["fonte_valida"] = True
        result["fonte_invalida"] = False
        result["registros_detectados"] = len(records)
        result["campos_detectados"] = sorted(detected)
        result["tem_dados_tabulares"] = True
        result["tem_total_geral"] = _has_total_geral(records)
        result["possui_hierarquia"] = _classification_hierarchy_detected(records)
        result["seguro_para_indicador"] = True
        if modulo == "receita_classificacao" and result["possui_hierarquia"] and not result["tem_total_geral"]:
            result["seguro_para_indicador"] = False
            result["observacoes"].append(
                "estrutura hierarquica sem Total Geral oficial; soma direta insegura"
            )
        return result

    if "csv" in normalized_content_type or ("\n" in text_payload and ";" in text_payload):
        try:
            reader = csv.DictReader(io.StringIO(text_payload), delimiter=";")
            records = [row for row in reader if row]
        except Exception:
            records = []
        if not records:
            result["status"] = "sem_dados_tabulares"
            result["sem_dados_tabulares"] = True
            result["observacoes"].append("csv vazio ou invalido")
            return result

        first = next((row for row in records if isinstance(row, dict)), None)
        detected = set(first.keys()) if first else set()
        expected = EXPECTED_FIELDS_BY_MODULE.get(modulo, set())
        has_expected = not expected or bool(expected.intersection(detected))
        if not has_expected:
            result["status"] = "sem_dados_tabulares"
            result["sem_dados_tabulares"] = True
            result["campos_detectados"] = sorted(detected)
            result["observacoes"].append("csv sem cabecalho esperado para o modulo")
            return result

        result["status"] = "csv_valido"
        result["csv_valido"] = True
        result["fonte_valida"] = True
        result["fonte_invalida"] = False
        result["registros_detectados"] = len(records)
        result["campos_detectados"] = sorted(detected)
        result["tem_dados_tabulares"] = True
        result["tem_total_geral"] = _has_total_geral(records)
        result["possui_hierarquia"] = _classification_hierarchy_detected(records)
        result["seguro_para_indicador"] = not (
            modulo == "receita_classificacao"
            and result["possui_hierarquia"]
            and not result["tem_total_geral"]
        )
        if not result["seguro_para_indicador"]:
            result["observacoes"].append(
                "csv de receita sem Total Geral confiavel; manter como parcial/inseguro"
            )
        return result

    if "spreadsheet" in normalized_content_type or "excel" in normalized_content_type:
        result["status"] = "xls_valido"
        result["xls_valido"] = True
        result["fonte_valida"] = True
        result["fonte_invalida"] = False
        result["tem_dados_tabulares"] = True
        result["seguro_para_indicador"] = False
        result["observacoes"].append("arquivo xls detectado; parsing estruturado pendente")
        return result

    result["status"] = "formato_desconhecido"
    result["formato_desconhecido"] = True
    result["observacoes"].append("formato de resposta nao reconhecido")
    return result
