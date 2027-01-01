"""Receitas de transferências da PMJ e indicações do Estado de São Paulo."""
from pathlib import Path
from datetime import datetime
import sqlite3, unicodedata
from contextlib import closing
import json, hashlib, sys, urllib.request, re
from conferir_portal import root, atomic, encode, cents
from emendas_pix import collect, CNPJ

YEARS=(2025,2026)
SP='https://www.transparencia.sp.gov.br/EmendasParlamentares/Buscar'
PMJ='https://web21.cijun.sp.gov.br/PMJ/YC/Receitas/GetReceitasPorClassificacao?ano={}&mes_inicial=1&mes_final=12'

def digest(raw):
    return hashlib.sha256(raw).hexdigest()

def municipal(raw,year):
    rows={}
    for pos,r in enumerate(json.loads(raw),1):
        code=str(r['rubrica_receita'])
        if not code.startswith(('17','24')):continue
        if len(code)!=15 or not code.isdigit() or code in rows:raise ValueError('Rubrica inválida ou repetida '+code)
        rows[code]=dict(code=code,pos=pos,name=r['descricao'],amount=cents(r['arrecadado']),budget=cents(r['orcado']))
    # O portal publicou um subtotal de vigilância com sufixo 018 no lugar de 000.
    # Só o tratamos como subtotal se a rubrica imediatamente inferior confirmar os valores.
    detail=[]
    for code,row in rows.items():
        if code.endswith('000'):continue
        if year==2026 and code=='171350300000018':
            child=rows.get('171350310000000')
            if not child or 'VIGILANCIA EM SAUDE' not in row['name'] or any(child[k]!=row[k] for k in ('amount','budget')):
                raise ValueError('Revisar classificação da vigilância')
            continue
        detail.append(row)
    for prefix in ('17','24'):
        if prefix.ljust(15,'0') not in rows:raise ValueError('Grupo ausente '+prefix)
    for code,parent in rows.items():
        if not code.endswith('0'*11):continue
        prefix=code.rstrip('0')
        children=[x for x in detail if x['code'].startswith(prefix)]
        for field in ('amount','budget'):
            if sum(x[field] for x in children)!=parent[field]:
                raise ValueError(f'{year} {code} {field} não reconciliado')
    return dict(rows=detail,sha256=digest(raw),url=PMJ.format(year),
        totals=[rows[k.ljust(15,'0')] for k in ('17','24')])

def state(cache,year):
    items=[]
    seen=set()
    sources=[]
    page=1
    while True:
        body=dict(tipoConcedidaRealizada='Concedidas',beneficiario='JUNDIA',anoReferencia=str(year),page=page,pageSize=100,totalItens=0)
        path=cache/f'estado-{year}-{page}.json'
        if not path.exists():
            from modo_coleta import antes_de_baixar
            antes_de_baixar(path)
            request=urllib.request.Request(SP,encode(body).encode(),{'Content-Type':'application/json'})
            with urllib.request.urlopen(request,timeout=25) as response:raw=response.read()
            json.loads(raw)
            path.write_bytes(raw)
        raw=path.read_bytes()
        res=json.loads(raw)
        if res['page']!=page:raise ValueError('Página estadual divergente')
        sources.append(dict(body=body,sha256=digest(raw)))
        for idx,x in enumerate(res['items'],1):
            if x['seqID'] in seen or int(x['anoReferencia'])!=year:raise ValueError('Registro estadual divergente')
            seen.add(x['seqID'])
            if re.sub(r'\D','',''+str(x.get('cnpjBeneficiario')))!=CNPJ:continue
            def value(k):return None if x[k] is None else cents(x[k])
            items.append(dict(number=x['numeroEmenda'],author=x['autoria'],purpose=x['objeto'],agency=x['orgaoEntidadeExecutora'],
                stage=x['estagioAtual'],planned=value('valorPrevisto'),paid=value('valorPago'),committed=value('valorEmpenhado'),
                liquidated=value('valorLiquidado'),page=page,pos=idx))
        if page>=res['totalPages']:break
        if not res['items'] or page>100:raise ValueError('Paginação estadual')
        page+=1
    if len(seen)!=res['totalItems']:raise ValueError('Consulta estadual incompleta')
    return dict(rows=items,sources=sources,url=SP)

def reconcile(city,sp):
    for x in sp['rows']:
        if not x['paid'] or not x['number']:continue
        hits=[r for r in city['rows'] if r['code'].startswith(('172','242')) and
              re.search(r'(?<![0-9])'+re.escape(x['number'])+r'(?![0-9])',r['name']) and r['amount']==x['paid']]
        if len(hits)==1 and sum(i['number']==x['number'] for i in sp['rows'])==1:x['code']=hits[0]['code']

def normalized(text):
    return ' '.join(unicodedata.normalize('NFKD',text.upper()).encode('ascii','ignore').decode().strip(' .').split())

