import os
from pathlib import Path

from dotenv import load_dotenv
from sqlalchemy import create_engine, event
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

load_dotenv()

DEFAULT_DB_PATH = Path(__file__).resolve().parents[2] / "data" / "fiscaliza.db"
DATABASE_URL = os.getenv("DATABASE_URL") or f"sqlite:///{DEFAULT_DB_PATH}"


def criar_engine(url: str = DATABASE_URL):
    if not url.startswith("sqlite"):
        raise RuntimeError(
            "O Fiscaliza usa somente SQLite. Ajuste DATABASE_URL (ex.: sqlite:///data/fiscaliza.db) "
            "ou remova a variavel para usar o caminho padrao."
        )

    options = {"connect_args": {"check_same_thread": False, "timeout": 30}}
    caminho = url.split("///", 1)[1] if "///" in url else ""
    em_memoria = caminho in ("", ":memory:")
    if em_memoria:
        options["poolclass"] = StaticPool
    else:
        Path(caminho).parent.mkdir(parents=True, exist_ok=True)

    novo_engine = create_engine(url, **options)

    @event.listens_for(novo_engine, "connect")
    def _configurar_sqlite(connection, _record):
        cursor = connection.cursor()
        if not em_memoria:
            # WAL permite ler (painel) enquanto a coleta escreve.
            cursor.execute("PRAGMA journal_mode=WAL")
            cursor.execute("PRAGMA synchronous=NORMAL")
        cursor.close()

    return novo_engine


engine = criar_engine()
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)


def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
