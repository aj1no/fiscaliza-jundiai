from datetime import date
from collections import defaultdict, deque
from threading import Lock
from time import monotonic
from fastapi import FastAPI, Depends, HTTPException, Query, Header, Request, UploadFile, File
from sqlalchemy.orm import Session
from typing import List, Literal, Optional
import os
from sqlalchemy import text, or_
from app.database.database import get_db
from app.models import models
from app.processors.documentos import buscar
from app.setup_db import init_db
from app.schemas import schemas
from app.analytics import camara as camara_service
from app.analytics import contratos as contratos_service
from app.analytics import service as analytics_service
from app.analytics import silver_normalizer
from app.analytics import gold_indicators
from app.analytics import reconciliation as reconciliation_service
from fastapi.middleware.cors import CORSMiddleware

init_db()

app = FastAPI(title="Fiscaliza Jundiai - API", version="2.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:8080",
        "http://127.0.0.1:8080",
        "http://localhost:3000",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

ADMIN_TOKEN = os.getenv("ADMIN_TOKEN")
ADMIN_RATE_WINDOW_SECONDS = int(os.getenv("ADMIN_RATE_WINDOW_SECONDS", "60"))
ADMIN_RATE_LIMIT_ANALYTICS = int(os.getenv("ADMIN_RATE_LIMIT_ANALYTICS", "1"))

_admin_rate_hits = defaultdict(deque)
_admin_rate_lock = Lock()


def _client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _enforce_rate_limit(key: str, max_calls: int, window_seconds: int) -> None:
    now = monotonic()
    with _admin_rate_lock:
        bucket = _admin_rate_hits[key]
        while bucket and (now - bucket[0]) > window_seconds:
            bucket.popleft()
        if len(bucket) >= max_calls:
            raise HTTPException(
                status_code=429,
                detail="Muitas chamadas administrativas em pouco tempo. Tente novamente em instantes.",
            )
        bucket.append(now)


def require_admin(
    x_admin_token: Optional[str] = Header(default=None, alias="X-Admin-Token"),
) -> None:
    if not ADMIN_TOKEN:
        raise HTTPException(
            status_code=503,
            detail="Endpoint administrativo indisponivel: ADMIN_TOKEN nao configurado.",
        )
    if x_admin_token != ADMIN_TOKEN:
        raise HTTPException(status_code=401, detail="Nao autorizado")


def _admin_guard(request: Request, scope: str, max_calls: int) -> None:
    rate_key = f"{scope}:{_client_ip(request)}"
    _enforce_rate_limit(rate_key, max_calls=max_calls, window_seconds=ADMIN_RATE_WINDOW_SECONDS)


def admin_analytics_guard(request: Request, _: None = Depends(require_admin)) -> None:
    _admin_guard(request, "analytics_process", ADMIN_RATE_LIMIT_ANALYTICS)


@app.get("/")
def read_root():
    return {
        "app": "Fiscaliza Jundiai",
        "status": "online",
        "version": "2.1.0",
    }


@app.get("/health", response_model=schemas.HealthResponse)
def health_check(db: Session = Depends(get_db)):
    health = {"status": "ok", "database": "ok"}

    try:
        db.execute(text("SELECT 1"))
    except Exception as e:
        health["database"] = f"error: {str(e)}"
        health["status"] = "error"

    return health


@app.get("/documents", response_model=List[schemas.DocumentoBruto])
def list_documents(
    q: Optional[str] = None,
    fonte: Optional[str] = None,
    limit: int = Query(50, ge=1, le=500),
    db: Session = Depends(get_db),
):
    query = db.query(models.DocumentoBruto)

    if q:
        query = query.filter(models.DocumentoBruto.titulo.ilike(f"%{q}%"))
    if fonte:
        query = query.filter(models.DocumentoBruto.fonte == fonte)

    return query.order_by(models.DocumentoBruto.data_publicacao.desc()).limit(limit).all()


@app.get("/documents/{doc_id}", response_model=schemas.DocumentoBruto)
def get_document(doc_id: int, db: Session = Depends(get_db)):
    doc = db.query(models.DocumentoBruto).filter(models.DocumentoBruto.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Documento nao encontrado")
    return doc


@app.get("/search")
def search_documents(
    q: str = Query(..., min_length=1),
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    por_titulo = db.query(models.DocumentoBruto).filter(or_(
        models.DocumentoBruto.titulo.ilike(f"%{q}%"),
        models.DocumentoBruto.fonte.ilike(f"%{q}%"),
        models.DocumentoBruto.tipo_documento.ilike(f"%{q}%"),
    )).limit(limit).all()
    encontrados = {doc.id: doc for doc in por_titulo}
    for item in buscar(db, q, limite=limit * 5):
        if len(encontrados) >= limit:
            break
        if item["documento_id"] not in encontrados:
            encontrados[item["documento_id"]] = db.get(models.DocumentoBruto, item["documento_id"])
    return list(encontrados.values())


@app.get("/search/trechos")
def search_snippets(
    q: str = Query(..., min_length=1),
    fonte: Optional[str] = None,
    desde: Optional[date] = None,
    ate: Optional[date] = None,
    limit: int = Query(20, ge=1, le=200),
    db: Session = Depends(get_db),
):
    """Busca no texto dos documentos, devolvendo a pagina e o trecho destacado."""
    return buscar(db, q, limite=limit, fonte=fonte, desde=desde, ate=ate)


@app.post("/admin/normalizar/silver")
def trigger_silver_normalization(
    limit: int = Query(500, ge=1, le=5000),
    _: None = Depends(admin_analytics_guard),
    db: Session = Depends(get_db),
):
    return silver_normalizer.normalizar_silver_pendentes(db, raw_limit=limit)


@app.post("/admin/silver/deduplicar")
def trigger_silver_deduplication(
    ano: int = Query(..., ge=2000, le=2100),
    modulo: Optional[str] = Query(default=None),
    mes_inicial: Optional[int] = Query(default=None, ge=1, le=12),
    mes_final: Optional[int] = Query(default=None, ge=1, le=12),
    granularidade: Optional[str] = Query(default=None),
    dry_run: bool = Query(default=True),
    regerar_gold: bool = Query(default=False),
    regerar_reconciliacao: bool = Query(default=False),
    _: None = Depends(admin_analytics_guard),
    db: Session = Depends(get_db),
):
    if modulo and modulo not in silver_normalizer.SUPPORTED_MODULES:
        raise HTTPException(
            status_code=400,
            detail=f"Modulo nao suportado para deduplicacao Silver: {modulo}",
        )
    if (mes_inicial is None) ^ (mes_final is None):
        raise HTTPException(
            status_code=400,
            detail="Para filtro por periodo, informe mes_inicial e mes_final juntos.",
        )
    if mes_inicial is not None and mes_final is not None and mes_final < mes_inicial:
        raise HTTPException(
            status_code=400,
            detail="mes_final nao pode ser menor que mes_inicial.",
        )

    dedupe_stats = silver_normalizer.deduplicar_silver(
        db,
        target_year=ano,
        modulo=modulo,
        mes_inicial=mes_inicial,
        mes_final=mes_final,
        granularidade=granularidade,
        dry_run=dry_run,
    )
    dedupe_stats.update({
        "ano": ano,
        "modulo": modulo or "todos",
        "dry_run": bool(dry_run),
        "raw_preservado": True,
        "regerado_gold": False,
        "regerado_reconciliacao": False,
    })

    observacoes = list(dedupe_stats.get("observacoes") or [])
    if dry_run:
        if regerar_gold or regerar_reconciliacao:
            observacoes.append(
                "dry_run=true: nenhum dado foi alterado e nenhuma re-geracao de Gold/Reconciliacao foi executada."
            )
        dedupe_stats["observacoes"] = observacoes
        return dedupe_stats

    mes_ref = None
    if mes_inicial is not None and mes_final is not None and mes_inicial == mes_final:
        mes_ref = mes_inicial

    if regerar_gold:
        dedupe_stats["gold"] = gold_indicators.gerar_indicadores_mensais(
            db,
            ano=ano,
            mes=mes_ref,
            mes_inicial=mes_inicial,
            mes_final=mes_final,
            granularidade=granularidade,
        )
        dedupe_stats["regerado_gold"] = True
    if regerar_reconciliacao:
        dedupe_stats["reconciliacao"] = reconciliation_service.gerar_reconciliacao_financeira(
            db,
            ano=ano,
            mes=mes_ref,
            modulo=modulo,
            mes_inicial=mes_inicial,
            mes_final=mes_final,
            granularidade=granularidade,
        )
        dedupe_stats["regerado_reconciliacao"] = True
    if not regerar_gold and not regerar_reconciliacao:
        observacoes.append(
            "Execute /admin/processar/ano para atualizar Gold/Reconciliacao apos a deduplicacao."
        )
    dedupe_stats["observacoes"] = observacoes
    return dedupe_stats


@app.post("/admin/gerar/gold-mensal")
def trigger_gold_monthly_generation(
    ano: Optional[int] = Query(default=None, ge=2000, le=2100),
    mes: Optional[int] = Query(default=None, ge=1, le=12),
    _: None = Depends(admin_analytics_guard),
    db: Session = Depends(get_db),
):
    return gold_indicators.gerar_indicadores_mensais(db, ano=ano, mes=mes)


@app.post("/admin/reprocess/receita-classificacao")
def trigger_reprocess_receita_classificacao(
    ano: int = Query(..., ge=2000, le=2100),
    mes: Optional[int] = Query(default=None, ge=1, le=12),
    _: None = Depends(admin_analytics_guard),
    db: Session = Depends(get_db),
):
    return gold_indicators.reprocessar_receita_classificacao(
        db,
        ano=ano,
        mes=mes,
    )


@app.post("/admin/gerar/reconciliacao")
def trigger_reconciliation_generation(
    ano: Optional[int] = Query(default=None, ge=2000, le=2100),
    mes: Optional[int] = Query(default=None, ge=1, le=12),
    modulo: Optional[str] = Query(default=None),
    _: None = Depends(admin_analytics_guard),
    db: Session = Depends(get_db),
):
    return reconciliation_service.gerar_reconciliacao_financeira(
        db,
        ano=ano,
        mes=mes,
        modulo=modulo,
    )


@app.get("/analytics/vereadores/{nome}")
def analytics_vereador(nome: str, db: Session = Depends(get_db)):
    return camara_service.vereador_por_nome(db, nome)


@app.get("/analytics/gastos/secretaria")
def analytics_gastos_secretaria(
    nome: str = Query(..., min_length=1),
    ano: Optional[int] = None,
    db: Session = Depends(get_db),
):
    return analytics_service.gastos_secretaria(db, nome, ano)


@app.get("/analytics/gastos/termo")
def analytics_gastos_termo(
    termo: str = Query(..., min_length=1),
    ano: Optional[int] = None,
    db: Session = Depends(get_db),
):
    return analytics_service.gastos_por_termo(db, termo, ano)


@app.get("/analytics/gastos/secretarias")
def analytics_gastos_secretarias(
    ano: Optional[int] = None,
    db: Session = Depends(get_db),
):
    return analytics_service.gastos_por_secretarias(db, ano)


def _ou_404(ficha):
    if ficha is None:
        raise HTTPException(status_code=404, detail="Registro nao encontrado")
    return ficha


@app.get("/contratos")
def listar_contratos(
    termo: Optional[str] = None,
    ano: Optional[int] = None,
    secretaria: Optional[int] = None,
    fornecedor: Optional[str] = None,
    ordem: Literal["recentes", "valor"] = "recentes",
    limite: int = Query(50, ge=1, le=500),
    inicio: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return contratos_service.listar_contratos(
        db, termo=termo, ano=ano, secretaria=secretaria, fornecedor=fornecedor,
        ordem=ordem, limite=limite, inicio=inicio,
    )


@app.get("/contratos/{contrato_id}")
def ver_contrato(contrato_id: str, db: Session = Depends(get_db)):
    return _ou_404(contratos_service.ficha_contrato(db, contrato_id))


@app.get("/licitacoes")
def listar_licitacoes(
    termo: Optional[str] = None,
    ano: Optional[int] = None,
    modalidade: Optional[int] = None,
    limite: int = Query(50, ge=1, le=500),
    inicio: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return contratos_service.listar_licitacoes(
        db, termo=termo, ano=ano, modalidade=modalidade, limite=limite, inicio=inicio,
    )


@app.get("/licitacoes/{licitacao_id}")
def ver_licitacao(licitacao_id: str, db: Session = Depends(get_db)):
    return _ou_404(contratos_service.ficha_licitacao(db, licitacao_id))


@app.get("/fornecedores")
def listar_fornecedores(
    termo: Optional[str] = None,
    limite: int = Query(50, ge=1, le=500),
    inicio: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return contratos_service.listar_fornecedores(db, termo=termo, limite=limite, inicio=inicio)


@app.get("/fornecedores/{fornecedor_id}")
def ver_fornecedor(fornecedor_id: str, db: Session = Depends(get_db)):
    return _ou_404(contratos_service.ficha_fornecedor(db, fornecedor_id))


@app.get("/analytics/receitas")
def analytics_receitas(
    ano: Optional[int] = None,
    termo: Optional[str] = None,
    limit: int = Query(100, ge=1, le=2000),
    db: Session = Depends(get_db),
):
    return analytics_service.receitas_analytics(db, ano=ano, termo=termo, limit=limit)


@app.get("/analytics/servidores/remuneracao")
def analytics_servidores_remuneracao(
    ano: Optional[int] = None,
    mes: Optional[int] = None,
    secretaria: Optional[str] = None,
    limit: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
):
    return analytics_service.servidores_remuneracao(
        db,
        ano=ano,
        mes=mes,
        secretaria=secretaria,
        limit=limit,
    )


@app.get("/analytics/auditoria/remuneracao")
def analytics_auditoria_remuneracao(
    ano: int = Query(..., ge=2000, le=2100),
    ate_mes: int = Query(12, ge=1, le=12),
    db: Session = Depends(get_db),
):
    return analytics_service.auditoria_remuneracao_mensal(db, ano=ano, ate_mes=ate_mes)


@app.get("/analytics/camara/financeiro")
def analytics_camara_financeiro(ano: Optional[int] = None):
    return analytics_service.camara_financeiro(ano)


@app.get("/analytics/camara/anos-disponiveis")
def get_camara_anos_disponiveis():
    return analytics_service.get_camara_anos_disponiveis()


@app.get("/analytics/gold/anos-disponiveis")
def get_anos_disponiveis(db: Session = Depends(get_db)):
    return analytics_service.get_anos_disponiveis(db)


@app.get("/analytics/gold/financeiro")
def analytics_gold_financeiro(
    ano: Optional[int] = Query(default=None, ge=2000, le=2100),
    mes: Optional[int] = Query(default=None, ge=1, le=12),
    include_legacy_fallback: bool = Query(default=True),
    db: Session = Depends(get_db),
):
    return analytics_service.dashboard_financeiro_gold(
        db,
        ano=ano,
        mes=mes,
        include_legacy_fallback=include_legacy_fallback,
    )


@app.get("/analytics/temas")
def analytics_temas(limit: int = Query(20, ge=1, le=200), db: Session = Depends(get_db)):
    return analytics_service.temas_frequentes(db, limit=limit)


@app.get("/analytics/bairros")
def analytics_bairros(limit: int = Query(20, ge=1, le=200), db: Session = Depends(get_db)):
    return analytics_service.bairros_frequentes(db, limit=limit)


@app.get("/analytics/secretarias")
def analytics_secretarias(
    tipo_documento: Optional[str] = None,
    limit: int = Query(20, ge=1, le=200),
    db: Session = Depends(get_db),
):
    return analytics_service.secretarias_frequentes(db, tipo_documento=tipo_documento, limit=limit)


@app.post("/admin/importar/receita-classificacao-csv")
async def importar_receita_classificacao_csv(
    file: UploadFile = File(...),
    ano: int = Query(..., description="Ano correspondente aos dados"),
    mes_inicial: int = Query(..., description="Mês inicial do período"),
    mes_final: int = Query(..., description="Mês final do período"),
    granularidade: Optional[str] = Query(default=None, description="Granularidade temporal (opcional)"),
    _: None = Depends(admin_analytics_guard),
    db: Session = Depends(get_db),
):
    contents = await file.read()
    csv_text = ""
    for encoding in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            csv_text = contents.decode(encoding)
            break
        except UnicodeDecodeError:
            continue
    if not csv_text:
        csv_text = contents.decode("utf-8", errors="replace")

    try:
        from app.analytics import admin_importer
        granularidade_resolvida = admin_importer.infer_granularidade(
            mes_inicial=mes_inicial,
            mes_final=mes_final,
            granularidade=granularidade,
        )
        periodo_label = admin_importer.build_periodo_label(
            ano=ano,
            mes_inicial=mes_inicial,
            mes_final=mes_final,
            granularidade=granularidade_resolvida,
        )
        raw_response = admin_importer.salvar_raw_receitas_csv(
            db=db,
            csv_text=csv_text,
            ano=ano,
            mes_inicial=mes_inicial,
            mes_final=mes_final,
            granularidade=granularidade_resolvida,
            url_origem=file.filename,
        )
        return {
            "status": "sucesso",
            "mensagem": "Arquivo CSV importado e salvo com sucesso na camada RAW/Bronze",
            "raw_response_id": raw_response.id,
            "hash": raw_response.hash_conteudo,
            "periodo": {
                "ano": ano,
                "mes_inicial": mes_inicial,
                "mes_final": mes_final,
                "granularidade": granularidade_resolvida,
                "label": periodo_label,
            },
            "tem_total_geral": raw_response.tem_total_geral,
            "seguro_para_indicador": raw_response.seguro_para_indicador,
        }
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erro interno de processamento: {str(e)}")


@app.post("/admin/processar/ano")
def processar_ano_pipeline(
    ano: int = Query(..., description="Ano a ser processado pelas camadas Silver, Gold e Reconciliacao"),
    mes_inicial: Optional[int] = Query(default=None, ge=1, le=12),
    mes_final: Optional[int] = Query(default=None, ge=1, le=12),
    granularidade: Optional[str] = Query(default=None),
    _: None = Depends(admin_analytics_guard),
    db: Session = Depends(get_db),
):
    try:
        from app.analytics import silver_normalizer, gold_indicators, admin_importer
        from app.analytics import reconciliation as reconciliation_svc

        if (mes_inicial is None) ^ (mes_final is None):
            raise HTTPException(
                status_code=400,
                detail="Para processamento por periodo, informe mes_inicial e mes_final juntos.",
            )

        granularidade_resolvida: Optional[str] = None
        periodo_label = f"Ano {ano} (todos os periodos coletados)"
        if mes_inicial is not None and mes_final is not None:
            _, mes_inicial, mes_final = admin_importer.validar_periodo(ano, mes_inicial, mes_final)
            granularidade_resolvida = admin_importer.infer_granularidade(
                mes_inicial=mes_inicial,
                mes_final=mes_final,
                granularidade=granularidade,
            )
            periodo_label = admin_importer.build_periodo_label(
                ano=ano,
                mes_inicial=mes_inicial,
                mes_final=mes_final,
                granularidade=granularidade_resolvida,
            )

        raw_query = db.query(models.RawPortalResponse).filter(
            models.RawPortalResponse.fonte == "portal_transparencia",
            models.RawPortalResponse.ano == ano,
            models.RawPortalResponse.passou_validacao.is_(True),
            or_(models.RawPortalResponse.motivo_rejeicao.is_(None), models.RawPortalResponse.motivo_rejeicao == ""),
            models.RawPortalResponse.status_http >= 200,
            models.RawPortalResponse.status_http < 300,
            models.RawPortalResponse.modulo.in_(["receita_classificacao", "despesa_secretaria"]),
        )
        if mes_inicial is not None and mes_final is not None:
            raw_query = raw_query.filter(
                models.RawPortalResponse.mes_inicial == mes_inicial,
                models.RawPortalResponse.mes_final == mes_final,
            )
            if granularidade_resolvida:
                raw_query = raw_query.filter(models.RawPortalResponse.granularidade == granularidade_resolvida)
        raw_validos = raw_query.all()
        if not raw_validos:
            raise HTTPException(
                status_code=400,
                detail="Nao ha dados RAW validos para processar este ano/periodo.",
            )

        mes_referencia = None
        if granularidade_resolvida == "mensal" and mes_inicial is not None:
            mes_referencia = mes_inicial

        silver_stats = silver_normalizer.normalizar_silver_pendentes(
            db,
            target_year=ano,
            mes_inicial=mes_inicial,
            mes_final=mes_final,
            granularidade=granularidade_resolvida,
        )
        gold_stats = gold_indicators.gerar_indicadores_mensais(
            db,
            ano=ano,
            mes=mes_referencia,
            mes_inicial=mes_inicial,
            mes_final=mes_final,
            granularidade=granularidade_resolvida,
        )
        reconcile_stats = reconciliation_svc.gerar_reconciliacao_financeira(
            db,
            ano=ano,
            mes=mes_referencia,
            mes_inicial=mes_inicial,
            mes_final=mes_final,
            granularidade=granularidade_resolvida,
        )

        indicador_existente = db.query(models.IndicadorFinanceiroMensal).filter(
            models.IndicadorFinanceiroMensal.ano == ano,
            or_(
                models.IndicadorFinanceiroMensal.valor_arrecadado_coletado.is_not(None),
                models.IndicadorFinanceiroMensal.valor_pago_coletado.is_not(None),
                models.IndicadorFinanceiroMensal.total_arrecadado.is_not(None),
                models.IndicadorFinanceiroMensal.total_pago.is_not(None),
            ),
        )
        if mes_referencia is not None:
            indicador_existente = indicador_existente.filter(
                models.IndicadorFinanceiroMensal.mes == mes_referencia
            )
        ano_disponivel = indicador_existente.first() is not None

        return {
            "status": "sucesso",
            "ano": ano,
            "mes_inicial": mes_inicial,
            "mes_final": mes_final,
            "granularidade": granularidade_resolvida,
            "label": periodo_label,
            "raws_validos": len(raw_validos),
            "silver": silver_stats,
            "gold": gold_stats,
            "reconciliacao": reconcile_stats,
            "ano_disponivel": ano_disponivel,
            "observacoes": [],
            "etapas": {
                "silver": silver_stats,
                "gold": gold_stats,
                "reconciliacao": reconcile_stats,
            }
        }
    except HTTPException:
        raise
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Erro ao processar pipeline do ano {ano}: {str(e)}")


@app.get("/vereadores")
def listar_vereadores(em_exercicio: bool | None = None, db: Session = Depends(get_db)):
    return camara_service.listar_vereadores(db, em_exercicio)


@app.get("/vereadores/{vereador_id}")
def ficha_vereador(vereador_id: int, ano: int | None = Query(None, ge=1990, le=2100), db: Session = Depends(get_db)):
    return _ou_404(camara_service.ficha_vereador(db, vereador_id, ano))


@app.get("/vereadores/{vereador_id}/proposicoes")
def proposicoes_do_vereador(
    vereador_id: int,
    principal: bool | None = None,
    termo: str | None = None,
    tipo: str | None = None,
    ano: int | None = Query(None, ge=1990, le=2100),
    limite: int = Query(50, ge=1, le=200),
    inicio: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return camara_service.listar_proposicoes(
        db, termo=termo, tipo=tipo, ano=ano, vereador_id=vereador_id, principal=principal, limite=limite, inicio=inicio)


@app.get("/vereadores/{vereador_id}/votos")
def votos_do_vereador(
    vereador_id: int,
    voto: str | None = None,
    ano: int | None = Query(None, ge=1990, le=2100),
    limite: int = Query(50, ge=1, le=200),
    inicio: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return _ou_404(camara_service.votos_do_vereador(db, vereador_id, ano, voto, limite, inicio))


@app.get("/vereadores/{vereador_id}/presencas")
def presencas_do_vereador(
    vereador_id: int, ano: int | None = Query(None, ge=1990, le=2100), db: Session = Depends(get_db)
):
    return _ou_404(camara_service.presencas_do_vereador(db, vereador_id, ano))


@app.get("/proposicoes")
def listar_proposicoes(
    termo: str | None = None,
    tipo: str | None = None,
    situacao: str | None = None,
    ano: int | None = Query(None, ge=1990, le=2100),
    limite: int = Query(50, ge=1, le=200),
    inicio: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return camara_service.listar_proposicoes(
        db, termo=termo, tipo=tipo, situacao=situacao, ano=ano, limite=limite, inicio=inicio)


@app.get("/proposicoes/{proposicao_id}")
def ficha_proposicao(proposicao_id: str, db: Session = Depends(get_db)):
    return _ou_404(camara_service.ficha_proposicao(db, proposicao_id))


@app.get("/sessoes")
def listar_sessoes(
    ano: int | None = Query(None, ge=1990, le=2100),
    limite: int = Query(50, ge=1, le=200),
    inicio: int = Query(0, ge=0),
    db: Session = Depends(get_db),
):
    return camara_service.listar_sessoes(db, ano, limite, inicio)


@app.get("/sessoes/{sessao_id}")
def ficha_sessao(sessao_id: int, db: Session = Depends(get_db)):
    return _ou_404(camara_service.ficha_sessao(db, sessao_id))


@app.get("/votacoes/{votacao_id}")
def ficha_votacao(votacao_id: str, db: Session = Depends(get_db)):
    return _ou_404(camara_service.ficha_votacao(db, votacao_id))
