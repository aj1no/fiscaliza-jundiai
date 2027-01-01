"""Extrai apenas os totais de exercícios anteriores. As respostas originais ficam locais."""
from pathlib import Path
import re
import time
from conferir_portal import query, root, atomic, encode


def summarize(folder):
    years = []
    for year in range(2003, 2025):
        values = {}
        for mode in ('revenue', 'paid'):
            if not (folder / f'PMJ{year}{mode}.json').exists():
                time.sleep(.5)
            result = query(folder, 'PMJ', year, mode)
            values[mode] = {k:result[k] for k in ('value','time','sha256','url')}
            if mode == 'paid':
                rows = result['rows']
                if len({r['label'] for r in rows}) != len(rows) or any(r['paid'] < 0 for r in rows):
                    raise ValueError(f'Revisar secretarias de {year}')
                values['lines'] = len(rows)
                values['areas'] = [[r[k] for k in ('label','paid','booked','checked')] for r in rows]
                check = query(folder,'PMJ',year,'actions')
                fields = ('paid','booked','checked','budget')
                totals = {k:sum(r[k] for r in rows) for k in fields}
                other = {k:sum(r[k] for r in check['rows']) for k in fields}
                values[mode]['totals'] = totals
                values[mode]['byAction'] = dict(url=check['url'],time=check['time'],
                    sha256=check['sha256'],count=len(check['rows']),totals=other,
                    differences=[k for k in fields if totals[k] != other[k]])
        years.append(dict(year=year, **values))
    validate(years)
    return years


def validate(years):
    if [row['year'] for row in years] != list(range(2003, 2025)):
        raise ValueError('Série anual incompleta')
    for row in years:
        year = row['year']
        if not 0 < row['lines'] < 1000:
            raise ValueError('Conferir linhas das secretarias')
        if len(row['areas']) != row['lines'] or len({a[0] for a in row['areas']}) != row['lines']:
            raise ValueError('Secretarias incompletas ou repetidas')
        ref = row['paid']['byAction']
        if (ref['url'] != row['paid']['url'].replace('tipo=1&','tipo=5&')
                or not re.fullmatch('[a-f0-9]{64}',ref['sha256']) or not ref['count']):
            raise ValueError('Referência por ação inválida')
        if (row['paid']['totals']['budget'] != ref['totals']['budget']) != ('budget' in ref['differences']):
            raise ValueError('Conferir diferença de dotação')
        for i,field in enumerate(('paid','booked','checked'),1):
            total = sum(a[i] for a in row['areas'])
            if (any(type(a[i]) != int or a[i] < 0 for a in row['areas'])
                    or total != row['paid']['totals'][field]
                    or (total != ref['totals'][field]) != (field in ref['differences'])
                    or (field == 'paid' and total != row['paid']['value'])):
                raise ValueError(f'Conferir {year} {field}')
        for mode, route in (
            ('paid', f'Despesas/GetDespesasPorClassificacao?ano={year}&data_inicial=1&data_final=12&tipo=1&page=1'),
            ('revenue', f'Receitas/GetReceitasPorClassificacao?ano={year}&mes_inicial=1&mes_final=12')):
            src = row[mode]
            if (type(src['value']) != int or not 0 < src['value'] < 2**53
                    or not re.fullmatch('[a-f0-9]{64}', src['sha256'])
                    or src['url'] != 'https://web21.cijun.sp.gov.br/PMJ/YC/'+route):
                raise ValueError(f'Conferir {year} {mode}')


def render(years, prices):
    from camara_historico import stored
    template = (root/'scripts'/'historico.js').read_text(encoding='utf8')
    return 'const historicYears = '+encode(years)+';\nconst historicPrices = '+encode(prices)+';\nconst councilYears = '+encode(stored())+';\n'+template


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path, help='Pasta privada para respostas por ano')
    args = parser.parse_args()
    args.folder.mkdir(parents=True, exist_ok=True)
    from ipca import indices
    atomic(root/'frontend'/'historico.js', render(summarize(args.folder), indices(refresh=True)))
