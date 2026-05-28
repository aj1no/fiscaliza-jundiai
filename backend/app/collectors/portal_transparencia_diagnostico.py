import hashlib
import json
import logging
from datetime import datetime

import requests

from app.collectors.portal_source_catalog import PORTAL_SOURCE_CATALOG
from app.collectors.portal_source_validation import validate_portal_response

logger = logging.getLogger(__name__)


DEFAULT_PARAMS_BY_MODULE = {
    "receita_classificacao": {"ano": str(datetime.utcnow().year), "mes_inicial": "1", "mes_final": "12"},
    "despesa_classificacao_orcamentaria": {"ano": str(datetime.utcnow().year), "data_inicial": "1", "data_final": "12", "tipo": "1", "page": "1"},
    "despesa_unidade_gestao_secretaria": {"ano": str(datetime.utcnow().year), "data_inicial": "1", "data_final": "12", "tipo": "1", "tipo_download": "CSV", "executaConsulta": "true", "page": "1"},
    "licitacoes": {"ano": str(datetime.utcnow().year), "page": "0", "per_page": "20"},
    "contratos": {"tipo": "C", "ano": str(datetime.utcnow().year), "secretaria": "0", "page": "0", "per_page": "20"},
    "remuneracao": {"ano": str(datetime.utcnow().year), "mes": "1", "executaConsulta": "true", "tipo_download": "CSV", "limit": "200"},
}


def _build_diagnostic_result(item):
    endpoint = item.get("endpoint_real")
    if not endpoint:
        return {
            "modulo": item["modulo"],
            "url_visual": item["url_visual"],
            "url_real": None,
            "metodo": item.get("metodo", "GET"),
            "status_http": None,
            "content_type": None,
            "tamanho_bytes": 0,
            "hash": None,
            "registros_detectados": 0,
            "campos_detectados": [],
            "tem_total_geral": False,
            "tem_template_html": False,
            "tem_dados_tabulares": False,
            "possui_hierarquia": item.get("possui_hierarquia", False),
            "seguro_para_indicador": False,
            "status": "endpoint_pendente_descoberta",
            "observacoes": ["endpoint real pendente descoberta"],
        }

    method = str(item.get("metodo", "GET")).upper()
    params = DEFAULT_PARAMS_BY_MODULE.get(item["modulo"], {})
    session = requests.Session()
    session.headers.update(
        {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
            )
        }
    )

    try:
        response = session.request(method, endpoint, params=params, timeout=30)
        payload = response.content or b""
        hash_value = hashlib.sha256(payload).hexdigest() if payload else None
        validation = validate_portal_response(
            modulo=item["modulo"],
            url_real=endpoint,
            status_http=response.status_code,
            content_type=response.headers.get("Content-Type", ""),
            payload_bytes=payload,
        )
        return {
            "modulo": item["modulo"],
            "url_visual": item["url_visual"],
            "url_real": endpoint,
            "metodo": method,
            "status_http": response.status_code,
            "content_type": response.headers.get("Content-Type"),
            "tamanho_bytes": len(payload),
            "hash": hash_value,
            "registros_detectados": validation.get("registros_detectados", 0),
            "campos_detectados": validation.get("campos_detectados", []),
            "tem_total_geral": validation.get("tem_total_geral", False),
            "tem_template_html": validation.get("tem_template_html", False),
            "tem_dados_tabulares": validation.get("tem_dados_tabulares", False),
            "possui_hierarquia": validation.get("possui_hierarquia", False),
            "seguro_para_indicador": validation.get("seguro_para_indicador", False),
            "status": validation.get("status"),
            "observacoes": validation.get("observacoes", []),
        }
    except Exception as exc:
        logger.warning("Falha no diagnostico do modulo %s: %s", item["modulo"], exc)
        return {
            "modulo": item["modulo"],
            "url_visual": item["url_visual"],
            "url_real": endpoint,
            "metodo": method,
            "status_http": None,
            "content_type": None,
            "tamanho_bytes": 0,
            "hash": None,
            "registros_detectados": 0,
            "campos_detectados": [],
            "tem_total_geral": False,
            "tem_template_html": False,
            "tem_dados_tabulares": False,
            "possui_hierarquia": item.get("possui_hierarquia", False),
            "seguro_para_indicador": False,
            "status": "erro_http",
            "observacoes": [f"falha de conexao/consulta: {exc}"],
        }


def run_diagnostic():
    return [_build_diagnostic_result(item) for item in PORTAL_SOURCE_CATALOG]


def main():
    payload = {
        "gerado_em": datetime.utcnow().isoformat(),
        "fontes": run_diagnostic(),
    }
    print(json.dumps(payload, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()

