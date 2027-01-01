"""Gera recorte de transferências especiais. Passe uma pasta nova para cada coleta."""
from pathlib import Path
from collections import Counter
from decimal import Decimal
import datetime, hashlib, json, sys, urllib.request
from urllib.parse import urlencode

BASE='https://api-publica.transferegov.gestao.gov.br/especiais/'
CNPJ='45780103000150'

def cents(value):
    result=Decimal(str(value))*100
    if result!=int(result):raise ValueError('Valor com fração de centavo')
    return int(result)

def collect(folder):
    folder.mkdir(exist_ok=True,parents=True)
    sources={}
    def fetch(name,key,value):
        pages=[]
        page=1
        while True:
            url=BASE+name+'-especiais?'+urlencode({key:value})
            if page>1:url+='&pagina='+str(page)
            path=folder/(hashlib.sha256(url.encode()).hexdigest()+'.json')
            if not path.exists():
                from modo_coleta import antes_de_baixar
                antes_de_baixar(path)
                with urllib.request.urlopen(url,timeout=25) as response:raw=response.read()
                json.loads(raw)
                path.write_bytes(raw)
            raw=path.read_bytes()
            result=json.loads(raw)
            if result['page_number']!=page or any(str(row[key])!=str(value) for row in result['data']):
                raise ValueError('Filtro divergente em '+name)
            sources[url]=hashlib.sha256(raw).hexdigest()
            for row in result['data']:row['_url']=url
            pages.extend(result['data'])
            if page>=result['total_pages']:break
            if not result['data']:raise ValueError('Página vazia')
            page+=1
        if len(pages)!=result['total_items']:raise ValueError('Paginação incompleta')
        return pages

    city,=fetch('beneficiarios','cnpj_beneficiario',CNPJ)
    if city['uf_beneficiario']!='SP' or city['nome_beneficiario']!='MUNICIPIO DE JUNDIAI':
        raise ValueError('Beneficiário divergente')
    plans=fetch('planos-acao','id_beneficiario',city['id_beneficiario'])
    if len({p['id_plano_acao'] for p in plans})!=len(plans):raise ValueError('Plano repetido')
    accounts=Counter(p['id_agencia_conta'] for p in plans)
    items=[]
    for p in plans:
        pid=p['id_plano_acao']
        def linked(name):return fetch(name,'id_plano_acao',pid)
        amount=cents(p['valor_custeio_plano_acao'])+cents(p['valor_investimento_plano_acao'])
        row=dict(id=pid,year=p['ano_plano_acao'],plan=p['codigo_plano_acao'],amendment=str(p['numero_emenda_parlamentar_plano_acao']),
                 author=p['nome_parlamentar_emenda_plano_acao'],amount=amount,status=p['situacao_plano_acao'],
                 purpose=p['detalhamento_objeto'],goals=[],orders=[],reports=[],credits=[],source=p['_url'])
        for e in linked('executores'):
            for m in fetch('meta','id_executor',e['id_executor']):
                row['goals'].append([m['desc_meta'],m['qt_unidade_meta'],m['un_medida_meta'],m['_url']])
        for emp in linked('empenhos'):
            for doc in fetch('documentos-habeis','id_empenho',emp['id_empenho']):
                for o in fetch('ordens-pagamentos-ordens-bancarias','id_dh',doc['id_dh']):
                    if o['numero_ordem_bancaria']:
                        row['orders'].append([o['numero_ordem_bancaria'],o['data_emissao_ob'],o['descricao_situacao_op'],o['_url']])
        account=p['id_agencia_conta']
        row['shared']=bool(account and accounts[account]>1)
        if account and not row['shared']:
            for entry in fetch('gestao-financeira-lancamentos','id_agencia_conta',account):
                def field(name):return entry[name+'_gestao_financeira']
                if (field('cnpj_ente_solicitante')==CNPJ and field('tipo_operacao')=='C'
                    and field('nome_depositante')=='MINISTERIO DA FAZENDA' and 'TED' in field('descricao')
                    and cents(field('valor'))==amount and any(o[1] and o[1]<=field('data_lancamento') for o in row['orders'])):
                    row['credits'].append([field('data_lancamento'),entry['_url']])
        for report in linked('relatorios-gestao-novos'):
            docs=fetch('relatorios-gestao-documento-liquidacao','id_relatorio_gestao_novo',report['id_relatorio_gestao_novo'])
            def rg(k):return report[k+'_relatorio_gestao_novo']
            row['reports'].append(dict(date=rg('data'),kind=rg('tipo'),status=rg('situacao'),amount=cents(rg('valor_executado')),
                url=report['_url'],docs=[[x['dt_pagamento_relatorio_gestao_dl'],cents(x['vl_pagamento_relatorio_gestao_dl']),x['_url']] for x in docs]))
        items.append(row)
    return dict(city=city['_url'],items=sorted(items,key=lambda r:(r['year'],r['id']),reverse=True),sources=sources,
                date=datetime.datetime.fromtimestamp(min(p.stat().st_mtime for p in folder.glob('*.json'))).strftime('%d/%m/%Y'))

if __name__=='__main__':
    result=collect(Path(sys.argv[1]))
    out=Path(sys.argv[2])
    text=json.dumps(result,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
    out.write_text('const transferenciasPix = '+text+';\n',encoding='utf8')
    print(len(result['items']),len(result['sources']))
