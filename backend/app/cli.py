"""
Linha de comando do Fiscaliza Jundiai.

    python -m app.cli atualizar                          tudo, em ordem (rotina diaria)
    python -m app.cli historico --desde 2025 --ate 2026  carga de anos anteriores
    python -m app.cli despesas-mensais --desde 2021      so as despesas mes a mes
    python -m app.cli coletar [--fonte X]                so a coleta
    python -m app.cli processar                          so o tratamento
    python -m app.cli relatorio                          mostra o estado atual
    python -m app.cli buscar "merenda escolar"           busca no texto dos documentos
"""
import argparse
import logging
import sys
from datetime import date

from sqlalchemy import text

from app import pipeline, relatorio
from app.database.database import SessionLocal, engine
from app.setup_db import init_db


def _parser():
    parser = argparse.ArgumentParser(prog="python -m app.cli", description="Fiscaliza Jundiai")
    comandos = parser.add_subparsers(dest="comando", required=True)
    com_fonte = argparse.ArgumentParser(add_help=False)
    com_fonte.add_argument("--fonte", action="append", choices=list(pipeline.FONTES),
                           help="limita a uma fonte (pode repetir)")

    comandos.add_parser("atualizar", parents=[com_fonte], help="coleta, trata e gera o relatorio")
    comandos.add_parser("coletar", parents=[com_fonte], help="so a coleta recente")
    comandos.add_parser("processar", help="so o tratamento")
    comandos.add_parser("relatorio", help="mostra o estado atual, sem coletar")

    historico = comandos.add_parser("historico", parents=[com_fonte], help="carga de anos anteriores")
    historico.add_argument("--desde", type=int, required=True, metavar="ANO")
    historico.add_argument("--ate", type=int, default=date.today().year, metavar="ANO")
    historico.add_argument("--refazer", action="store_true", help="repete anos ja concluidos")

    mensais = comandos.add_parser("despesas-mensais", help="so as despesas mes a mes, por secretaria")
    mensais.add_argument("--desde", type=int, required=True, metavar="ANO")
    mensais.add_argument("--ate", type=int, default=date.today().year, metavar="ANO")

    busca = comandos.add_parser("buscar", help="busca no texto dos documentos")
    busca.add_argument("termo", help='palavras, ou "frase exata" entre aspas')
    busca.add_argument("--fonte", choices=list(pipeline.FONTES))
    busca.add_argument("--mandato", help="ex.: 2021-2024")
    busca.add_argument("--desde", type=date.fromisoformat, metavar="AAAA-MM-DD")
    busca.add_argument("--ate", type=date.fromisoformat, metavar="AAAA-MM-DD")
    busca.add_argument("--limite", type=int, default=10)
    return parser


def _concluir(coletas, tratamento) -> int:
    with SessionLocal() as db:
        dados = relatorio.gerar(db, coletas, tratamento)
        caminho = relatorio.salvar(db, dados)
    # Junta o arquivo -wal ao banco, para que um unico arquivo contenha tudo.
    with engine.connect() as conn:
        conn.execute(text("PRAGMA wal_checkpoint(TRUNCATE)"))
    print(relatorio.em_markdown(dados))
    print(f"Relatório salvo em {caminho}")
    # 2 = terminou, mas ha o que avisar. 1 fica para falha do proprio programa.
    return 2 if dados["alertas"] else 0


def _buscar(args) -> int:
    from app.processors.documentos import buscar

    with SessionLocal() as db:
        itens = buscar(db, args.termo, limite=args.limite, fonte=args.fonte,
                       mandato=args.mandato, desde=args.desde, ate=args.ate)
    for item in itens:
        print(f"{item['data'] or item['ano'] or 'sem data'} | {item['titulo']} | página {item['pagina']}"
              f" | mandato {item['mandato'] or '?'}\n  {item['trecho']}\n  {item['url']}\n")
    print(f"{len(itens)} resultado(s)")
    return 0


def main(argv=None) -> int:
    args = _parser().parse_args(argv)
    logging.basicConfig(level=logging.WARNING, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("app").setLevel(logging.INFO if args.comando != "buscar" else logging.WARNING)
    init_db()

    if args.comando == "buscar":
        return _buscar(args)
    if args.comando == "relatorio":
        with SessionLocal() as db:
            print(relatorio.em_markdown(relatorio.gerar(db)))
        return 0
    if args.comando == "processar":
        return _concluir([], pipeline.processar())
    if args.comando == "coletar":
        coletas = pipeline.coletar(args.fonte)
        for c in coletas:
            print(f"{c.fonte}: {c.status}, {c.novos} novo(s), {c.atualizados} atualizado(s)")
        return 2 if any(c.status in ("erro", "parcial") for c in coletas) else 0
    if args.comando == "historico":
        coletas = pipeline.coletar_historico(args.desde, args.ate, args.fonte, args.refazer)
    elif args.comando == "despesas-mensais":
        coletas = [pipeline.coletar_despesas_mensais(args.desde, args.ate)]
    else:
        coletas = pipeline.coletar(args.fonte)
    return _concluir(coletas, pipeline.processar())


if __name__ == "__main__":
    sys.exit(main())