def references(database,years):
    # Referência ao programa, nunca imputação de pagamento a uma parcela.
    lookup={}
    for year,obj in years.items():
        for row in obj.get('rows',[]):
            row.pop('refs',None)
            name=normalized(row['name'])
            if len(name)>=8 and not name.endswith('/') and row['amount']>0:
                lookup.setdefault((year,name),[]).append(row)
    for year in years:
        source=lookup.get((year,'TRANSFERENCIAS DO SALARIO EDUCACAO'))
        if source:lookup[year,'QSE-QUOTA SALARIO EDUCACAO']=source
    sql="""SELECT d.url_origem,d.data_publicacao,p.pagina,p.texto,d.hash_arquivo
        FROM documento_paginas_fts f JOIN documento_paginas p ON p.id=f.rowid
        JOIN documentos_brutos d ON d.id=p.documento_id
        WHERE documento_paginas_fts MATCH '"EXTRATO DE EMPENHO" AND "CONVENIO"'
        AND d.fonte='imprensa_oficial' AND d.status_processamento='processado'
        AND d.data_publicacao>='2025-01-01' ORDER BY d.data_publicacao DESC,p.pagina"""
    pattern=re.compile(r'^EMPENHO N[º°] (\d+)/(\d{4}) CONTRATANTE: MUNICÍPIO DE JUNDIAÍ \(PMJ\)\. CONTRATADA: .{1,180}? VALOR TOTAL R\$ ([\d.]+,\d\d) OBJETO: .{1,900}? CONVENIO: (.{1,150}?) (?:PREGÃO|COMPRA DIRETA|DISPENSA|CONCORRÊNCIA|INEXIGIBILIDADE)')
    seen=set()
    with closing(sqlite3.connect(database.resolve().as_uri()+'?mode=ro',uri=True)) as db:
        for url,date,page,text,sha in db.execute(sql):
            if not url.startswith('https://imprensaoficial.jundiai.sp.gov.br/'):continue
            for chunk in ' '.join(text.split()).split('EXTRATO DE EMPENHO')[1:]:
                m=pattern.match(chunk.strip())
                if not m:continue
                num,y,amount,label=m.groups()
                rows=lookup.get((int(y),normalized(label)),[])
                if len(rows)!=1 or (y,num) in seen:continue
                seen.add((y,num))
                rows[0].setdefault('refs',[]).append(dict(number=num+'/'+y,value=amount,label=label,
                    url=url+'#page='+str(page),page=page,date=date[:10],sha256=sha))

def refresh(cache,view,pix=True,database=None):
    folder=cache/'repasses'
    folder.mkdir(exist_ok=True,parents=True)
    path=root/'frontend'/'repasses-dados.js'
    data=json.loads(path.read_text(encoding='utf8').split(' = ',1)[1].strip().rstrip(';')) if path.exists() else {}
    errors=[]
    def update(key,fn):
        try:data[key]=dict(fn(),pending=False)
        except Exception as err:
            data.setdefault(key,{})['pending']=True
            errors.append(key+' '+repr(err))
    for year in YEARS:
        src=cache/f'receitas{year}.json'
        def city():
            result=municipal(src.read_bytes(),year)
            result['date']=datetime.fromtimestamp(src.stat().st_mtime).strftime('%d/%m/%Y')
            return result
        def regional():
            result=state(folder,year)
            result['date']=datetime.fromtimestamp((folder/f'estado-{year}-1.json').stat().st_mtime).strftime('%d/%m/%Y')
            return result
        update('city'+str(year),city)
        update('sp'+str(year),regional)
        c,s=data['city'+str(year)],data['sp'+str(year)]
        for x in s.get('rows',[]):x.pop('code',None)
        if not c['pending'] and not s['pending']:reconcile(c,s)
    if database:
        try:
            references(database,{y:data['city'+str(y)] for y in YEARS})
            data['pressPending']=False
        except Exception as err:
            data['pressPending']=True
            errors.append('Imprensa '+repr(err))
    scripts={}
    if pix:
        try:
            special=collect(folder/'pix')
            if not special['items']:raise ValueError('Transferegov vazio')
            scripts['emendas-dados.js']=('transferenciasPix',special)
            data['pixPending']=False
        except Exception as err:
            data['pixPending']=True
            errors.append('Pix '+repr(err))
    scripts[path.name]=('repassesDados',data)
    html=view.read_text(encoding='utf8')
    for name,(label,values) in scripts.items():
        start='const '+label+' = '
        script=start+encode(values)+';\n'
        if html.count(start)!=1:raise ValueError('Bloco ausente '+label)
        a=html.index(start)
        b=html.index(';\n',a)+2
        html=html[:a]+script+html[b:]
        atomic(root/'frontend'/name,script)
    atomic(view,html)
    atomic(folder/'relatorio.json',encode(dict(data=data,errors=errors)))
    if errors:raise ValueError(str(errors))

if __name__=='__main__':
    refresh(Path(sys.argv[1]),Path(sys.argv[2]),'--sem-pix' not in sys.argv,Path(sys.argv[sys.argv.index('--imprensa')+1]) if '--imprensa' in sys.argv else None)
