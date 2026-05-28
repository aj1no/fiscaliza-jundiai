import csv
import io
import os
import hashlib
import unicodedata
import re
import logging
import json
from datetime import datetime, date
from typing import Dict, Any, List, Optional, Tuple
from sqlalchemy.orm import Session
from app.models import models

logger = logging.getLogger(__name__)

# Constants
RECEITA_TOTAL_ORCAMENTARIA = "total_receita_orcamentaria"
RECEITA_TOTAL_EXTRA_ORCAMENTARIA = "total_receita_extra_orcamentaria"
RECEITA_TOTAL_GERAL = "total_geral_das_receitas"
RECEITA_CLASSIFICACAO_URL_VISUAL = "https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/ClassificacaoOrcamentaria#barra-superior"
GRANULARIDADES_PERMITIDAS = {"mensal", "anual", "acumulado_periodo"}

MESES_LABEL = {
    1: "Janeiro",
    2: "Fevereiro",
    3: "Marco",
    4: "Abril",
    5: "Maio",
    6: "Junho",
    7: "Julho",
    8: "Agosto",
    9: "Setembro",
    10: "Outubro",
    11: "Novembro",
    12: "Dezembro",
}


def infer_granularidade(
    mes_inicial: int,
    mes_final: int,
    granularidade: Optional[str] = None,
) -> str:
    explicit = str(granularidade or "").strip().lower()
    if explicit:
        if explicit not in GRANULARIDADES_PERMITIDAS:
            raise ValueError(
                f"Granularidade invalida: {granularidade}. Permitidas: {sorted(GRANULARIDADES_PERMITIDAS)}"
            )
        return explicit

    if mes_inicial == mes_final:
        return "mensal"
    if mes_inicial == 1 and mes_final == 12:
        return "anual"
    return "acumulado_periodo"


def validar_periodo(ano: int, mes_inicial: int, mes_final: int) -> Tuple[int, int, int]:
    try:
        ano_norm = int(ano)
        mes_i = int(mes_inicial)
        mes_f = int(mes_final)
    except Exception as exc:
        raise ValueError(f"Periodo invalido: {exc}") from exc

    if ano_norm < 2000 or ano_norm > 2100:
        raise ValueError("Ano fora do intervalo permitido (2000-2100).")
    if mes_i < 1 or mes_i > 12:
        raise ValueError("mes_inicial deve estar entre 1 e 12.")
    if mes_f < 1 or mes_f > 12:
        raise ValueError("mes_final deve estar entre 1 e 12.")
    if mes_i > mes_f:
        raise ValueError("mes_inicial nao pode ser maior que mes_final.")
    return ano_norm, mes_i, mes_f


def build_periodo_label(ano: int, mes_inicial: int, mes_final: int, granularidade: str) -> str:
    if granularidade == "mensal":
        return f"{MESES_LABEL.get(mes_inicial, mes_inicial)} de {ano}"
    if granularidade == "anual":
        return f"Ano {ano}"
    return f"{MESES_LABEL.get(mes_inicial, mes_inicial)} a {MESES_LABEL.get(mes_final, mes_final)} de {ano}"

def normalize_header(header: str) -> str:
    # remove accents, lower case, strip
    header = str(header or "")
    header = unicodedata.normalize('NFKD', header).encode('ASCII', 'ignore').decode('utf-8')
    header = header.strip().lower()
    
    # Mapping variations
    if "descricao" in header:
        return "descricao"
    if "orcado" in header or "previsto" in header:
        return "orcado"
    if "arrecadado" in header:
        return "arrecadado"
    if "rubrica" in header or "classificacao" in header:
        return "classificacao"
    if "tipo" in header:
        return "tipo"
    if "especie" in header:
        return "especie"
    if "situacao" in header:
        return "situacao"
    return header

def parse_and_validate_csv(
    csv_text: str,
    ano: int,
    mes_inicial: int,
    mes_final: int,
    granularidade: str = "acumulado_periodo",
) -> Dict[str, Any]:
    # Detect delimiter
    first_lines = csv_text[:4096]
    delimiter = ";"
    if "," in first_lines and ";" not in first_lines:
        delimiter = ","
    elif "\t" in first_lines:
        delimiter = "\t"

    # Normalize headers dynamically
    stream = io.StringIO(csv_text)
    reader = csv.reader(stream, delimiter=delimiter)
    try:
        raw_headers = next(reader)
    except StopIteration:
        raise ValueError("CSV vazio ou sem cabeçalhos")
        
    normalized_headers = [normalize_header(h) for h in raw_headers]
    
    # Required columns check
    required = {"classificacao", "descricao", "orcado", "arrecadado"}
    missing = required - set(normalized_headers)
    if missing:
        raise ValueError(f"CSV faltando colunas obrigatórias após normalização: {list(missing)}. Cabeçalhos encontrados: {raw_headers}")
        
    # Read rows
    rows = []
    has_tipo_3 = False
    tem_hierarquia = False
    
    for r in reader:
        if not r:
            continue
        row_dict = {}
        for idx, val in enumerate(r):
            if idx < len(normalized_headers):
                row_dict[normalized_headers[idx]] = val
                
        # Validate hierarchy or tipo 3
        tipo_val = str(row_dict.get("tipo", "")).strip().replace(",", ".")
        if tipo_val.endswith(".0"):
            tipo_val = tipo_val[:-2]
        
        desc = str(row_dict.get("descricao", "")).strip().upper()
        desc_norm = unicodedata.normalize('NFKD', desc).encode('ASCII', 'ignore').decode('utf-8')
        if tipo_val == "3" and "TOTAL RECEITA ORCAMENTARIA" in desc_norm:
            has_tipo_3 = True
            
        classif = str(row_dict.get("classificacao", ""))
        if "." in classif:
            tem_hierarquia = True
            
        rows.append(row_dict)
        
    return {
        "rows": rows,
        "normalized_headers": normalized_headers,
        "has_tipo_3": has_tipo_3,
        "tem_hierarquia": tem_hierarquia,
    }

