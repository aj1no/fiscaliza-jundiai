"""Confere se o banco pode ser publicado. Uso: python -m app.publicacao CAMINHO"""
import sqlite3
import sys

MODULO = "remuneracao_servidores"
# Todo lugar onde a folha de pagamento pode deixar nomes e salarios.
CONSULTAS = {
    "servidores_remuneracao": "SELECT count(*) FROM servidores_remuneracao",
    "documentos_brutos": f"SELECT count(*) FROM documentos_brutos WHERE tipo_documento = '{MODULO}'",
    "raw_portal_responses": f"SELECT count(*) FROM raw_portal_responses WHERE modulo = '{MODULO}'",
}


def problemas(banco):
    encontrados = []
    if banco.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
        encontrados.append("banco corrompido")
    for tabela, consulta in CONSULTAS.items():
        total = banco.execute(consulta).fetchone()[0]
        if total:
            encontrados.append(f"{total} registro(s) de remuneracao em {tabela}")
    return encontrados


def main(caminho):
    # mode=rw: um caminho errado falha em vez de criar um banco vazio.
    banco = sqlite3.connect(f"file:{caminho}?mode=rw", uri=True)
    try:
        banco.execute("PRAGMA wal_checkpoint(TRUNCATE)")
        encontrados = problemas(banco)
    finally:
        banco.close()
    for problema in encontrados:
        print(f"Publicacao recusada: {problema}")
    return 1 if encontrados else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1]))
