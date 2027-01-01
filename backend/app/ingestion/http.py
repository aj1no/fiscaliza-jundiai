"""Sessao HTTP que espera entre requisicoes e respeita pedidos de espera do servidor."""
import os
import time

import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry


class FonteBloqueada(Exception):
    """O site recusou o acesso automatizado. Nao tentamos contornar."""


class SessaoEducada(requests.Session):
    def __init__(self, intervalo=None):
        super().__init__()
        self.intervalo = float(
            intervalo if intervalo is not None else os.getenv("COLETA_INTERVALO_SEGUNDOS", "1")
        )
        self._ultima = 0.0
        self.headers.update({
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
            ),
        })
        retry = Retry(
            total=3,
            backoff_factor=2,
            status_forcelist=(429, 502, 503, 504),
            allowed_methods=("GET",),
            raise_on_status=False,
        )
        self.mount("https://", HTTPAdapter(max_retries=retry))

    def request(self, method, url, **kwargs):
        espera = self.intervalo - (time.monotonic() - self._ultima)
        if espera > 0:
            time.sleep(espera)
        kwargs.setdefault("timeout", 60)
        try:
            resposta = super().request(method, url, **kwargs)
        finally:
            self._ultima = time.monotonic()
        if resposta.status_code in (401, 403):
            raise FonteBloqueada(f"{url} recusou o acesso (HTTP {resposta.status_code})")
        return resposta
