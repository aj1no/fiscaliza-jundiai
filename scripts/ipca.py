"""IPCA Brasil, SIDRA 1737. Guarda a resposta para reproduzir a comparação offline."""
from datetime import date
from decimal import Decimal
import hashlib
import json
from urllib.request import urlopen
from conferir_portal import root, atomic, encode

URL = 'https://servicodados.ibge.gov.br/api/v3/agregados/1737/periodos/200301-202512/variaveis/2266?localidades=N1%5Ball%5D'
ARCHIVE = root/'scripts'/'ipca.json'


def summarize(raw, collected):
    item, = json.loads(raw)
    result, = item['resultados']
    series, = result['series']
    if (item['id'] != '2266' or not item['variavel'].startswith('IPCA - Número-índice')
            or series['localidade']['id'] != '1' or series['localidade']['nivel']['id'] != 'N1'):
        raise ValueError('Série do IPCA incorreta')
    values = series['serie']
    expected = {f'{year}{month:02}' for year in range(2003, 2026) for month in range(1, 13)}
    if set(values) != expected:
        raise ValueError('IPCA incompleto ou período incorreto')
    # A divisão por 12 se cancela no quociente das médias anuais.
    sums = {str(y): 0 for y in range(2003, 2026)}
    for month, value in values.items():
        n = Decimal(value) * 100
        if not n.is_finite() or n <= 0 or n != int(n):
            raise ValueError('Índice mensal inválido')
        sums[month[:4]] += int(n)
    return dict(base=2025, sums=sums, date=date.fromisoformat(collected).isoformat(),
                sha256=hashlib.sha256(raw.encode()).hexdigest())


def indices(refresh=False):
    if refresh:
        with urlopen(URL, timeout=25) as response:
            raw = response.read().decode('utf8')
        collected = date.today().isoformat()
        result = summarize(raw, collected)
        atomic(ARCHIVE, encode(dict(raw=raw, date=collected)))
        return result
    record = json.loads(ARCHIVE.read_text(encoding='utf8'))
    return summarize(record['raw'], record['date'])
