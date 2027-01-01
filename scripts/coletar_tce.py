"""Cache privado das despesas mensais do TCESP."""
import json
import re
from collections import Counter
from cruzar_imprensa import clean, cents
import os
from pathlib import Path
import sys
import urllib.request

BASE = 'https://transparencia.tce.sp.gov.br/api/json/despesas/jundiai/'
CACHE = Path(os.environ.get('LOCALAPPDATA', Path.home()))/'FiscalizaJundiai'/'tce'
MONTHS = 'Janeiro Fevereiro Março Abril Maio Junho Julho Agosto Setembro Outubro Novembro Dezembro'.split()


ORG = {
    'FUNDACAO CASA DA CULTURA E ESPORTES':'cultura',
    'FUNDACAO TELEVISAO EDUCATIVA DE JUNDIAI TVE':'tvtec',
    'FUNDACAO SERRA DO JAPI':'japi',
    'FACULDADE DE MEDICINA DE JUNDIAI':'fmj',
    'ESCOLA SUPERIOR DE EDUCACAO FISICA ESEFJ':'esef',
    'INSTITUTO DE PREVIDENCIA DO MUNICIPIO DE JUNDIAI IPREJUN':'iprejun',
    'ESCOLA DE GESTAO PUBLICA DE JUNDIAI EGP':'egp',
}


def money(s):
    if not re.fullmatch(r'-?\d+,\d{2}',s):
        raise ValueError('Valor inesperado no TCESP')
    return cents(s.replace(',','.'))


def summarize(rows):
    sums,counts=Counter(),Counter()
    for row in rows:
        if row['evento']!='Valor Pago':
            continue
        key=ORG.get(clean(row['orgao']))
        if key:
            sums[key]+=money(row['vl_despesa'])
            counts[key]+=1
    return dict(sums),dict(counts)


class NoRecords(ValueError):
    pass


def validate(raw, year, month):
    rows = json.loads(raw)
    if rows==[]:
        raise NoRecords('Sem lançamentos disponíveis')
    if not isinstance(rows,list):
        raise ValueError('Resposta inesperada do TCESP')
    for row in rows:
        if row['mes'] != MONTHS[month-1] or not row['dt_emissao_despesa'].endswith(f'/{year}'):
            raise ValueError('Competência divergente')
    return rows


def fetch(year, month, folder=CACHE):
    if not 1 <= month <= 12:
        raise ValueError('Mês inválido')
    with urllib.request.urlopen(f'{BASE}{year}/{month}',timeout=45) as response:
        raw = response.read()
    rows = validate(raw,year,month)
    summarize(rows)
    folder.mkdir(exist_ok=True,parents=True)
    dest = folder/f'{year}-{month:02}.json'
    temp = dest.with_suffix('.tmp')
    temp.write_bytes(raw)
    temp.replace(dest)
    print(dest.name,len(rows))


if __name__ == '__main__':
    fetch(*map(int,sys.argv[1:]))
