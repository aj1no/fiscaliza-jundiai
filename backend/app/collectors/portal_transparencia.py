import hashlib
import csv
import io
import json
import logging
import os
import traceback
import time
from calendar import monthrange
from datetime import date, datetime
from urllib.parse import urlencode

import requests
from bs4 import BeautifulSoup

from app.collectors.portal_source_catalog import PORTAL_SOURCE_CATALOG
from app.collectors.portal_source_validation import validate_portal_response
from app.database.database import SessionLocal
from app.ingestion.downloader import Downloader
from app.models import models

logger = logging.getLogger(__name__)


class PortalTransparenciaCollector:
    BASE_URL = "https://transparencia.jundiai.sp.gov.br/"
    MENU_LINKS_URL = "https://web.cijun.sp.gov.br/PMJ/MI/V1/Links?"
    LICITACOES_PAGE_URL = "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/Licitacao"
    LICITACOES_API_URL = "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesaPorLicitacao"
    DESPESAS_CLASSIFICACAO_PAGE_URL = "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/ClassificacaoOrcamentaria"
    DESPESAS_CLASSIFICACAO_API_URL = "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesasPorClassificacao"
    CONTRATOS_PAGE_URL = "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/Contrato"
    CONTRATOS_API_URL = "https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/GetDespesaPorContrato"
    RECEITAS_CLASSIFICACAO_PAGE_URL = "https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/ClassificacaoOrcamentaria"
    RECEITAS_CLASSIFICACAO_API_URL = "https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/GetReceitasPorClassificacao"
    REMUNERACAO_PAGE_URL = "https://web21.cijun.sp.gov.br/PMJ/YC/Funcionalismo/Remuneracao"
    STORAGE_PATH = "storage/raw/portal_transparencia"
    DEFAULT_LIMIT = 100
    DEFAULT_PAGE_SIZE = 100
    MAX_PAGE_SIZE = 100
    MAX_LIMIT = 1000
    DEFAULT_FINANCIAL_LIMIT = 150
    MAX_FINANCIAL_LIMIT = 500
    DEFAULT_REMUNERACAO_LIMIT = 10000
    MAX_REMUNERACAO_LIMIT = 20000
    DEFAULT_MAX_ANOS_COLETA = 10
    MAX_MAX_ANOS_COLETA = 15
    DYNAMIC_FINANCIAL_TYPES = {
        "despesa_secretaria",
        "contrato",
        "receita_classificacao",
        "remuneracao_servidores",
    }
    REQUIRED_KEYS_BY_CATEGORY = {
        "licitacao": ("licitacao", "exercicio"),
        "despesa_secretaria": ("descricao", "empenhado", "liquidado", "pago"),
        "contrato": ("numero_contrato", "ano_contrato"),
        "receita_classificacao": ("rubrica_receita", "descricao"),
        "remuneracao_servidores": ("nome", "secretaria", "valor_total_mes"),
    }
    MODULE_VISUAL_URLS = {
        item["modulo"]: item["url_visual"]
        for item in PORTAL_SOURCE_CATALOG
        if item.get("url_visual")
    }

    def __init__(self):
        os.makedirs(self.STORAGE_PATH, exist_ok=True)
        self.session = requests.Session()
        self.session.headers.update({
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
            ),
            "Accept": "application/json, text/html;q=0.9, */*;q=0.8",
        })

    def _json_dump(self, payload):
        return json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))

    def _normalize_snapshot_observations(self, observations):
        clean = []
        for item in observations or []:
            text = str(item or "").strip()
            if text:
                clean.append(text)
        return clean

    def _period_label(self, period):
        year = int(period.get("ano"))
        if period.get("granularidade") == "mensal" and period.get("mes"):
            return f"{year}/{int(period['mes']):02d}"
        return str(year)

    def _period_month_bounds(self, period):
        if period.get("granularidade") == "mensal" and period.get("mes"):
            month = int(period["mes"])
            return month, month
        return 1, 12

    def _period_bounds(self, year, month=None):
        if month is None:
            return date(year, 1, 1), date(year, 12, 31)
        last_day = monthrange(year, month)[1]
        return date(year, month, 1), date(year, month, last_day)

    def _resolve_period_metadata(self, config, year, *, supports_month=False, fixed_month=None):
        if fixed_month is not None:
            start, end = self._period_bounds(year, fixed_month)
            return {
                "ano": year,
                "mes": fixed_month,
                "data_inicio": start,
                "data_fim": end,
                "granularidade": "mensal",
            }

        if supports_month and str(config.get("granularidade", "anual")).lower() == "mensal":
            month = int(config.get("mes") or 1)
            start, end = self._period_bounds(year, month)
            return {
                "ano": year,
                "mes": month,
                "data_inicio": start,
                "data_fim": end,
                "granularidade": "mensal",
            }

        start, end = self._period_bounds(year, None)
        return {
            "ano": year,
            "mes": None,
            "data_inicio": start,
            "data_fim": end,
            "granularidade": "anual",
        }

    def _save_raw_portal_response(
        self,
        db,
        *,
        modulo,
        url_visual,
        url_real,
        metodo,
        params,
        response,
        ano=None,
        mes=None,
        data_inicio=None,
        data_fim=None,
        granularidade="anual",
        endpoint_pendente_descoberta=False,
        observacoes=None,
    ):
        try:
            payload_bytes = response.content if response is not None else b""
            status_http = response.status_code if response is not None else None
            content_type = response.headers.get("Content-Type", "") if response is not None else ""
            hash_conteudo = hashlib.sha256(payload_bytes).hexdigest() if payload_bytes else None

            extension = Downloader.infer_extension(response.url if response is not None else url_real, content_type)
            raw_dir = os.path.join(self.STORAGE_PATH, "raw_responses", modulo)
            os.makedirs(raw_dir, exist_ok=True)
            filename = f"{hash_conteudo or 'sem_hash'}.{extension}"
            file_path = os.path.join(raw_dir, filename)
            if payload_bytes and not os.path.exists(file_path):
                with open(file_path, "wb") as raw_file:
                    raw_file.write(payload_bytes)

            validation = validate_portal_response(
                modulo=modulo,
                url_real=url_real,
                status_http=status_http,
                content_type=content_type,
                payload_bytes=payload_bytes,
                endpoint_pendente_descoberta=endpoint_pendente_descoberta,
            )
            validation_observacoes = list(validation.get("observacoes") or [])
            if observacoes:
                validation_observacoes.extend(str(obs).strip() for obs in observacoes if str(obs).strip())

            raw_entry = models.RawPortalResponse(
                fonte="portal_transparencia",
                modulo=modulo,
                url_visual=url_visual,
                url_real=url_real,
                metodo=(metodo or "GET").upper(),
                parametros_json=self._json_dump(params or {}),
                ano=ano,
                mes=mes,
                data_inicio=data_inicio,
                data_fim=data_fim,
                granularidade=granularidade,
                status_http=status_http,
                content_type=content_type,
                tamanho_bytes=len(payload_bytes or b""),
                hash_conteudo=hash_conteudo,
                caminho_arquivo=file_path if payload_bytes else None,
                conteudo_texto=payload_bytes[:12000].decode("utf-8", errors="replace") if payload_bytes else None,
                data_coleta=datetime.utcnow(),
                passou_validacao=bool(validation.get("fonte_valida")),
                status_validacao=validation.get("status"),
                motivo_rejeicao=None if validation.get("fonte_valida") else "; ".join(validation_observacoes)[:2000],
                tem_template_html=bool(validation.get("tem_template_html")),
                tem_dados_tabulares=bool(validation.get("tem_dados_tabulares")),
                tem_total_geral=bool(validation.get("tem_total_geral")),
                possui_hierarquia=bool(validation.get("possui_hierarquia")),
                seguro_para_indicador=bool(validation.get("seguro_para_indicador")),
                observacoes="; ".join(validation_observacoes)[:3000] if validation_observacoes else None,
            )
            db.add(raw_entry)
            db.commit()
            return raw_entry, validation
        except Exception as raw_error:
            db.rollback()
            logger.warning(
                "Falha ao registrar RAW/Bronze para modulo %s: %s",
                modulo,
                raw_error,
            )
            return None, {
                "status": "fonte_invalida",
                "fonte_valida": False,
                "observacoes": [f"erro_ao_salvar_raw={raw_error}"],
            }

    def _record_snapshot(
        self,
        db,
        *,
        categoria,
        tipo_documento,
        ano,
        endpoint,
        params,
        status_code,
        registros_encontrados,
        registros_coletados,
        registros_novos=0,
        registros_atualizados=0,
        limite_aplicado,
        total_itens_informado=None,
        hash_conteudo=None,
        coleta_completa=False,
        nivel_confiabilidade="parcial",
        observacoes=None,
        mes=None,
        data_inicio=None,
        data_fim=None,
        granularidade="anual",
    ):
        snapshot = models.ColetaSnapshot(
            fonte="portal_transparencia",
            categoria=categoria,
            tipo_documento=tipo_documento,
            ano=ano,
            mes=mes,
            data_inicio=data_inicio,
            data_fim=data_fim,
            granularidade=granularidade,
            endpoint=endpoint,
            parametros=self._json_dump(params or {}),
            status_code=status_code,
            coleta_completa=bool(coleta_completa),
            registros_encontrados=int(registros_encontrados or 0),
            registros_coletados=int(registros_coletados or 0),
            registros_novos=int(registros_novos or 0),
            registros_atualizados=int(registros_atualizados or 0),
            limite_aplicado=limite_aplicado,
            total_itens_informado=total_itens_informado,
            hash_conteudo=hash_conteudo,
            nivel_confiabilidade=nivel_confiabilidade,
            motivo_incompletude="; ".join(self._normalize_snapshot_observations(observacoes)),
            observacoes=self._json_dump(self._normalize_snapshot_observations(observacoes)),
            criado_em=datetime.utcnow(),
        )
        db.add(snapshot)
        db.commit()
        return snapshot

    def _is_dynamic_financial(self, tipo_documento):
        return (tipo_documento or "") in self.DYNAMIC_FINANCIAL_TYPES

    def _reset_document_artifacts(self, db, document_id):
        processed_ids = [
            item.id for item in db.query(models.DocumentoProcessado.id).filter(
                models.DocumentoProcessado.documento_bruto_id == document_id
            ).all()
        ]
        if processed_ids:
            db.query(models.DocumentoChunk).filter(
                models.DocumentoChunk.documento_processado_id.in_(processed_ids)
            ).delete(synchronize_session=False)
            db.query(models.EntidadeExtraida).filter(
                models.EntidadeExtraida.documento_processado_id.in_(processed_ids)
            ).delete(synchronize_session=False)
            db.query(models.DocumentoEntidade).filter(
                models.DocumentoEntidade.documento_id.in_(processed_ids)
            ).delete(synchronize_session=False)
            db.query(models.DocumentoProcessado).filter(
                models.DocumentoProcessado.documento_bruto_id == document_id
            ).delete(synchronize_session=False)

        db.query(models.Despesa).filter(
            models.Despesa.fonte_documento_id == document_id
        ).delete(synchronize_session=False)
        db.query(models.Receita).filter(
            models.Receita.fonte_documento_id == document_id
        ).delete(synchronize_session=False)
        db.query(models.ServidorRemuneracao).filter(
            models.ServidorRemuneracao.fonte_documento_id == document_id
        ).delete(synchronize_session=False)

    def _validate_records_shape(self, category, records):
        if not isinstance(records, list):
            raise ValueError(f"Formato inesperado para {category}: esperado array, recebido {type(records).__name__}")
        if not records:
            return
        first = next((item for item in records if isinstance(item, dict)), None)
        if first is None:
            raise ValueError(f"Formato inesperado para {category}: itens nao sao objetos")
        required = self.REQUIRED_KEYS_BY_CATEGORY.get(category, ())
        missing = [field for field in required if field not in first]
        if missing:
            raise ValueError(
                f"Formato inesperado para {category}: campos obrigatorios ausentes no retorno: {missing}"
            )

    def _fetch(self, url, **kwargs):
        logger.info("Portal Transparencia acessando URL: %s", url)
        response = self.session.get(url, timeout=30, **kwargs)
        logger.info("Portal Transparencia status_code=%s URL=%s", response.status_code, url)
        response.raise_for_status()
        return response

    def _investigate_sources(self):
        details = []
        endpoints_found = 0

        home_response = self._fetch(self.BASE_URL)
        home_soup = BeautifulSoup(home_response.text, "html.parser")
        home_links = [link.get("href") for link in home_soup.select("a[href]")]
        endpoints_found += len([
            href for href in home_links
            if href and any(token in href.lower() for token in ("csv", "xls", "json", "api", "despesas"))
        ])
        details.append(
            f"home_url={self.BASE_URL}; status_code={home_response.status_code}; "
            f"links_encontrados={len(home_links)}"
        )

        menu_response = self._fetch(self.MENU_LINKS_URL)
        menu_links = menu_response.json()
        if not isinstance(menu_links, list):
            menu_links = []

        menu_urls = [item.get("URL") or item.get("url") or "" for item in menu_links if isinstance(item, dict)]
        menu_endpoints = [
            url for url in menu_urls
            if any(token in url.lower() for token in ("csv", "xls", "json", "api", "despesas", "licitacao"))
        ]
        endpoints_found += len(menu_endpoints)
        details.append(
            f"menu_url={self.MENU_LINKS_URL}; status_code={menu_response.status_code}; "
            f"links_encontrados={len(menu_links)}; endpoints_exportacoes_encontrados={len(menu_endpoints)}"
        )

        page_response = self._fetch(self.LICITACOES_PAGE_URL)
        page_soup = BeautifulSoup(page_response.text, "html.parser")
        page_text = page_soup.get_text(" ", strip=True)
        page_links = [link.get("href") for link in page_soup.select("a[href]")]
        if "GetDespesaPorLicitacao" in page_response.text:
            endpoints_found += 1
        details.append(
            f"pagina_licitacoes={self.LICITACOES_PAGE_URL}; status_code={page_response.status_code}; "
            f"links_encontrados={len(page_links)}; contem_endpoint_json="
            f"{'sim' if 'GetDespesaPorLicitacao' in page_response.text else 'nao'}; "
            f"titulo_pagina={page_text[:120]}"
        )

        remuneration_response = self._fetch(self.REMUNERACAO_PAGE_URL)
        remuneration_soup = BeautifulSoup(remuneration_response.text, "html.parser")
        remuneration_links = [link.get("href") for link in remuneration_soup.select("a[href]")]
        has_remuneration_endpoint = "GetRemuneracaoDosFuncionarios" in remuneration_response.text
        has_remuneration_download = "tipo_download" in remuneration_response.text
        endpoints_found += int(has_remuneration_endpoint) + int(has_remuneration_download)
        details.append(
            f"pagina_remuneracao={self.REMUNERACAO_PAGE_URL}; status_code={remuneration_response.status_code}; "
            f"links_encontrados={len(remuneration_links)}; contem_endpoint_json="
            f"{'sim' if has_remuneration_endpoint else 'nao'}; contem_exportacao_csv="
            f"{'sim' if has_remuneration_download else 'nao'}"
        )

        details.append(f"total_endpoints_exportacoes_encontrados={endpoints_found}")
        return details

    def _env_int(self, name, default, minimum=None, maximum=None):
        raw_value = os.getenv(name)
        if raw_value is None or raw_value.strip() == "":
            value = default
        else:
            try:
                value = int(raw_value)
            except ValueError:
                logger.warning(
                    "Valor inválido para %s=%s. Usando padrão %s.",
                    name,
                    raw_value,
                    default,
                )
                value = default

        if minimum is not None:
            value = max(minimum, value)
        if maximum is not None:
            value = min(maximum, value)
        return value

    def _env_is_set(self, name):
        raw_value = os.getenv(name)
        return raw_value is not None and raw_value.strip() != ""

    def _decode_text(self, content):
        for encoding in ("utf-8-sig", "cp1252", "latin-1"):
            try:
                return content.decode(encoding)
            except UnicodeDecodeError:
                continue
        return content.decode("utf-8", errors="replace")

    def _default_reference_month(self):
        return max(1, datetime.utcnow().month - 1)

    def _collect_config(self):
        ano_base = self._env_int("PORTAL_TRANSPARENCIA_ANO", datetime.utcnow().year, 2000, 2100)
        ano_inicial = self._env_int("PORTAL_TRANSPARENCIA_ANO_INICIAL", ano_base, 2000, 2100)
        ano_final = self._env_int("PORTAL_TRANSPARENCIA_ANO_FINAL", ano_base, 2000, 2100)
        if ano_inicial > ano_final:
            ano_inicial, ano_final = ano_final, ano_inicial

        max_anos_coleta = self._env_int(
            "PORTAL_TRANSPARENCIA_MAX_ANOS_COLETA",
            self.DEFAULT_MAX_ANOS_COLETA,
            1,
            self.MAX_MAX_ANOS_COLETA,
        )
        total_anos = (ano_final - ano_inicial) + 1
        if total_anos > max_anos_coleta:
            ano_inicial = ano_final - (max_anos_coleta - 1)
            logger.warning(
                "Janela de anos reduzida por seguranca: PORTAL_TRANSPARENCIA_MAX_ANOS_COLETA=%s; "
                "novo intervalo=%s-%s",
                max_anos_coleta,
                ano_inicial,
                ano_final,
            )

        mes_padrao = self._env_int("PORTAL_TRANSPARENCIA_MES", self._default_reference_month(), 1, 12)
        mes_inicial = self._env_int("PORTAL_TRANSPARENCIA_MES_INICIAL", mes_padrao, 1, 12)
        mes_final = self._env_int("PORTAL_TRANSPARENCIA_MES_FINAL", mes_padrao, 1, 12)
        if mes_inicial > mes_final:
            mes_inicial, mes_final = mes_final, mes_inicial
        granularidade = str(os.getenv("PORTAL_TRANSPARENCIA_GRANULARIDADE", "anual")).strip().lower()
        if granularidade not in {"anual", "mensal"}:
            granularidade = "anual"

        return {
            "ano": ano_base,
            "ano_inicial": ano_inicial,
            "ano_final": ano_final,
            "max_anos_coleta": max_anos_coleta,
            "mes": mes_padrao,
            "mes_inicial": mes_inicial,
            "mes_final": mes_final,
            "mes_intervalo_customizado": (
                self._env_is_set("PORTAL_TRANSPARENCIA_MES")
                or self._env_is_set("PORTAL_TRANSPARENCIA_MES_INICIAL")
                or self._env_is_set("PORTAL_TRANSPARENCIA_MES_FINAL")
            ),
            "granularidade": granularidade,
            "limit": self._env_int("PORTAL_TRANSPARENCIA_LIMIT", self.DEFAULT_LIMIT, 1, self.MAX_LIMIT),
            "page_size": self._env_int(
                "PORTAL_TRANSPARENCIA_PAGE_SIZE",
                self.DEFAULT_PAGE_SIZE,
                1,
                self.MAX_PAGE_SIZE,
            ),
            "despesas_secretaria_limit": self._env_int(
                "PORTAL_TRANSPARENCIA_DESPESAS_SECRETARIA_LIMIT",
                self.DEFAULT_FINANCIAL_LIMIT,
                1,
                self.MAX_FINANCIAL_LIMIT,
            ),
            "contratos_limit": self._env_int(
                "PORTAL_TRANSPARENCIA_CONTRATOS_LIMIT",
                self.DEFAULT_FINANCIAL_LIMIT,
                1,
                self.MAX_FINANCIAL_LIMIT,
            ),
            "receitas_limit": self._env_int(
                "PORTAL_TRANSPARENCIA_RECEITAS_LIMIT",
                self.DEFAULT_FINANCIAL_LIMIT,
                1,
                self.MAX_FINANCIAL_LIMIT,
            ),
            "remuneracao_limit": self._env_int(
                "PORTAL_TRANSPARENCIA_REMUNERACAO_LIMIT",
                self.DEFAULT_REMUNERACAO_LIMIT,
                1,
                self.MAX_REMUNERACAO_LIMIT,
            ),
        }

    def _iter_years(self, config):
        return list(range(config["ano_inicial"], config["ano_final"] + 1))

    def _remuneracao_month_window(self, config, year):
        if config.get("mes_intervalo_customizado"):
            return config["mes_inicial"], config["mes_final"]

        current_year = datetime.utcnow().year
        if year < current_year:
            return 1, 12

        return 1, self._default_reference_month()

    def _licitacoes_params(self, year, page, per_page):
        return {
            "ano": str(year),
            "licitacao": "",
            "modalidade": "0",
            "objeto": "",
            "data_inicial": "",
            "data_final": "",
            "page": str(page),
            "per_page": str(per_page),
        }

    def _build_public_url(self, record):
        params = {
            "ano": record.get("exercicio") or datetime.utcnow().year,
            "licitacao": record.get("licitacao") or "",
            "modalidade": record.get("codigo_modalidade") or "0",
            "objeto": "",
            "data_inicial": "",
            "data_final": "",
        }
        return f"{self.LICITACOES_PAGE_URL}?{urlencode(params)}"

    def _build_title(self, record):
        number = record.get("licitacao") or "sem numero"
        year = record.get("exercicio") or datetime.utcnow().year
        modalidade = (record.get("modalidade") or "Licitação").strip()
        descricao = (record.get("descricao") or "Sem descrição").strip()
        title = f"Licitação {number}/{year} - {modalidade} - {descricao}"
        return title[:255]

    def _normalize_record(self, record, title, public_url, content_hash=None):
        year = record.get("exercicio")
        try:
            year = int(year) if year is not None else None
        except (TypeError, ValueError):
            year = None

        return {
            "fonte": "portal_transparencia",
            "tipo_documento": "licitacao",
            "titulo": title,
            "numero_licitacao": record.get("licitacao"),
            "modalidade": record.get("modalidade"),
            "objeto": record.get("descricao"),
            "data_publicacao": None,
            "data_referencia": None,
            "ano": year,
            "orgao": None,
            "valor": None,
            "registro_preco": record.get("registro_preco"),
            "codigo_modalidade": record.get("codigo_modalidade"),
            "url_origem": public_url,
            "hash_arquivo": content_hash,
            "data_coleta": None,
            "status_processamento": "coletado",
        }

    def _raw_payload(self, record, params, response_url, status_code, normalized):
        payload = {
            "fonte": "portal_transparencia",
            "categoria": "licitacao",
            "rastreabilidade": {
                "endpoint": self.LICITACOES_API_URL,
                "url_consulta": response_url,
                "parametros_consulta": params,
                "status_code": status_code,
            },
            "normalizado": normalized,
            "registro_bruto": record,
        }
        return json.dumps(payload, ensure_ascii=False, sort_keys=True, indent=2).encode("utf-8")

    def _save_raw_file(self, content_hash, raw_bytes, extension="json"):
        file_path = os.path.join(self.STORAGE_PATH, f"{content_hash}.{extension}")
        if not os.path.exists(file_path):
            with open(file_path, "wb") as file:
                file.write(raw_bytes)
        return file_path

    def _stable_publication_key(self, publication_date):
        if publication_date is None:
            return None
        if isinstance(publication_date, datetime):
            return publication_date.isoformat()
        return str(publication_date)

    def _dynamic_financial_hash(
        self,
        *,
        tipo_documento,
        public_url,
        title,
        publication_date,
        endpoint,
        params,
        payload_bytes,
    ):
        """
        Dados financeiros vivos podem ter mesmo payload bruto em consultas distintas.
        O hash inclui chave natural + rastreabilidade para evitar colisao indevida
        entre itens diferentes e manter deduplicacao estavel por item consultado.
        """
        payload_hash = hashlib.sha256(payload_bytes).hexdigest()
        envelope = {
            "fonte": "portal_transparencia",
            "tipo_documento": tipo_documento,
            "url_origem": public_url,
            "titulo": (title or "")[:255],
            "data_publicacao": self._stable_publication_key(publication_date),
            "endpoint": endpoint,
            "parametros_consulta": params or {},
            "payload_hash": payload_hash,
        }
        return hashlib.sha256(self._json_dump(envelope).encode("utf-8")).hexdigest()

    def _duplicate_reason(self, db, content_hash, url, title, publication_date, tipo_documento="licitacao"):
        hash_duplicate = db.query(models.DocumentoBruto).filter(
            models.DocumentoBruto.hash_arquivo == content_hash
        ).first()
        if hash_duplicate:
            return "hash"

        query = db.query(models.DocumentoBruto).filter(
            models.DocumentoBruto.fonte == "portal_transparencia",
            models.DocumentoBruto.tipo_documento == tipo_documento,
            models.DocumentoBruto.url_origem == url,
            models.DocumentoBruto.titulo == title,
        )
        if publication_date is None:
            query = query.filter(models.DocumentoBruto.data_publicacao.is_(None))
        else:
            query = query.filter(models.DocumentoBruto.data_publicacao == publication_date)
        if query.first() is not None:
            return "chave_composta"

        # Para documentos estaticos (ex.: licitacao), URL repetida costuma representar o
        # mesmo registro. Para dados financeiros vivos, a URL pode se repetir com conteudo
        # atualizado; nesses casos a atualizacao e feita em _save_*_document.
        if not self._is_dynamic_financial(tipo_documento):
            url_duplicate = db.query(models.DocumentoBruto).filter(
                models.DocumentoBruto.fonte == "portal_transparencia",
                models.DocumentoBruto.tipo_documento == tipo_documento,
                models.DocumentoBruto.url_origem == url,
            ).first()
            if url_duplicate:
                return "chave_composta"
        return None

    def _find_existing_dynamic_document(self, db, tipo_documento, public_url, title, publication_date):
        query = db.query(models.DocumentoBruto).filter(
            models.DocumentoBruto.fonte == "portal_transparencia",
            models.DocumentoBruto.tipo_documento == tipo_documento,
            models.DocumentoBruto.url_origem == public_url,
            models.DocumentoBruto.titulo == title[:255],
        )
        if publication_date is None:
            query = query.filter(models.DocumentoBruto.data_publicacao.is_(None))
        else:
            query = query.filter(models.DocumentoBruto.data_publicacao == publication_date)
        existing = query.first()
        if existing:
            return existing
        return db.query(models.DocumentoBruto).filter(
            models.DocumentoBruto.fonte == "portal_transparencia",
            models.DocumentoBruto.tipo_documento == tipo_documento,
            models.DocumentoBruto.url_origem == public_url,
        ).first()

    def _upsert_dynamic_document(
        self,
        db,
        *,
        tipo_documento,
        title,
        public_url,
        publication_date,
        content_hash,
        file_path,
        formato,
        endpoint,
        params,
        status_code,
    ):
        existing = self._find_existing_dynamic_document(
            db,
            tipo_documento,
            public_url,
            title,
            publication_date,
        )
        if not existing:
            return None
        if existing.hash_arquivo == content_hash:
            # Mesmo conteudo: marca "visto novamente" para rastreabilidade
            # sem forcar reprocessamento do documento.
            existing.data_coleta = datetime.utcnow()
            existing.atualizado_em = datetime.utcnow()
            db.commit()
            logger.info(
                "[DUPLICADO] Portal Transparencia %s por hash estavel (last_seen atualizado): %s | endpoint=%s | params=%s | hash=%s",
                tipo_documento,
                title,
                endpoint,
                params,
                content_hash,
            )
            return "hash"

        self._reset_document_artifacts(db, existing.id)
        existing.titulo = title[:255]
        existing.url_origem = public_url
        existing.data_publicacao = publication_date
        existing.data_coleta = datetime.utcnow()
        existing.formato = formato
        existing.caminho_arquivo = file_path
        existing.hash_arquivo = content_hash
        existing.hash_texto = None
        existing.status_processamento = "coletado"
        existing.erro_processamento = None
        existing.atualizado_em = datetime.utcnow()
        db.commit()
        logger.info(
            "[ATUALIZADO] Portal Transparencia %s: %s | endpoint=%s | params=%s | status_code=%s | hash=%s",
            tipo_documento,
            title,
            endpoint,
            params,
            status_code,
            content_hash,
        )
        return "atualizado"

    def _fetch_licitacoes_pages(self, db, config):
        fetched = []
        requests_info = []
        total_items = None
        page = 0
        period = self._resolve_period_metadata(config, int(config["ano"]), supports_month=False)

        while len(fetched) < config["limit"]:
            per_page = config["page_size"]
            params = self._licitacoes_params(config["ano"], page, per_page)
            response = self._fetch(self.LICITACOES_API_URL, params=params)
            self._save_raw_portal_response(
                db,
                modulo="licitacao",
                url_visual=self.LICITACOES_PAGE_URL,
                url_real=self.LICITACOES_API_URL,
                metodo="GET",
                params=params,
                response=response,
                ano=period["ano"],
                mes=period["mes"],
                data_inicio=period["data_inicio"],
                data_fim=period["data_fim"],
                granularidade=period["granularidade"],
            )
            data = response.json()
            if not isinstance(data, dict):
                raise ValueError("Resposta inesperada do endpoint de licitacoes: payload nao e objeto JSON")
            records = data.get("licitacoes", [])
            if records is None:
                records = []
            self._validate_records_shape("licitacao", records)
            total_items = data.get("total_itens", total_items) if isinstance(data, dict) else total_items
            requests_info.append({
                "page": page,
                "per_page": per_page,
                "params": params,
                "url": response.url,
                "status_code": response.status_code,
                "records": len(records),
            })

            if not records:
                break

            for record in records:
                if len(fetched) >= config["limit"]:
                    break
                fetched.append({
                    "record": record,
                    "params": params.copy(),
                    "response_url": response.url,
                    "status_code": response.status_code,
                })

            if total_items is not None and len(fetched) >= int(total_items):
                break
            if len(records) < per_page:
                break

            page += 1

        return fetched, total_items, requests_info

    def _fetch_expense_summary_csv(self, config):
        period = self._resolve_period_metadata(config, int(config["ano"]), supports_month=True)
        start_month = period["mes"] if period["granularidade"] == "mensal" else 1
        end_month = period["mes"] if period["granularidade"] == "mensal" else 12
        params = {
            "ano": str(config["ano"]),
            "data_inicial": str(start_month),
            "data_final": str(end_month),
            "tipo": "1",
            "executaConsulta": "true",
            "per_page": "1000000",
            "tipo_download": "CSV",
            "page": "1",
        }
        response = self._fetch(self.DESPESAS_CLASSIFICACAO_PAGE_URL, params=params)
        csv_text = self._decode_text(response.content)
        if "<html" in csv_text.lower():
            raise ValueError("Resposta HTML inesperada ao solicitar CSV de despesas por secretaria")
        rows = list(csv.DictReader(io.StringIO(csv_text), delimiter=";"))
        self._validate_records_shape("despesa_secretaria", rows)
        return rows, params, response

    def _csv_row_bytes(self, row):
        output = io.StringIO()
        writer = csv.DictWriter(output, fieldnames=list(row.keys()), delimiter=";", lineterminator="\n")
        writer.writeheader()
        writer.writerow(row)
        return output.getvalue().encode("utf-8")

    def _stable_csv_bytes(self, csv_bytes):
        text = self._decode_text(csv_bytes)
        sample = text[:4096]
        try:
            dialect = csv.Sniffer().sniff(sample, delimiters=";,")
            reader = csv.DictReader(io.StringIO(text), dialect=dialect)
        except csv.Error:
            reader = csv.DictReader(io.StringIO(text), delimiter=";")
        fieldnames = reader.fieldnames or []
        rows = []
        for row in reader:
            stable_row = dict(row)
            # O portal atualiza data_acesso a cada consulta. Ela fica fora do
            # CSV salvo para que o hash represente os dados de remuneracao, nao
            # o horario em que este coletor acessou o endpoint.
            if "data_acesso" in stable_row:
                stable_row["data_acesso"] = ""
            rows.append(stable_row)

        output = io.StringIO()
        writer = csv.DictWriter(output, fieldnames=fieldnames, delimiter=";", lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
        return output.getvalue().encode("utf-8"), rows

    def _raw_payload_generic(self, category, endpoint, record, params, response_url, status_code, normalized):
        payload = {
            "fonte": "portal_transparencia",
            "categoria": category,
            "rastreabilidade": {
                "endpoint": endpoint,
                "url_consulta": response_url,
                "parametros_consulta": params,
                "status_code": status_code,
            },
            "normalizado": normalized,
            "registro_bruto": record,
        }
        return json.dumps(payload, ensure_ascii=False, sort_keys=True, indent=2).encode("utf-8")

    def _save_portal_document(
        self,
        db,
        category,
        tipo_documento,
        title,
        public_url,
        normalized,
        record,
        params,
        response_url,
        status_code,
        endpoint,
        publication_date=None,
    ):
        normalized_for_hash = dict(normalized)
        normalized_for_hash["hash_arquivo"] = None
        # data_coleta varia a cada execucao e nao representa mudanca de conteudo.
        # Ela fica nula no payload bruto de hash para manter deduplicacao estavel.
        # A data real da coleta segue salva em documentos_brutos.data_coleta.
        normalized_for_hash["data_coleta"] = None
        raw_bytes = self._raw_payload_generic(
            category,
            endpoint,
            record,
            params,
            response_url,
            status_code,
            normalized_for_hash,
        )
        content_hash = hashlib.sha256(raw_bytes).hexdigest()
        file_path = self._save_raw_file(content_hash, raw_bytes)

        if self._is_dynamic_financial(tipo_documento):
            upsert_result = self._upsert_dynamic_document(
                db,
                tipo_documento=tipo_documento,
                title=title,
                public_url=public_url,
                publication_date=publication_date,
                content_hash=content_hash,
                file_path=file_path,
                formato="json",
                endpoint=endpoint,
                params=params,
                status_code=status_code,
            )
            if upsert_result:
                return upsert_result

        duplicate_reason = self._duplicate_reason(
            db,
            content_hash,
            public_url,
            title,
            publication_date,
            tipo_documento=tipo_documento,
        )
        if duplicate_reason:
            logger.info(
                "[DUPLICADO] Portal Transparencia %s por %s: %s | endpoint=%s | params=%s | hash=%s",
                tipo_documento,
                duplicate_reason,
                title,
                endpoint,
                params,
                content_hash,
            )
            return duplicate_reason

        normalized["hash_arquivo"] = content_hash
        db.add(models.DocumentoBruto(
            fonte="portal_transparencia",
            tipo_documento=tipo_documento,
            titulo=title[:255],
            url_origem=public_url,
            data_publicacao=publication_date,
            data_coleta=datetime.utcnow(),
            formato="json",
            caminho_arquivo=file_path,
            hash_arquivo=content_hash,
            hash_texto=None,
            status_processamento="coletado",
            erro_processamento=None,
        ))
        db.commit()
        logger.info(
            "[SALVO] Portal Transparencia %s: %s | endpoint=%s | params=%s | status_code=%s | hash=%s",
            tipo_documento,
            title,
            endpoint,
            params,
            status_code,
            content_hash,
        )
        return "salvo"

    def _save_portal_csv_row_document(
        self,
        db,
        tipo_documento,
        title,
        public_url,
        normalized,
        row,
        params,
        response_url,
        status_code,
        endpoint,
        publication_date=None,
    ):
        raw_bytes = self._csv_row_bytes(row)
        content_hash = hashlib.sha256(raw_bytes).hexdigest()
        if self._is_dynamic_financial(tipo_documento):
            content_hash = self._dynamic_financial_hash(
                tipo_documento=tipo_documento,
                public_url=public_url,
                title=title,
                publication_date=publication_date,
                endpoint=endpoint,
                params=params,
                payload_bytes=raw_bytes,
            )
        file_path = self._save_raw_file(content_hash, raw_bytes, extension="csv")

        if self._is_dynamic_financial(tipo_documento):
            upsert_result = self._upsert_dynamic_document(
                db,
                tipo_documento=tipo_documento,
                title=title,
                public_url=public_url,
                publication_date=publication_date,
                content_hash=content_hash,
                file_path=file_path,
                formato="csv",
                endpoint=endpoint,
                params=params,
                status_code=status_code,
            )
            if upsert_result:
                return upsert_result

        duplicate_reason = self._duplicate_reason(
            db,
            content_hash,
            public_url,
            title,
            publication_date,
            tipo_documento=tipo_documento,
        )
        if duplicate_reason:
            logger.info(
                "[DUPLICADO] Portal Transparencia CSV %s por %s: %s | endpoint=%s | params=%s | hash=%s",
                tipo_documento,
                duplicate_reason,
                title,
                endpoint,
                params,
                content_hash,
            )
            return duplicate_reason

        db.add(models.DocumentoBruto(
            fonte="portal_transparencia",
            tipo_documento=tipo_documento,
            titulo=title[:255],
            url_origem=public_url,
            data_publicacao=publication_date,
            data_coleta=datetime.utcnow(),
            formato="csv",
            caminho_arquivo=file_path,
            hash_arquivo=content_hash,
            hash_texto=None,
            status_processamento="coletado",
            erro_processamento=None,
        ))
        db.commit()
        logger.info(
            "[SALVO] Portal Transparencia CSV %s: %s | endpoint=%s | params=%s | status_code=%s | hash=%s",
            tipo_documento,
            title,
            endpoint,
            params,
            status_code,
            content_hash,
        )
        return "salvo"

    def _save_portal_csv_document(
        self,
        db,
        tipo_documento,
        title,
        public_url,
        raw_bytes,
        params,
        response_url,
        status_code,
        endpoint,
        publication_date=None,
    ):
        content_hash = hashlib.sha256(raw_bytes).hexdigest()
        if self._is_dynamic_financial(tipo_documento):
            content_hash = self._dynamic_financial_hash(
                tipo_documento=tipo_documento,
                public_url=public_url,
                title=title,
                publication_date=publication_date,
                endpoint=endpoint,
                params=params,
                payload_bytes=raw_bytes,
            )
        file_path = self._save_raw_file(content_hash, raw_bytes, extension="csv")

        if self._is_dynamic_financial(tipo_documento):
            upsert_result = self._upsert_dynamic_document(
                db,
                tipo_documento=tipo_documento,
                title=title,
                public_url=public_url,
                publication_date=publication_date,
                content_hash=content_hash,
                file_path=file_path,
                formato="csv",
                endpoint=endpoint,
                params=params,
                status_code=status_code,
            )
            if upsert_result:
                return upsert_result

        hash_duplicate = db.query(models.DocumentoBruto).filter(
            models.DocumentoBruto.hash_arquivo == content_hash
        ).first()
        if hash_duplicate:
            logger.info(
                "[DUPLICADO] Portal Transparencia CSV %s por %s: %s | endpoint=%s | params=%s | hash=%s",
                tipo_documento,
                "hash",
                title,
                endpoint,
                params,
                content_hash,
            )
            return "hash"

        query = db.query(models.DocumentoBruto).filter(
            models.DocumentoBruto.fonte == "portal_transparencia",
            models.DocumentoBruto.tipo_documento == tipo_documento,
            models.DocumentoBruto.url_origem == public_url,
            models.DocumentoBruto.titulo == title,
        )
        if publication_date is None:
            query = query.filter(models.DocumentoBruto.data_publicacao.is_(None))
        else:
            query = query.filter(models.DocumentoBruto.data_publicacao == publication_date)
        if query.first() is not None:
            logger.info(
                "[DUPLICADO] Portal Transparencia CSV %s por chave_composta: %s | endpoint=%s | params=%s | hash=%s",
                tipo_documento,
                title,
                endpoint,
                params,
                content_hash,
            )
            return "chave_composta"

        db.add(models.DocumentoBruto(
            fonte="portal_transparencia",
            tipo_documento=tipo_documento,
            titulo=title[:255],
            url_origem=public_url,
            data_publicacao=publication_date,
            data_coleta=datetime.utcnow(),
            formato="csv",
            caminho_arquivo=file_path,
            hash_arquivo=content_hash,
            hash_texto=None,
            status_processamento="coletado",
            erro_processamento=None,
        ))
        db.commit()
        logger.info(
            "[SALVO] Portal Transparencia CSV %s: %s | endpoint=%s | params=%s | status_code=%s | hash=%s",
            tipo_documento,
            title,
            endpoint,
            params,
            status_code,
            content_hash,
        )
        return "salvo"

    def _normalize_expense_summary(self, record, year, title, public_url):
        return {
            "fonte": "portal_transparencia",
            "tipo_documento": "despesa_secretaria",
            "titulo": title,
            "ano": year,
            "codigo_secretaria": record.get("secretaria") or record.get("codigo_secretaria"),
            "secretaria": record.get("descricao") or record.get("descricao_secretaria"),
            "objeto": "Despesa por classificacao orcamentaria agrupada por secretaria",
            "valor_inicial": record.get("valor_inicial") or record.get("dotacao_inicial"),
            "creditos": record.get("creditos") or record.get("credito_adicional"),
            "dotacao": record.get("dotacao") or record.get("dotacao_atual"),
            "valor_empenhado": record.get("empenhado"),
            "valor_liquidado": record.get("liquidado"),
            "valor_pago": record.get("pago"),
            "data_inicio": record.get("data_inicio"),
            "data_fim": record.get("data_fim"),
            "url_origem": public_url,
            "hash_arquivo": None,
            "data_coleta": None,
            "status_processamento": "coletado",
        }

    def _normalize_contract(self, record, year, title, public_url):
        return {
            "fonte": "portal_transparencia",
            "tipo_documento": "contrato",
            "titulo": title,
            "ano": int(record.get("ano_contrato") or year),
            "codigo_secretaria": record.get("codigo_Secretaria"),
            "secretaria": record.get("desc_dotacao"),
            "fornecedor": record.get("nome_fornecedor"),
            "cnpj": record.get("cnpj") or record.get("cpf_cnpj"),
            "objeto": record.get("desc_resu_contrato"),
            "numero_contrato": record.get("numero_contrato"),
            "tipo_contrato": record.get("tipo_contrato"),
            "data_assinatura": record.get("data_ass_contrato"),
            "data_fim_prevista": record.get("data_prev_final"),
            "valor_original_contrato": record.get("valor_original_contrato"),
            "valor_aditado_contrato": record.get("valor_aditado_contrato"),
            "valor_atual_contrato": record.get("valor_atual_contrato"),
            "numero_empenho": record.get("numero_empenho"),
            "data_empenho": record.get("data_empenho"),
            "valor_empenhado": record.get("valor_empenho"),
            "saldo_empenho": record.get("saldo_empenho"),
            "url_origem": public_url,
            "hash_arquivo": None,
            "data_coleta": None,
            "status_processamento": "coletado",
        }

    def _normalize_revenue(self, record, year, title, public_url):
        return {
            "fonte": "portal_transparencia",
            "tipo_documento": "receita_classificacao",
            "titulo": title,
            "ano": year,
            "classificacao": record.get("rubrica_receita"),
            "descricao": record.get("descricao"),
            "situacao": record.get("situacao"),
            "valor_orcado": record.get("orcado"),
            "valor_arrecadado": record.get("arrecadado"),
            "percentual": record.get("percentual"),
            "url_origem": public_url,
            "hash_arquivo": None,
            "data_coleta": None,
            "status_processamento": "coletado",
        }

    def _collect_expense_summaries(self, db, config):
        period = self._resolve_period_metadata(config, int(config["ano"]), supports_month=True)
        period_label = self._period_label(period)
        start_month, end_month = self._period_month_bounds(period)
        stats = {
            "salvo": 0,
            "atualizado": 0,
            "hash": 0,
            "chave_composta": 0,
            "erro": 0,
            "fonte_invalida": 0,
            "encontrado": 0,
            "endpoint": None,
            "params": None,
            "status_code": None,
            "limite_aplicado": config["despesas_secretaria_limit"],
        }
        try:
            try:
                records, params, response = self._fetch_expense_summary_csv(config)
                endpoint = self.DESPESAS_CLASSIFICACAO_PAGE_URL
                using_csv = True
                logger.info(
                    "Portal Transparencia usando CSV oficial para despesas por secretaria: url=%s registros=%s",
                    response.url,
                    len(records),
                )
            except Exception as csv_error:
                logger.warning(
                    "Falha ao baixar CSV de despesas por secretaria; usando JSON como fallback: %s",
                    csv_error,
                )
                params = {
                    "ano": str(config["ano"]),
                    "data_inicial": str(start_month),
                    "data_final": str(end_month),
                    "tipo": "1",
                    "page": "1",
                }
                response = self._fetch(self.DESPESAS_CLASSIFICACAO_API_URL, params=params)
                data = response.json()
                records = data.get("retorno", []) if isinstance(data, dict) else []
                self._validate_records_shape("despesa_secretaria", records)
                endpoint = self.DESPESAS_CLASSIFICACAO_API_URL
                using_csv = False
            _, validation = self._save_raw_portal_response(
                db,
                modulo="despesa_secretaria",
                url_visual=self.DESPESAS_CLASSIFICACAO_PAGE_URL,
                url_real=endpoint,
                metodo="GET",
                params=params,
                response=response,
                ano=period["ano"],
                mes=period["mes"],
                data_inicio=period["data_inicio"],
                data_fim=period["data_fim"],
                granularidade=period["granularidade"],
            )
            if not validation.get("fonte_valida"):
                stats["fonte_invalida"] += 1
                stats["erro"] += 1
                logger.warning(
                    "Fonte invalida em despesa_secretaria; processamento bloqueado. status=%s observacoes=%s",
                    validation.get("status"),
                    validation.get("observacoes"),
                )
                return stats
            stats["endpoint"] = endpoint
            stats["params"] = params.copy()
            stats["status_code"] = response.status_code

            stats["encontrado"] = len(records)
            for record in records[:config["despesas_secretaria_limit"]]:
                secretaria = record.get("descricao") or record.get("descricao_secretaria") or "Secretaria nao informada"
                code = record.get("secretaria") or record.get("codigo_secretaria") or "0"
                title = f"Despesa {period_label} - {secretaria}"
                public_url = (
                    f"{self.DESPESAS_CLASSIFICACAO_PAGE_URL}?"
                    f"{urlencode({'ano': period['ano'], 'data_inicial': start_month, 'data_final': end_month, 'tipo': 1, 'secretaria': code, 'granularidade': period['granularidade']})}"
                )
                normalized = self._normalize_expense_summary(record, period["ano"], title, public_url)
                normalized["mes"] = period["mes"]
                normalized["data_inicio"] = period["data_inicio"].isoformat() if period.get("data_inicio") else None
                normalized["data_fim"] = period["data_fim"].isoformat() if period.get("data_fim") else None
                normalized["granularidade"] = period["granularidade"]
                if using_csv:
                    result = self._save_portal_csv_row_document(
                        db,
                        "despesa_secretaria",
                        title,
                        public_url,
                        normalized,
                        record,
                        params.copy(),
                        response.url,
                        response.status_code,
                        endpoint,
                    )
                else:
                    result = self._save_portal_document(
                        db,
                        "despesa_secretaria",
                        "despesa_secretaria",
                        title,
                        public_url,
                        normalized,
                        record,
                        params.copy(),
                        response.url,
                        response.status_code,
                        endpoint,
                    )
                stats[result] = stats.get(result, 0) + 1
        except Exception as error:
            stats["erro"] += 1
            logger.error("Erro ao coletar despesas por secretaria: %s\n%s", error, traceback.format_exc())
        return stats

    def _collect_contracts(self, db, config):
        period = self._resolve_period_metadata(config, int(config["ano"]), supports_month=False)
        stats = {
            "salvo": 0,
            "atualizado": 0,
            "hash": 0,
            "chave_composta": 0,
            "erro": 0,
            "fonte_invalida": 0,
            "encontrado": 0,
            "endpoint": self.CONTRATOS_API_URL,
            "params": None,
            "status_code": None,
            "limite_aplicado": config["contratos_limit"],
        }
        params = {
            "tipo": "C",
            "ano": str(config["ano"]),
            "secretaria": "0",
            "nome_fornecedor": "",
            "codigo_fornecedor": "",
            "objeto": "",
            "contrato": "",
            "tipo_contrato": "0",
            "page": "0",
            "per_page": str(config["contratos_limit"]),
        }
        try:
            response = self._fetch(self.CONTRATOS_API_URL, params=params)
            _, validation = self._save_raw_portal_response(
                db,
                modulo="contrato",
                url_visual=self.CONTRATOS_PAGE_URL,
                url_real=self.CONTRATOS_API_URL,
                metodo="GET",
                params=params,
                response=response,
                ano=period["ano"],
                mes=period["mes"],
                data_inicio=period["data_inicio"],
                data_fim=period["data_fim"],
                granularidade=period["granularidade"],
            )
            if not validation.get("fonte_valida"):
                stats["fonte_invalida"] += 1
                stats["erro"] += 1
                logger.warning(
                    "Fonte invalida em contrato; processamento bloqueado. status=%s observacoes=%s",
                    validation.get("status"),
                    validation.get("observacoes"),
                )
                return stats
            stats["params"] = params.copy()
            stats["status_code"] = response.status_code
            data = response.json()
            records = data.get("contratos", []) if isinstance(data, dict) else []
            self._validate_records_shape("contrato", records)
            stats["encontrado"] = len(records)
            for record in records[:config["contratos_limit"]]:
                number = record.get("numero_contrato") or "sem-numero"
                year = record.get("ano_contrato") or config["ano"]
                fornecedor = (record.get("nome_fornecedor") or "Fornecedor nao informado").strip()
                objeto = (record.get("desc_resu_contrato") or "Objeto nao informado").strip()
                title = f"Contrato {number}/{year} - {fornecedor} - {objeto}"[:255]
                public_url = (
                    f"{self.CONTRATOS_PAGE_URL}?"
                    f"{urlencode({'tipo': 'C', 'ano': year, 'secretaria': record.get('codigo_Secretaria') or 0, 'contrato': number, 'tipo_contrato': record.get('tipo_contrato') or 0, 'empenho': record.get('numero_empenho') or ''})}"
                )
                normalized = self._normalize_contract(record, config["ano"], title, public_url)
                result = self._save_portal_document(
                    db,
                    "contrato",
                    "contrato",
                    title,
                    public_url,
                    normalized,
                    record,
                    params.copy(),
                    response.url,
                    response.status_code,
                    self.CONTRATOS_API_URL,
                )
                stats[result] = stats.get(result, 0) + 1
        except Exception as error:
            stats["erro"] += 1
            logger.error("Erro ao coletar contratos: %s\n%s", error, traceback.format_exc())
        return stats

    def _collect_revenues(self, db, config):
        period = self._resolve_period_metadata(config, int(config["ano"]), supports_month=True)
        period_label = self._period_label(period)
        start_month = period["mes"] if period["granularidade"] == "mensal" else 1
        end_month = period["mes"] if period["granularidade"] == "mensal" else 12
        stats = {
            "salvo": 0,
            "atualizado": 0,
            "hash": 0,
            "chave_composta": 0,
            "erro": 0,
            "fonte_invalida": 0,
            "encontrado": 0,
            "endpoint": self.RECEITAS_CLASSIFICACAO_API_URL,
            "params": None,
            "status_code": None,
            "limite_aplicado": config["receitas_limit"],
        }
        params = {
            "ano": str(config["ano"]),
            "mes_inicial": str(start_month),
            "mes_final": str(end_month),
        }
        try:
            response = self._fetch(self.RECEITAS_CLASSIFICACAO_API_URL, params=params)
            _, validation = self._save_raw_portal_response(
                db,
                modulo="receita_classificacao",
                url_visual=self.RECEITAS_CLASSIFICACAO_PAGE_URL,
                url_real=self.RECEITAS_CLASSIFICACAO_API_URL,
                metodo="GET",
                params=params,
                response=response,
                ano=period["ano"],
                mes=period["mes"],
                data_inicio=period["data_inicio"],
                data_fim=period["data_fim"],
                granularidade=period["granularidade"],
            )
            if not validation.get("fonte_valida"):
                stats["fonte_invalida"] += 1
                stats["erro"] += 1
                logger.warning(
                    "Fonte invalida em receita_classificacao; processamento bloqueado. status=%s observacoes=%s",
                    validation.get("status"),
                    validation.get("observacoes"),
                )
                return stats
            stats["params"] = params.copy()
            stats["status_code"] = response.status_code
            records = response.json()
            if not isinstance(records, list):
                records = []
            self._validate_records_shape("receita_classificacao", records)
            stats["encontrado"] = len(records)
            for record in records[:config["receitas_limit"]]:
                rubric = record.get("rubrica_receita") or "sem-rubrica"
                descricao = (record.get("descricao") or "Receita sem descricao").strip()
                title = f"Receita {period_label} - {descricao}"[:255]
                public_url = (
                    f"{self.RECEITAS_CLASSIFICACAO_PAGE_URL}?"
                    f"{urlencode({'ano': period['ano'], 'mes_inicial': start_month, 'mes_final': end_month, 'rubrica': rubric, 'granularidade': period['granularidade']})}"
                )
                normalized = self._normalize_revenue(record, period["ano"], title, public_url)
                normalized["mes"] = period["mes"]
                normalized["data_inicio"] = period["data_inicio"].isoformat() if period.get("data_inicio") else None
                normalized["data_fim"] = period["data_fim"].isoformat() if period.get("data_fim") else None
                normalized["granularidade"] = period["granularidade"]
                result = self._save_portal_document(
                    db,
                    "receita_classificacao",
                    "receita_classificacao",
                    title,
                    public_url,
                    normalized,
                    record,
                    params.copy(),
                    response.url,
                    response.status_code,
                    self.RECEITAS_CLASSIFICACAO_API_URL,
                )
                stats[result] = stats.get(result, 0) + 1
        except Exception as error:
            stats["erro"] += 1
            logger.error("Erro ao coletar receitas por classificacao: %s\n%s", error, traceback.format_exc())
        return stats

    def _collect_remuneration(self, db, config):
        stats = {
            "salvo": 0,
            "atualizado": 0,
            "hash": 0,
            "chave_composta": 0,
            "erro": 0,
            "fonte_invalida": 0,
            "encontrado": 0,
            "endpoint": self.REMUNERACAO_PAGE_URL,
            "params": [],
            "status_code": None,
            "limite_aplicado": config["remuneracao_limit"],
            "meses_consultados": 0,
            "meses_com_limite": 0,
        }
        mes_inicial, mes_final = self._remuneracao_month_window(config, config["ano"])
        for mes in range(mes_inicial, mes_final + 1):
            stats["meses_consultados"] += 1
            params = {
                "secretaria": "0",
                "cargo": "0",
                "nome": "",
                "executaConsulta": "true",
                "limit": str(config["remuneracao_limit"]),
                "tipo_download": "CSV",
                "ano": str(config["ano"]),
                "mes": str(mes),
            }
            try:
                response = self._fetch(self.REMUNERACAO_PAGE_URL, params=params)
                monthly_period = self._resolve_period_metadata(
                    config,
                    int(config["ano"]),
                    supports_month=True,
                    fixed_month=int(mes),
                )
                _, validation = self._save_raw_portal_response(
                    db,
                    modulo="remuneracao_servidores",
                    url_visual=self.REMUNERACAO_PAGE_URL,
                    url_real=self.REMUNERACAO_PAGE_URL,
                    metodo="GET",
                    params=params,
                    response=response,
                    ano=monthly_period["ano"],
                    mes=monthly_period["mes"],
                    data_inicio=monthly_period["data_inicio"],
                    data_fim=monthly_period["data_fim"],
                    granularidade=monthly_period["granularidade"],
                )
                if not validation.get("fonte_valida"):
                    stats["fonte_invalida"] += 1
                    stats["erro"] += 1
                    logger.warning(
                        "Fonte invalida em remuneracao_servidores (mes=%s); processamento bloqueado. status=%s observacoes=%s",
                        mes,
                        validation.get("status"),
                        validation.get("observacoes"),
                    )
                    continue
                stats["params"].append(params.copy())
                stats["status_code"] = response.status_code
                stable_csv, rows = self._stable_csv_bytes(response.content)
                self._validate_records_shape("remuneracao_servidores", rows)
                stats["encontrado"] += len(rows)
                if len(rows) >= config["remuneracao_limit"]:
                    stats["meses_com_limite"] += 1
                if not rows:
                    logger.warning(
                        "Portal Transparencia remuneracao sem registros: url=%s status_code=%s params=%s",
                        response.url,
                        response.status_code,
                        params,
                    )
                    continue

                title = (
                    f"Remuneracao dos servidores {config['ano']}/{int(mes):02d} "
                    "- Prefeitura de Jundiai"
                )
                public_url = (
                    f"{self.REMUNERACAO_PAGE_URL}?"
                    f"{urlencode({'secretaria': 0, 'cargo': 0, 'nome': '', 'ano': config['ano'], 'mes': mes})}"
                )
                result = self._save_portal_csv_document(
                    db,
                    "remuneracao_servidores",
                    title,
                    public_url,
                    stable_csv,
                    params.copy(),
                    response.url,
                    response.status_code,
                    self.REMUNERACAO_PAGE_URL,
                )
                stats[result] = stats.get(result, 0) + 1
                logger.info(
                    "Portal Transparencia remuneracao: ano=%s mes=%s limite=%s registros_csv=%s resultado=%s "
                    "intervalo_meses=%s-%s",
                    config["ano"],
                    mes,
                    config["remuneracao_limit"],
                    len(rows),
                    result,
                    mes_inicial,
                    mes_final,
                )
            except Exception as error:
                db.rollback()
                stats["erro"] += 1
                logger.error(
                    "Erro ao coletar remuneracao de servidores (mes=%s): %s\n%s",
                    mes,
                    error,
                    traceback.format_exc(),
                )
        return stats

    def _collect_financial_categories(self, db, config):
        return {
            "despesa_secretaria": self._collect_expense_summaries(db, config),
            "contrato": self._collect_contracts(db, config),
            "receita_classificacao": self._collect_revenues(db, config),
            "remuneracao_servidores": self._collect_remuneration(db, config),
        }

    def _collect_year_window(self):
        logger.info("Iniciando coleta real do Portal da Transparencia...")
        started_at = time.monotonic()
        db = SessionLocal()
        new_count = 0
        updated_count = 0
        duplicate_hash_count = 0
        duplicate_composite_count = 0
        ignored_count = 0
        error_count = 0
        details = []

        log_entry = models.LogColeta(
            fonte="Portal Transparencia",
            status="iniciado",
            mensagem="Coleta real iniciada: investigando HTML, links e endpoints publicos.",
        )
        db.add(log_entry)
        db.commit()

        try:
            details.extend(self._investigate_sources())

            config = self._collect_config()
            years = self._iter_years(config)
            details.append(
                f"janela_anos={config['ano_inicial']}-{config['ano_final']}; anos_consultados={years}; "
                f"limite_licitacoes={config['limit']}; page_size_licitacoes={config['page_size']}; "
                f"max_anos_coleta={config['max_anos_coleta']}"
            )

            any_record_found = False
            total_licitacoes_found = 0
            for year in years:
                year_config = dict(config)
                year_config["ano"] = year
                year_period_annual = self._resolve_period_metadata(year_config, int(year), supports_month=False)
                year_period_financial = self._resolve_period_metadata(year_config, int(year), supports_month=True)
                fetched_records, total_items, requests_info = self._fetch_licitacoes_pages(db, year_config)
                total_licitacoes_found += len(fetched_records)
                any_record_found = any_record_found or bool(fetched_records)
                licit_saved = 0
                licit_hash_dup = 0
                licit_composite_dup = 0
                licit_errors = 0

                details.append(
                    f"categoria=licitacao; ano_consultado={year}; "
                    f"limite_configurado={year_config['limit']}; tamanho_pagina={year_config['page_size']}; "
                    f"paginas_consultadas={len(requests_info)}; total_itens_informado={total_items}; "
                    f"registros_encontrados={len(fetched_records)}"
                )
                logger.info(
                    "Portal Transparencia categoria=licitacao ano=%s limite=%s paginas=%s registros_encontrados=%s total_itens=%s",
                    year,
                    year_config["limit"],
                    len(requests_info),
                    len(fetched_records),
                    total_items,
                )

                for item in fetched_records:
                    try:
                        record = item["record"]
                        params = item["params"]
                        title = self._build_title(record)
                        public_url = self._build_public_url(record)
                        publication_date = None
                        normalized = self._normalize_record(record, title, public_url)
                        raw_bytes = self._raw_payload(
                            record,
                            params,
                            item["response_url"],
                            item["status_code"],
                            normalized,
                        )
                        content_hash = hashlib.sha256(raw_bytes).hexdigest()

                        duplicate_reason = self._duplicate_reason(
                            db,
                            content_hash,
                            public_url,
                            title,
                            publication_date,
                            tipo_documento="licitacao",
                        )
                        if duplicate_reason:
                            if duplicate_reason == "hash":
                                duplicate_hash_count += 1
                                licit_hash_dup += 1
                            else:
                                duplicate_composite_count += 1
                                licit_composite_dup += 1
                            logger.info(
                                "[DUPLICADO] Licitacao ja cadastrada por %s: %s | endpoint=%s | params=%s | hash=%s",
                                duplicate_reason,
                                title,
                                self.LICITACOES_API_URL,
                                params,
                                content_hash,
                            )
                            continue

                        file_path = self._save_raw_file(content_hash, raw_bytes)
                        db.add(models.DocumentoBruto(
                            fonte="portal_transparencia",
                            tipo_documento="licitacao",
                            titulo=title,
                            url_origem=public_url,
                            data_publicacao=publication_date,
                            data_coleta=datetime.utcnow(),
                            formato="json",
                            caminho_arquivo=file_path,
                            hash_arquivo=content_hash,
                            hash_texto=None,
                            status_processamento="coletado",
                            erro_processamento=None,
                        ))
                        db.commit()
                        new_count += 1
                        licit_saved += 1
                        logger.info(
                            "[SALVO] Licitacao salva: %s | endpoint=%s | params=%s | status_code=%s | hash=%s | arquivo=%s",
                            title,
                            self.LICITACOES_API_URL,
                            params,
                            item["status_code"],
                            content_hash,
                            file_path,
                        )
                    except Exception as record_error:
                        error_count += 1
                        licit_errors += 1
                        db.rollback()
                        logger.error(
                            "Erro ao salvar registro de licitacao (ano=%s): %s\n%s",
                            year,
                            record_error,
                            traceback.format_exc(),
                        )

                total_items_int = None
                if total_items is not None:
                    try:
                        total_items_int = int(total_items)
                    except (TypeError, ValueError):
                        total_items_int = None
                limit_hit = len(fetched_records) >= int(year_config["limit"])
                if total_items_int is not None:
                    limit_hit = total_items_int > int(year_config["limit"])
                coleta_completa = False
                if total_items_int is not None:
                    coleta_completa = len(fetched_records) >= total_items_int
                elif requests_info:
                    coleta_completa = requests_info[-1].get("records", 0) < int(year_config["page_size"]) and not limit_hit
                licit_conf = "consolidado" if coleta_completa and licit_errors == 0 else "parcial"
                licit_obs = []
                if limit_hit:
                    licit_obs.append(
                        f"limite_aplicado={year_config['limit']} para licitacao; aumente PORTAL_TRANSPARENCIA_LIMIT para varredura maior"
                    )
                if total_items_int is None:
                    licit_obs.append("endpoint nao informou total_itens; completude inferida por paginacao")
                if licit_errors:
                    licit_obs.append(f"erros_no_ano={licit_errors}")
                licit_hash_payload = self._json_dump({
                    "ano": year,
                    "categoria": "licitacao",
                    "params_base": self._licitacoes_params(year, 0, year_config["page_size"]),
                    "hashes_registros": [
                        hashlib.sha256(self._json_dump(item["record"]).encode("utf-8")).hexdigest()
                        for item in fetched_records
                    ],
                })
                self._record_snapshot(
                    db,
                    categoria="licitacao",
                    tipo_documento="licitacao",
                    ano=year,
                    mes=year_period_annual["mes"],
                    data_inicio=year_period_annual["data_inicio"],
                    data_fim=year_period_annual["data_fim"],
                    granularidade=year_period_annual["granularidade"],
                    endpoint=self.LICITACOES_API_URL,
                    params={
                        "ano": year,
                        "limit": year_config["limit"],
                        "page_size": year_config["page_size"],
                        "paginas": requests_info,
                    },
                    status_code=requests_info[-1]["status_code"] if requests_info else None,
                    registros_encontrados=total_items_int if total_items_int is not None else len(fetched_records),
                    registros_coletados=len(fetched_records),
                    registros_novos=licit_saved,
                    registros_atualizados=0,
                    limite_aplicado=year_config["limit"],
                    total_itens_informado=total_items_int,
                    hash_conteudo=hashlib.sha256(licit_hash_payload.encode("utf-8")).hexdigest(),
                    coleta_completa=coleta_completa,
                    nivel_confiabilidade=licit_conf,
                    observacoes=licit_obs,
                )

                financial_stats = self._collect_financial_categories(db, year_config)
                for category, stats in financial_stats.items():
                    found = stats.get("encontrado", 0)
                    any_record_found = any_record_found or found > 0
                    new_count += stats.get("salvo", 0)
                    updated_count += stats.get("atualizado", 0)
                    duplicate_hash_count += stats.get("hash", 0)
                    duplicate_composite_count += stats.get("chave_composta", 0)
                    error_count += stats.get("erro", 0)
                    details.append(
                        f"categoria={category}; ano_consultado={year}; registros_encontrados={found}; "
                        f"registros_salvos={stats.get('salvo', 0)}; registros_atualizados={stats.get('atualizado', 0)}; "
                        f"duplicados_por_hash={stats.get('hash', 0)}; duplicados_por_chave_composta={stats.get('chave_composta', 0)}; erros={stats.get('erro', 0)}"
                    )
                    limit_aplicado = stats.get("limite_aplicado")
                    limit_hit_category = bool(limit_aplicado) and int(found or 0) >= int(limit_aplicado)
                    if category == "remuneracao_servidores":
                        limit_hit_category = limit_hit_category or int(stats.get("meses_com_limite", 0)) > 0
                    
                    # Regra conservadora de consolidado
                    category_complete = False
                    category_conf = "parcial"
                    if category == "receita_classificacao":
                        category_conf = "inseguro_para_soma"
                    
                    observations = []
                    if limit_hit_category:
                        observations.append(
                            f"limite_aplicado={limit_aplicado}; retorno pode estar parcial"
                        )
                    if stats.get("erro", 0) > 0:
                        observations.append(f"erros={stats.get('erro', 0)}")
                    if category == "remuneracao_servidores":
                        observations.append(
                            f"meses_consultados={stats.get('meses_consultados', 0)}; "
                            f"meses_com_limite={stats.get('meses_com_limite', 0)}"
                        )
                    snapshot_hash = hashlib.sha256(
                        self._json_dump(
                            {
                                "categoria": category,
                                "ano": year,
                                "endpoint": stats.get("endpoint"),
                                "params": stats.get("params"),
                                "encontrado": found,
                                "salvo": stats.get("salvo", 0),
                            }
                        ).encode("utf-8")
                    ).hexdigest()
                    self._record_snapshot(
                        db,
                        categoria=category,
                        tipo_documento=category,
                        ano=year,
                        mes=year_period_financial["mes"] if category in {"despesa_secretaria", "receita_classificacao"} else None,
                        data_inicio=year_period_financial["data_inicio"] if category in {"despesa_secretaria", "receita_classificacao"} else year_period_annual["data_inicio"],
                        data_fim=year_period_financial["data_fim"] if category in {"despesa_secretaria", "receita_classificacao"} else year_period_annual["data_fim"],
                        granularidade=year_period_financial["granularidade"] if category in {"despesa_secretaria", "receita_classificacao"} else (
                            "mensal" if category == "remuneracao_servidores" and stats.get("meses_consultados", 0) == 1 else "anual"
                        ),
                        endpoint=stats.get("endpoint"),
                        params=stats.get("params") or {},
                        status_code=stats.get("status_code"),
                        registros_encontrados=found,
                        registros_coletados=found,
                        registros_novos=stats.get("salvo", 0),
                        registros_atualizados=stats.get("atualizado", 0),
                        limite_aplicado=limit_aplicado,
                        total_itens_informado=None,
                        hash_conteudo=snapshot_hash,
                        coleta_completa=category_complete,
                        nivel_confiabilidade=category_conf,
                        observacoes=observations,
                    )

            if not any_record_found:
                details.append("nenhum_registro_real_encontrado_na_janela_configurada=sim")

            elapsed_seconds = time.monotonic() - started_at
            details.append(
                f"registros_salvos={new_count}; registros_atualizados={updated_count}; duplicados_por_hash={duplicate_hash_count}; "
                f"duplicados_por_chave_composta={duplicate_composite_count}; ignorados={ignored_count}; "
                f"erros={error_count}; tempo_total_segundos={elapsed_seconds:.2f}"
            )
            if not any_record_found:
                log_entry.status = "falha_coleta"
            else:
                log_entry.status = "sucesso" if error_count == 0 else "parcial"
            log_entry.mensagem = "Coleta do Portal da Transparencia finalizada. " + " | ".join(details)
            db.commit()
            logger.info(
                "Coleta Portal da Transparencia finalizada: anos=%s; licitacoes_encontradas=%s; "
                "registros_novos_salvos=%s; registros_atualizados=%s; duplicados_por_hash=%s; duplicados_por_chave_composta=%s; "
                "erros=%s; tempo_total=%.2fs",
                years,
                total_licitacoes_found,
                new_count,
                updated_count,
                duplicate_hash_count,
                duplicate_composite_count,
                error_count,
                elapsed_seconds,
            )
            return new_count + updated_count
        except Exception as error:
            db.rollback()
            full_error = traceback.format_exc()
            logger.error("Erro na coleta do Portal da Transparencia: %s\n%s", error, full_error)
            log_entry.status = "falha_coleta"
            log_entry.mensagem = (
                f"Erro na coleta do Portal da Transparencia: {error}. "
                f"Detalhes anteriores: {' | '.join(details)}. Traceback: {full_error}"
            )
            db.commit()
            return 0
        finally:
            db.close()

    def collect(self):
        return self._collect_year_window()

    def _collect_legacy(self):
        logger.info("Iniciando coleta real do Portal da Transparência...")
        started_at = time.monotonic()
        db = SessionLocal()
        new_count = 0
        duplicate_hash_count = 0
        duplicate_composite_count = 0
        ignored_count = 0
        error_count = 0
        details = []

        log_entry = models.LogColeta(
            fonte="Portal Transparência",
            status="iniciado",
            mensagem="Coleta real iniciada: investigando HTML, links e endpoints públicos.",
        )
        db.add(log_entry)
        db.commit()

        try:
            details.extend(self._investigate_sources())

            config = self._collect_config()
            fetched_records, total_items, requests_info = self._fetch_licitacoes_pages(db, config)

            details.append(
                f"categoria_coletada=licitacao; ano_consultado={config['ano']}; "
                f"limite_configurado={config['limit']}; tamanho_pagina={config['page_size']}; "
                f"paginas_consultadas={len(requests_info)}; total_itens_informado={total_items}; "
                f"registros_encontrados={len(fetched_records)}"
            )
            logger.info(
                "Portal Transparencia categoria=licitacao ano=%s limite=%s paginas=%s registros_encontrados=%s total_itens=%s",
                config["ano"],
                config["limit"],
                len(requests_info),
                len(fetched_records),
                total_items,
            )

            if not fetched_records:
                message = "Coleta finalizada sem registros reais encontrados. " + " | ".join(details)
                logger.warning(message)
                log_entry.status = "sucesso"
                log_entry.mensagem = message
                db.commit()
                return 0

            for item in fetched_records:
                try:
                    record = item["record"]
                    params = item["params"]
                    title = self._build_title(record)
                    public_url = self._build_public_url(record)
                    publication_date = None
                    normalized = self._normalize_record(record, title, public_url)
                    raw_bytes = self._raw_payload(
                        record,
                        params,
                        item["response_url"],
                        item["status_code"],
                        normalized,
                    )
                    content_hash = hashlib.sha256(raw_bytes).hexdigest()

                    duplicate_reason = self._duplicate_reason(
                        db,
                        content_hash,
                        public_url,
                        title,
                        publication_date,
                        tipo_documento="licitacao",
                    )
                    if duplicate_reason:
                        if duplicate_reason == "hash":
                            duplicate_hash_count += 1
                        else:
                            duplicate_composite_count += 1
                        logger.info(
                            "[DUPLICADO] Licitação já cadastrada por %s: %s | endpoint=%s | params=%s | hash=%s",
                            duplicate_reason,
                            title,
                            self.LICITACOES_API_URL,
                            params,
                            content_hash,
                        )
                        continue

                    file_path = self._save_raw_file(content_hash, raw_bytes)
                    doc_bruto = models.DocumentoBruto(
                        fonte="portal_transparencia",
                        tipo_documento="licitacao",
                        titulo=title,
                        url_origem=public_url,
                        data_publicacao=publication_date,
                        data_coleta=datetime.utcnow(),
                        formato="json",
                        caminho_arquivo=file_path,
                        hash_arquivo=content_hash,
                        hash_texto=None,
                        status_processamento="coletado",
                        erro_processamento=None,
                    )
                    db.add(doc_bruto)
                    db.commit()
                    new_count += 1
                    logger.info(
                        "[SALVO] Licitação salva: %s | endpoint=%s | params=%s | status_code=%s | hash=%s | arquivo=%s",
                        title,
                        self.LICITACOES_API_URL,
                        params,
                        item["status_code"],
                        content_hash,
                        file_path,
                    )
                except Exception as record_error:
                    error_count += 1
                    db.rollback()
                    logger.error(
                        "Erro ao salvar registro do Portal da Transparência: %s\n%s",
                        record_error,
                        traceback.format_exc(),
                    )

            financial_stats = self._collect_financial_categories(db, config)
            for category, stats in financial_stats.items():
                new_count += stats.get("salvo", 0)
                duplicate_hash_count += stats.get("hash", 0)
                duplicate_composite_count += stats.get("chave_composta", 0)
                error_count += stats.get("erro", 0)
                details.append(
                    f"categoria={category}; registros_encontrados={stats.get('encontrado', 0)}; "
                    f"registros_salvos={stats.get('salvo', 0)}; duplicados_por_hash={stats.get('hash', 0)}; "
                    f"duplicados_por_chave_composta={stats.get('chave_composta', 0)}; erros={stats.get('erro', 0)}"
                )

            elapsed_seconds = time.monotonic() - started_at
            details.append(
                f"registros_salvos={new_count}; duplicados_por_hash={duplicate_hash_count}; "
                f"duplicados_por_chave_composta={duplicate_composite_count}; ignorados={ignored_count}; "
                f"erros={error_count}; tempo_total_segundos={elapsed_seconds:.2f}"
            )
            log_entry.status = "sucesso" if error_count == 0 else "parcial"
            log_entry.mensagem = "Coleta do Portal da Transparência finalizada. " + " | ".join(details)
            db.commit()
            logger.info(
                "Coleta Portal da Transparência finalizada: ano consultado=%s; registros encontrados=%s; "
                "registros novos salvos=%s; duplicados por hash=%s; duplicados por chave composta=%s; "
                "erros=%s; tempo total=%.2fs",
                config["ano"],
                len(fetched_records),
                new_count,
                duplicate_hash_count,
                duplicate_composite_count,
                error_count,
                elapsed_seconds,
            )
            return new_count
        except Exception as error:
            db.rollback()
            full_error = traceback.format_exc()
            logger.error("Erro na coleta do Portal da Transparência: %s\n%s", error, full_error)
            log_entry.status = "erro"
            log_entry.mensagem = (
                f"Erro na coleta do Portal da Transparência: {error}. "
                f"Detalhes anteriores: {' | '.join(details)}. Traceback: {full_error}"
            )
            db.commit()
            return 0
        finally:
            db.close()
