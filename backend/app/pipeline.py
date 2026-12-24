"""Orquestra a coleta e o tratamento: fontes -> Bronze -> Prata -> Ouro -> Reconciliacao."""
import logging
from datetime import date

from app.analytics import contratos, gold_indicators, reconciliation, silver_normalizer
from app.collectors.camara import CamaraCollector
from app.collectors.imprensa_oficial import ImprensaOficialCollector
from app.collectors.portal_transparencia import PortalTransparenciaCollector
from app.database.database import SessionLocal
from app.ingestion.http import FonteBloqueada
from app.ingestion.resultado import ResultadoColeta
from app.models import models
from app.processors.documentos import processar_pendentes

logger = logging.getLogger(__name__)

FONTES = {
    "portal_transparencia": PortalTransparenciaCollector,
    "imprensa_oficial": ImprensaOficialCollector,
    "camara": CamaraCollector,
}


def _executar(fonte: str, *args) -> ResultadoColeta:
    """Uma fonte que quebra nunca derruba as outras."""
    try:
        return FONTES[fonte]().collect(*args)
    except Exception as exc:
        logger.exception("Falha inesperada em %s", fonte)
        resultado = ResultadoColeta(fonte)
        resultado.falhou(exc, status="erro")
        return resultado


def coletar(fontes=None, hoje: date = None) -> list[ResultadoColeta]:
    """Rotina diaria: so o que e recente."""
    hoje = hoje or date.today()
    resultados = []
    for fonte in fontes or FONTES:
        if fonte == "portal_transparencia":
            # No comeco do ano a prefeitura ainda fecha os numeros do ano anterior.
            primeiro_ano = hoje.year - 1 if hoje.month <= 3 else hoje.year
            resultados.append(_executar(fonte, primeiro_ano, hoje.year))
        else:
            resultados.append(_executar(fonte))
    return resultados


def coletar_historico(ano_inicial: int, ano_final: int, fontes=None, refazer=False,
                      hoje: date = None) -> list[ResultadoColeta]:
    """
    Carga por ano e fonte, do ano mais recente para o mais antigo. Cada bloco concluido sem
    erro fica marcado e nao e repetido; os demais sao retomados na proxima chamada.
    """
    hoje = hoje or date.today()
    resultados = []
    for fonte in fontes or FONTES:
        for ano in range(min(ano_final, hoje.year), ano_inicial - 1, -1):
            with SessionLocal() as db:
                if not refazer and db.get(models.ProgressoHistorico, (fonte, ano)):
                    logger.info("%s %s ja concluido, pulando", fonte, ano)
                    continue
            logger.info("Carga historica: %s %s", fonte, ano)
            if fonte == "portal_transparencia":
                resultado = _executar(fonte, ano, ano)
            else:
                resultado = _executar(fonte, date(ano, 1, 1), min(date(ano, 12, 31), hoje))
            resultados.append(resultado)
            if resultado.status == "bloqueado":
                break
            # O ano corrente continua recebendo dados, entao nunca e dado como concluido.
            if resultado.status == "sucesso" and ano < hoje.year:
                with SessionLocal() as db:
                    db.merge(models.ProgressoHistorico(fonte=fonte, ano=ano))
                    db.commit()
    return resultados


def coletar_despesas_mensais(ano_inicial: int, ano_final: int, hoje: date = None) -> ResultadoColeta:
    """So as despesas mes a mes, sem repetir o resto da carga do portal."""
    hoje = hoje or date.today()
    coletor = PortalTransparenciaCollector()
    try:
        with SessionLocal() as db:
            for ano in range(min(ano_final, hoje.year), ano_inicial - 1, -1):
                coletor.coletar_despesas_mensais(db, ano)
    except FonteBloqueada as exc:
        coletor.resultado.falhou(exc, status="bloqueado")
    return coletor.resultado


def processar() -> dict:
    """Trata os documentos pendentes e refaz Prata, Ouro e Reconciliacao."""
    erros = []
    with SessionLocal() as db:
        documentos = processar_pendentes(db)
        erros.extend(documentos["erros"])

        try:
            contratos.reconstruir(db)
        except Exception as exc:
            db.rollback()
            logger.exception("Erro ao montar as tabelas de contratos")
            erros.append(f"contratos: {exc!r}")

        prata = silver_normalizer.normalizar_silver_pendentes(db)
        if prata["erros"]:
            erros.append(f"prata: {prata['erros']} erro(s) ao normalizar")

        anos = sorted({
            ano for model in (models.DespesaNormalizada, models.ReceitaNormalizada)
            for (ano,) in db.query(model.ano).distinct() if ano is not None
        })
        for ano in anos:
            ouro = gold_indicators.gerar_indicadores_mensais(db, ano=ano)
            if ouro["erros"]:
                erros.append(f"ouro {ano}: {ouro['observacoes'][-1]}")
            try:
                reconciliation.gerar_reconciliacao_financeira(db, ano=ano)
            except Exception as exc:
                db.rollback()
                logger.exception("Erro na reconciliacao de %s", ano)
                erros.append(f"reconciliacao {ano}: {exc}")
    return {"documentos": documentos["processados"], "anos": anos, "erros": erros}
