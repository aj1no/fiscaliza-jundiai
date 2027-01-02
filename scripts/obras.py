"""Match selected Observatory projects to PMJ contract records without adding repeated totals."""
from datetime import datetime
import json
from html import unescape
from pathlib import Path
import re
import subprocess
import sys
from conferir_portal import cents

URL='https://observatorio.jundiai.sp.gov.br/detalhes_entrega.php?setor=smps'
FILE='observatorio-saude.json'
PROJECTS=[(2095,36,2025,'TAMOIO','Reforma e ampliação da UBS Tamoio'),
          (2356,136,2026,'CENTENÁRIO','Construção da UBS Centenário/Corrupira')]

def collect(folder):
    path=folder/FILE
    if path.exists():return
    from modo_coleta import antes_de_baixar
    antes_de_baixar(path)
    try:
        page=subprocess.check_output(['curl.exe' if sys.platform=='win32' else 'curl','-fsSL',
                                      '--retry','1','--max-time','20',URL]).decode()
    except (subprocess.CalledProcessError,UnicodeError):
        print('::warning::Observatório indisponível, andamento pendente')
        return
    path.write_text(json.dumps(page,ensure_ascii=False),encoding='utf8')

def date(value):
    return datetime.strptime(value,'%d/%m/%Y').strftime('%d/%m/%Y')

def build(folder,links):
    path=folder/FILE
    page=''
    if path.exists():
        links[FILE]=URL
        page=json.loads(path.read_bytes())
    output=[]
    for pid,num,year,keyword,title in PROJECTS:
        rows=json.loads((folder/f'contrato{year}_0.json').read_bytes())['contratos']
        selected=[(i,row) for i,row in enumerate(rows,1) if str(row['numero_contrato'])==str(num)
                  and str(row['ano_contrato'])==str(year) and str(row['tipo_contrato'])=='1'
                  and keyword in row['desc_resu_contrato'].upper()]
        if not selected:raise ValueError('Contrato de obra ausente '+title)
        def unique(field):
            values={row[field] for _,row in selected}
            if len(values)!=1:raise ValueError('Contrato inconsistente '+field)
            return values.pop()
        item=dict(title=title,num=num,year=year,company=unique('nome_fornecedor'),lines=[i for i,_ in selected],
                  amount=cents(unique('valor_atual_contrato')),reserved=cents(unique('valor_empenho')),
                  deadline=date(unique('data_prorrogacao') or unique('data_prev_final')),url=URL+'#'+str(pid))
        entries={}
        for _,row in selected:
            value=cents(row['valor_item_empenho'])
            if not row['numero_empenho'] or value<=0:continue
            key=str(row['numero_empenho'])+'-'+str(row['exercicio_empenho'])
            entry=dict(date=date(row['data_empenho']),value=value)
            if entries.setdefault(key,entry)!=entry:raise ValueError('Empenho duplicado '+key)
        item['entries']=entries
        blocks=page.split(f'id="{pid}"')
        if len(blocks)==2:
            block=blocks[1].split('class="projeto-andamento-midia"',1)[0].split('class="projeto-titulo"',1)[0]
            fields={k:unescape(v.strip()) for k,v in re.findall(r'<label>([^<]+):</label>\s*([^<]*)</p>',block)}
            if fields.get('Contrato')==f'{num}/{year}' and keyword in fields.get('Nome Projeto','').upper():
                percent=fields.get('Realizado','')
                if re.fullmatch(r'\d{1,3}(?:,\d{1,2})?%',percent) and float(percent[:-1].replace(',','.'))<=100 and fields.get('Data Fim'):
                    item.update(progress=percent,end=date(fields['Data Fim']))
        output.append(item)
    return output

def payments(projects, groups):
    from coletar_tce import money
    from validar_cnpj import cnpj
    from cruzar_imprensa import normalize
    output={}
    for project in projects:
        matches=[]
        for key,entry in project['entries'].items():
            rows=groups.get(key,[])
            booked=[row for _,_,row in rows if row['evento']=='Empenhado']
            if not booked:continue
            if len(booked)!=1:raise ValueError('Empenho ambíguo '+key)
            first=booked[0]
            if money(first['vl_despesa'])!=entry['value'] or first['dt_emissao_despesa']!=entry['date']:
                raise ValueError('Empenho divergente '+key)
            def company(row):
                raw=row['id_fornecedor']
                return cnpj(raw.split(' - ')[-1]) if raw.startswith('CNPJ - ') else None
            code=company(first)
            if not code or any(company(row)!=code for _,_,row in rows):
                raise ValueError('CNPJ inconsistente no TCESP '+key)
            paid=[[period,pos,money(row['vl_despesa'])] for period,pos,row in rows if row['evento']=='Valor Pago']
            total=sum(value for _,_,value in paid)
            if total<0 or total>entry['value']:raise ValueError('Revisar pagamentos '+key)
            if paid:
                matches.append(dict(key=key,amount=total,lines=paid,cnpj=code,
                                    different=normalize(first['nm_fornecedor'],'fornecedor')!=normalize(project['company'],'fornecedor')))
        if len({x['cnpj'] for x in matches})>1:raise ValueError('Credores distintos na obra')
        output[str(project['num'])+'/'+str(project['year'])]=matches
    return output