def salvar_raw_receitas_csv(
    db: Session,
    csv_text: str,
    ano: int,
    mes_inicial: int,
    mes_final: int,
    granularidade: Optional[str] = None,
    url_origem: Optional[str] = None,
) -> models.RawPortalResponse:
    ano, mes_inicial, mes_final = validar_periodo(ano, mes_inicial, mes_final)
    granularidade_resolvida = infer_granularidade(
        mes_inicial=mes_inicial,
        mes_final=mes_final,
        granularidade=granularidade,
    )
    periodo_label = build_periodo_label(ano, mes_inicial, mes_final, granularidade_resolvida)

    # 1. Parse and validate
    parsed = parse_and_validate_csv(csv_text, ano, mes_inicial, mes_final, granularidade_resolvida)
    
    # 2. Re-serialize CSV with normalized headers!
    output_stream = io.StringIO()
    writer = csv.DictWriter(output_stream, fieldnames=parsed["normalized_headers"], delimiter=";")
    writer.writeheader()
    for row in parsed["rows"]:
        writer.writerow(row)
    normalized_csv_text = output_stream.getvalue()
    
    # Calculate dates
    import calendar
    _, last_day = calendar.monthrange(ano, mes_final)
    data_inicio = date(ano, mes_inicial, 1)
    data_fim = date(ano, mes_final, last_day)
    
    # Calculate hash of normalized content
    hash_conteudo = hashlib.sha256(normalized_csv_text.encode("utf-8")).hexdigest()
    
    # Write to local file to match scraper architecture
    storage_path = "storage/raw/portal_transparencia"
    raw_dir = os.path.join(storage_path, "raw_responses", "receita_classificacao")
    os.makedirs(raw_dir, exist_ok=True)
    filename = f"{hash_conteudo}.csv"
    file_path = os.path.join(raw_dir, filename)
    
    with open(file_path, "w", encoding="utf-8") as f:
        f.write(normalized_csv_text)
        
    # Check if raw response with same hash and period exists to avoid duplicates.
    # (hash isolado pode se repetir em outro ano/periodo e nao deve herdar metadados)
    existing = db.query(models.RawPortalResponse).filter(
        models.RawPortalResponse.hash_conteudo == hash_conteudo,
        models.RawPortalResponse.modulo == "receita_classificacao",
        models.RawPortalResponse.ano == ano,
        models.RawPortalResponse.mes_inicial == mes_inicial,
        models.RawPortalResponse.mes_final == mes_final,
        models.RawPortalResponse.granularidade == granularidade_resolvida,
    ).first()
    if existing:
        existing.caminho_arquivo = file_path
        existing.conteudo_texto = normalized_csv_text
        existing.content_type = "text/csv"
        existing.passou_validacao = True
        existing.status_validacao = "valido"
        existing.tem_dados_tabulares = True
        existing.tem_total_geral = parsed["has_tipo_3"]
        existing.seguro_para_indicador = parsed["has_tipo_3"]
        existing.possui_hierarquia = parsed["tem_hierarquia"]
        existing.observacoes = (
            f"Importado via API em {datetime.utcnow().isoformat()} | "
            f"periodo={periodo_label} | arquivo={url_origem or 'upload.csv'}"
        )
        db.commit()
        return existing

    parametros = {
        "ano": ano,
        "mes_inicial": mes_inicial,
        "mes_final": mes_final,
        "granularidade": granularidade_resolvida,
        "periodo_label": periodo_label,
        "arquivo_origem": url_origem,
    }

    raw_response = models.RawPortalResponse(
        fonte="portal_transparencia",
        modulo="receita_classificacao",
        url_visual=RECEITA_CLASSIFICACAO_URL_VISUAL,
        url_real=RECEITA_CLASSIFICACAO_URL_VISUAL,
        metodo="POST",
        parametros_json=json.dumps(parametros, ensure_ascii=False),
        ano=ano,
        # mes de referencia operacional (mantido por compatibilidade do pipeline Gold atual)
        mes=mes_final,
        mes_inicial=mes_inicial,
        mes_final=mes_final,
        data_inicio=data_inicio,
        data_fim=data_fim,
        granularidade=granularidade_resolvida,
        status_http=200,
        content_type="text/csv",
        tamanho_bytes=len(normalized_csv_text.encode("utf-8")),
        hash_conteudo=hash_conteudo,
        caminho_arquivo=file_path,
        conteudo_texto=normalized_csv_text,
        passou_validacao=True,
        status_validacao="valido",
        tem_dados_tabulares=True,
        tem_total_geral=parsed["has_tipo_3"],
        possui_hierarquia=parsed["tem_hierarquia"],
        seguro_para_indicador=parsed["has_tipo_3"],
        observacoes=(
            f"Importado via API em {datetime.utcnow().isoformat()} | "
            f"periodo={periodo_label} | arquivo={url_origem or 'upload.csv'}"
        ),
    )
    db.add(raw_response)
    db.commit()
    db.refresh(raw_response)
    return raw_response
