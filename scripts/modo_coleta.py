"""Impede que a reconstituição preencha lacunas com novas respostas."""
from contextlib import contextmanager
from contextvars import ContextVar

_replay = ContextVar('replay', default=False)


@contextmanager
def somente_arquivos():
    token = _replay.set(True)
    try:
        yield
    finally:
        _replay.reset(token)


def antes_de_baixar(path):
    if _replay.get():
        raise FileNotFoundError('Falta evidência local: ' + path.name)
