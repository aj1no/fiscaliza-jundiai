from conferir_portal import atomic,encode,root,mark_attempt
import base64,json, pathlib,sys,subprocess,time,hashlib,datetime,unicodedata,collections
from urllib.parse import urlencode
from pathlib import Path
sapl='https://sapl.jundiai.sp.leg.br/'
city='https://web21.cijun.sp.gov.br/PMJ/YC/'
links={}
def query(cache,name,url):
    file=cache/(name+'.json')
    links[file.name]=url
    if not file.exists():
        from modo_coleta import antes_de_baixar
        antes_de_baixar(file)
        for attempt in range(3):
            try:
                raw=subprocess.check_output(['curl.exe' if sys.platform=='win32' else 'curl','-fsSL','--max-time','40',url])
                json.loads(raw)
                break
            except (subprocess.CalledProcessError,json.JSONDecodeError,UnicodeDecodeError):
                if attempt==2:raise
                time.sleep(2**(attempt+1))
        file.write_bytes(raw)
        time.sleep(.45)
    return json.loads(file.read_bytes())

def municipal(cache,year,kind,page=0):
    contract=kind=='contrato'
    params=dict(ano=year,secretaria=0,tipo='C',tipo_contrato=0,contrato='',codigo_fornecedor='',nome_fornecedor='',objeto='',page=page,per_page=10000) if contract else dict(ano=year,licitacao='',modalidade=0,objeto='',data_inicial='',data_final='',page=page,per_page=100)
    return query(cache,f'{kind}{year}_{page}',city+'Despesas/GetDespesaPor'+('Contrato' if contract else 'Licitacao')+'?'+urlencode(params))

def documents(cache,year):
    d=municipal(cache,year,'licitacao')
    rows=d['licitacoes'][:]
    for page in range(1,(d['total_itens']+99)//100):
        block=municipal(cache,year,'licitacao',page)
        if len(rows)!=page*100 or block['total_itens']!=d['total_itens']:raise ValueError('Página de licitações inconsistente')
        rows.extend(block['licitacoes'])
    c=municipal(cache,year,'contrato')
    if len(rows)!=d['total_itens'] or len(c['contratos'])!=c['total_itens']:
        raise ValueError('Paginação incompleta')
    rev=query(cache,f'receitas{year}',city+f'Receitas/GetReceitasPorClassificacao?ano={year}&mes_inicial=1&mes_final=12')
    paid=query(cache,f'pagos{year}',city+f'Despesas/GetDespesasPorClassificacao?ano={year}&data_inicial=1&data_final=12&tipo=1&page=1')
    return rows,c['contratos'],rev,paid['retorno']


from urllib.parse import parse_qs,urlsplit
from decimal import Decimal
def norm(s):
    return ' '.join(str(s or '').split()).casefold()

def numeric(value):
    if value is None:return None
    return Decimal(str(value))

def signature(t,r,source):
    def field(key,raw):
        return r.get(raw if source else key)
    def param(key,raw):
        if source:return str(r.get(raw) or '')
        return parse_qs(urlsplit(r['url_origem']).query).get(key,[''])[0]
    if t=='licitacao':
        return (str(field('numero_licitacao','licitacao')),norm(r['modalidade']),norm(field('objeto','descricao')))
    if t=='contrato':
        return (str(r['numero_contrato']),str(r.get('numero_empenho') or ''),norm(field('fornecedor','nome_fornecedor')),
                norm(field('secretaria','desc_dotacao')),numeric(r['valor_atual_contrato']),norm(field('objeto','desc_resu_contrato')))
    if t=='receita_classificacao':
        return (param('rubrica','rubrica_receita').replace('sem-rubrica',''),norm(r['descricao']),
                numeric(field('valor_arrecadado','arrecadado')), numeric(field('valor_orcado','orcado')))
    return (norm(field('secretaria','descricao')),numeric(field('valor_pago','pago')),
            numeric(field('valor_empenhado','empenhado')),numeric(field('valor_liquidado','liquidado')))

def document_hash(doc):
    # Mesmo conjunto de campos e representação numérica do navegador.
    fields=[[k,int(v) if isinstance(v,float) and v.is_integer() else v]
            for k,v in sorted(doc.items()) if v is not None]
    return hashlib.sha256(json.dumps(fields,ensure_ascii=False,separators=(',',':')).encode()).hexdigest()

def check_docs(cache,docs,trace=None):
    if len({r['id'] for r in docs})!=len(docs):raise ValueError('Documento duplicado')
    report=[]
    for year in [2025,2026]:
        for t,raw in zip(['licitacao','contrato','receita_classificacao','despesa_secretaria'],documents(cache,year)):
            local=[r for r in docs if r['tipo_documento']==t and r['ano_referencia']==year]
            rows=collections.defaultdict(list)
            for pos,item in enumerate(raw):
                rows[signature(t,item,True)].append(pos)
            missed=[]
            for r in local:
                key=signature(t,r,False)
                if key not in rows:missed.append(r['id'])
                else:
                    positions=rows.pop(key)
                    if trace is None:continue
                    page=positions[0]//100 if t=='licitacao' else 0
                    filename={'licitacao':f'licitacao{year}_{page}','contrato':f'contrato{year}_0',
                              'receita_classificacao':f'receitas{year}','despesa_secretaria':f'pagos{year}'}[t]
                    if t=='licitacao' and positions[-1]//100!=page:raise ValueError('Licitação em páginas distintas')
                    trace[r['id']]=[filename+'.json',[i+1-page*100 for i in positions],document_hash(r)]
            report.append(dict(year=year,kind=t,count=len(local),pending=missed,extra=len(rows),source=len(raw)))
    if sum(r['count'] for r in report)!=len(docs):raise ValueError('Catálogo sem cobertura')
    return report

def preview_docs(html):
    return json.loads(html.split('const snapshot = ',1)[1].split(';\n',1)[0])['/documents/catalogo?apos=0']['itens']

def actuals_only(rows):
    # At rollover PMJ may suppress every forecast and every forecast-only row.
    if not rows or any(numeric(x['orcado'])!=0 or not numeric(x['arrecadado']) for x in rows):
        return False
    totals=[]
    for label in ('TOTAL RECEITA ORÇAMENTÁRIA','TOTAL RECEITA EXTRA - ORÇAMENTÁRIA','TOTAL GERAL DAS RECEITAS'):
        values=[numeric(x['arrecadado']) for x in rows if x['descricao']==label]
        if len(values)!=1:raise ValueError('Total de receitas ausente ou duplicado')
        totals.append(values[0])
    if totals[0]+totals[1]!=totals[2]:raise ValueError('Totais de receitas divergentes')
    return True

def sync_catalog(docs,prior,contracts,receipts,y,cache,changed):
    def stamp(name):
        return datetime.datetime.fromtimestamp((cache/name).stat().st_mtime).astimezone().isoformat()
    kind='receita_classificacao'
    unavailable=actuals_only(receipts)
    income={signature(kind,r,True)[:2]:r for r in receipts}
    if len(income)!=len(receipts):raise ValueError('Rubrica ambígua')
    current={signature('contrato',r,True):r for r in contracts}
    existing=set()
    retired=[]
    for d in prior:
        if d['tipo_documento']==kind:
            key=signature(kind,d,False)
            row=income.pop(key[:2],None)
            if row is None:
                if unavailable and key[2]==0 and key[3] and key[3]>0:
                    retired.append(d)
                    continue
                raise ValueError('Rubrica ausente '+str(key[:2]))
            if key!=signature(kind,row,True):
                changed.append(d.copy())
                d.update(valor_arrecadado=row['arrecadado'],valor_orcado=row['orcado'],data_coleta=stamp(f'receitas{y}.json'))
        elif d['tipo_documento']=='contrato':
            key=signature('contrato',d,False)
            existing.add(key)
            if key in current:continue
            # O portal substitui a ficha sem empenho por uma linha por empenho.
            params=parse_qs(urlsplit(d['url_origem']).query)
            matches=[r for k,r in current.items() if k[0]==key[0] and k[1] and k[3:]==key[3:]
                     and params.get('secretaria')==[str(r['codigo_Secretaria'])]
                     and params.get('tipo_contrato')==[str(r['tipo_contrato'])]]
            if key[1] or not matches or len({norm(r['nome_fornecedor']) for r in matches})!=1:
                raise ValueError('Contrato requer revisão')
            retired.append(d)
    for (code,name),r in income.items():
        if not code.isdigit() or not name or not numeric(r['orcado']) or numeric(r['arrecadado'])!=0:
            raise ValueError('Revisar nova rubrica '+code)
        params=urlencode(dict(ano=y,mes_inicial=1,mes_final=12,rubrica=code,granularidade='anual',descricao=r['descricao']))
        docs.append(dict(id=max(x['id'] for x in docs)+1,fonte='portal_transparencia',tipo_documento=kind,
            titulo=f"Receita {y} - {r['descricao']}",ano_referencia=y,data_publicacao=None,
            data_coleta=stamp(f'receitas{y}.json'),status_processamento='processado',
            url_origem=city+'Receitas/ClassificacaoOrcamentaria?'+params,descricao=r['descricao'],
            valor_orcado=r['orcado'],valor_arrecadado=r['arrecadado']))
    for key,r in current.items():
        if key in existing:continue
        n=r['numero_contrato']
        if int(r['ano_contrato'])!=y or not n or not all(key[2:4]) or not key[-1]:
            raise ValueError('Contrato incompleto')
        params=urlencode(dict(tipo='C',ano=y,secretaria=r['codigo_Secretaria'],contrato=n,
            tipo_contrato=r['tipo_contrato'],empenho=r['numero_empenho'] or ''))
        docs.append(dict(id=max(x['id'] for x in docs)+1,fonte='portal_transparencia',tipo_documento='contrato',
            titulo=f"Contrato {n}/{y} - {r['nome_fornecedor']} - {r['desc_resu_contrato']}",ano_referencia=y,
            data_publicacao=None,data_coleta=stamp(f'contrato{y}_0.json'),status_processamento='processado',
            url_origem=city+'Despesas/Contrato?'+params,objeto=r['desc_resu_contrato'],fornecedor=r['nome_fornecedor'],
            secretaria=r['desc_dotacao'],numero_contrato=n,numero_empenho=r['numero_empenho'],valor_atual_contrato=r['valor_atual_contrato']))
    for d in retired:
        changed.append(d)
        docs.remove(d)

def refresh(html,cache):
    start=html.index('const snapshot = ')+len('const snapshot = ')
    end=html.index(';\n',start)
    payload=json.loads(html[start:end])
    docs=payload['/documents/catalogo?apos=0']['itens']
    changed=[]
    for y in (2025,2026):
        bids,contracts,receipts,paid=documents(cache,y)
        reference=payload[f'/analytics/gold/financeiro?ano={y}&include_legacy_fallback=false']['secretarias']
        by_name={norm(x['secretaria']):x for x in reference}
        names={norm(x['descricao']):x for x in paid}
        if names.keys()!=by_name.keys():raise ValueError('Secretarias incompatíveis')
        prior=[d for d in docs if d['ano_referencia']==y]
        sync_catalog(docs,prior,contracts,receipts,y,cache,changed)
        for d in prior:
            if d['tipo_documento']!='despesa_secretaria':continue
            key=norm(d['secretaria'])
            raw=names[key]
            if signature('despesa_secretaria',d,False)==signature('despesa_secretaria',raw,True):continue
            changed.append(d.copy())
            for k in ('pago','liquidado','empenhado'):
                if raw[k]!=by_name[key]['valor_'+k+'_coletado']:raise ValueError('Divergência financeira')
                d['valor_'+k]=raw[k]
            d['data_coleta']=datetime.datetime.fromtimestamp((cache/f'pagos{y}.json').stat().st_mtime).astimezone().isoformat()
        old={(r['numero_licitacao'],r['modalidade']) for r in prior if r['tipo_documento']=='licitacao'}
        if not old.issubset({(r['licitacao'],r['modalidade']) for r in bids}):raise ValueError('Licitação ausente')
        for r in bids:
            n,m=r['licitacao'],r['modalidade']
            if (n,m) in old:continue
            if int(r['exercicio'])!=y or not m or not r['descricao']:raise ValueError('Licitação incompleta')
            when=max(f.stat().st_mtime for f in cache.glob(f'licitacao{y}_*.json'))
            params=urlencode(dict(ano=y,licitacao=n,modalidade=r['codigo_modalidade'],objeto='',data_inicial='',data_final=''))
            docs.append(dict(id=max(x['id']for x in docs)+1,fonte='portal_transparencia',tipo_documento='licitacao',
                titulo=f"Licitação {n}/{y} - {m} - {r['descricao']}",ano_referencia=y,data_publicacao=None,
                data_coleta=datetime.datetime.fromtimestamp(when).astimezone().isoformat(),status_processamento='processado',
                url_origem=city+'Despesas/Licitacao?'+params,objeto=r['descricao'],modalidade=m,numero_licitacao=n))
    if any(x['pending'] or x['extra'] for x in check_docs(cache,docs)):
        raise ValueError('Catálogo requer revisão')
    (cache/'anteriores.json').write_text(json.dumps(changed,ensure_ascii=False),encoding='utf8')
    payload['/documents/catalogo?apos=0']['previa']=datetime.datetime.now().strftime('%d/%m/%Y')
    return html[:start]+encode(payload)+html[end:]

def members(cache,start='2025-01-01',end='2026-12-24'):
    people=query(cache,'vereadores',sapl+'@@vereadores')['items']
    for p in people:
        i=int(p['id'])
        detail=query(cache,f'v{i}',sapl+f'@@vereadores/{i}')
        a=int(detail['cod_autor'])
        for mode,types,paper in [('bills',[1,5],'primeiro'),('co',[1,5],'coautor'),('requests',[8,3,9],'primeiro')]:
            rows=[]
            page=1
            while True:
                params={'dat_inicio':start,'dat_fim':end,'hdn_cod_autor':a,'lst_tip_materia':types,
                        ('chk_primeiro_autor' if paper=='primeiro' else 'chk_coautor'):1,'incluir_detalhe':1,'itens_por_pagina':100,'pagina':page}
                result=query(cache,f'{mode}{i}_{page}',sapl+'@@materia_autor_relatorio_json?'+urlencode(params,doseq=True))
                filters=result['filtros']
                if not result['ok'] or filters['papel_autoria']!=paper or int(filters['cod_autor'])!=a:
                    raise ValueError('Filtros distintos')
                block=result['detalhe_paginado']
                if (block['pagina']!=page or int(block['cod_autor'])!=a or
                    any(filters[k]!=params[k] for k in ('dat_inicio','dat_fim')) or
                    sorted(filters['tipos_materia'])!=sorted(types)):raise ValueError('Página ou período de autoria')
                for position,row in enumerate(block['materias'],1):
                    row['_row']=position
                    row['_source']=f'{mode}{i}_{page}.json'
                rows.extend(block['materias'])
                if len(rows)>=block['total_materias']:break
                if not block['materias'] or page>=100:raise ValueError('Página incompleta')
                page+=1
            if len(rows)!=block['total_materias']:raise ValueError('Relatório incompleto')
            yield i,mode,detail,rows

def sessions(cache,years=(2025,2026)):
    for year in years:
        calendar=query(cache,f'ord{year}',sapl+f'@@calendario_sessao?op=list&ano_sessao_sel={year}&tip_sessao_sel=1&step=100')
        if len(calendar['items'])!=calendar['pagination']['total']:raise ValueError('Calendário parcial')
        for session in calendar['items']:
            sid=int(session['cod_sessao_plen'])
            row=query(cache,f'agenda{sid}',sapl+f'@@agenda_sessao?cod_sessao_plen={sid}')
            if int(row['cod_sessao_plen'])!=sid:raise ValueError('Agenda de outra sessão')
            yield row

def votes(cache,years=(2025,2026)):
    seen=set()
    for year in years:
        page=1
        count=0
        while True:
            v=query(cache,f'vote{year}_{page}',sapl+f'@@votacao_nominal_materias_relatorio_json?ano={year}&pagina={page}&itens_por_pagina=100')
            if v['pagina']!=page or not v['ok']:raise ValueError('Votação incompleta')
            if page==1:total=v['total_itens']
            if total!=v['total_itens'] or int(v['ano'])!=year:raise ValueError('Relatório de votos inconsistente')
            for position,item in enumerate(v['itens'],1):
                if item['cod_votacao'] in seen:raise ValueError('Votação duplicada')
                seen.add(item['cod_votacao'])
                count+=1
                yield dict(item,_row=position,_source=f'vote{year}_{page}.json')
            if page>=v['total_paginas']:break
            page+=1
        if count!=total:raise ValueError('Total de votações')


def plain(s):
    return unicodedata.normalize('NFKD',norm(s)).encode('ascii','ignore').decode()

def check_link(url,bill):
    code=base64.b64encode(str(bill).encode()).decode()
    if url.rstrip('=')!=sapl+'consultas/materia/materia_mostrar_proc?cod_materia='+code.rstrip('='):
        raise ValueError('Ficha incompatível '+str(bill))

def vote_trace(v,record):
    check_link(v['href'],record['bill'])
    if not record['text'].startswith('Consulte o texto na ficha') and norm(record['text'])!=norm(v['ementa']):
        raise ValueError('Ementa da votação')
    unknown=record['marks'].count('5')
    missing=unknown>0
    remainder=0
    for k,field in enumerate(('sim','nao','abstencao')):
        count=record['marks'].count(str(k))
        remainder+=int(v[field])-count
        if count>int(v[field]) or remainder>unknown:raise ValueError('Placar incompatível')
    return [v['_source'],v['_row'],missing]

def check_members(cache,frontend,proofs=None,trace=None,html=None):
    if trace is None:trace={}
    for k in ('bills','co','requests','sessions','votes'):trace[k]={}
    people=json.loads((frontend/'mandatos.js').read_text(encoding='utf8').split('const councilMembers = ')[1].strip().rstrip(';'))
    act=json.loads((frontend/'atividade.js').read_text(encoding='utf8').split('const councilActivity = ')[1].strip().rstrip(';'))
    if html is not None:
        for label,data in [('councilMembers',people),('councilActivity',act)]:
            if json.loads(html.split('const '+label+' = ',1)[1].split(';\n',1)[0])!=data:
                raise ValueError('Prévia desatualizada '+label)
    names={plain(p['full']):p['id'] for p in people}
    ids=act['ids']
    if len(names)!=19 or sorted(names.values())!=ids:raise ValueError('Identidades dos vereadores')
    checked=collections.Counter()
    seen=set()
    for i,mode,profile,records in members(cache):
        p=next(p for p in people if p['id']==i)
        if mode=='bills':
            if int(profile['id'])!=i or names[plain(profile['title'])]!=i or int(next(m for m in profile['mandatos'] if int(m['id'])==19)['votos'])!=p['votes']:
                raise ValueError('Dados do mandato')
            if i in seen:raise ValueError('Mandato duplicado')
            seen.add(i)
        baseline=p[mode] if mode!='requests' else [r for r in act['requests'] if r['owner']==i]
        rows={int(r['cod_materia']):r for r in records}
        if len(rows)!=len(records) or len(rows)!=len(baseline) or rows.keys()!={b['id'] for b in baseline}:raise ValueError(f'Autoria {i} {mode}')
        for b in baseline:
            r=rows[b['id']]
            if b['ref']!=f"{r['sgl_tipo_materia']} {r['num_ident_basica']}/{r['ano_ident_basica']}":raise ValueError('Número da matéria')
            check_link(r['href_materia'],b['id'])
            if mode=='requests' and b['type']!=r['sgl_tipo_materia']:raise ValueError('Tipo de pedido')
            trace[mode][f"{i}:{b['id']}"]=[r['_source'],r['_row']]
            txt=b['text'] if mode=='requests' else act['abstracts'][str(b['id'])]
            if not txt.startswith('Consulte o texto na ficha') and norm(txt)!=norm(r['txt_ementa']):raise ValueError('Ementa '+str(b['id']))
        if mode=='bills' and proofs is not None:
            for r in records:
                key=str(r['cod_materia'])
                url=r['href_materia']
                if not url.startswith(sapl+'consultas/materia/materia_mostrar_proc?cod_materia='):
                    raise ValueError('Ficha da Câmara '+key)
                if not act['abstracts'][key].startswith('Consulte o texto na ficha'):
                    proofs[key]=dict(url=url,file=r['_source'])
        checked[mode]+=len(rows)
    if sorted(seen)!=ids:raise ValueError('Mandatos ausentes')
    checked['members']=len(seen)
    official={}
    for row in sessions(cache):
        s=row['sessao']
        marks={int(p['cod_parlamentar']):str(i) for i,k in enumerate(['presentes','ausencias_justificadas','faltas']) for p in row['presenca_abertura'][k]}
        sid=int(row['cod_sessao_plen'])
        if sid in official or sum(len(row['presenca_abertura'][k]) for k in ('presentes','ausencias_justificadas','faltas'))!=len(ids):
            raise ValueError('Chamada duplicada')
        trace['sessions'][sid]=[f'agenda{sid}.json',None]
        if sorted(marks)!=ids:raise ValueError('Chamada incompleta')
        official[int(row['cod_sessao_plen'])]=(s['dat_inicio_sessao'],s['num_sessao_plen'],''.join(marks[k] for k in ids))
    if len(official)!=len(act["sessions"]) or official!={int(s['id']):(s['date'],s['num'],s['marks']) for s in act['sessions']}:raise ValueError('Chamada de abertura')
    checked['sessions']=len(official)
    labels=['sim','nao','abstencao','ausente','na presidencia','nao informado']
    local={v['id']:v for v in act['votes']}
    if len(local)!=len(act['votes']):raise ValueError('Votação local duplicada')
    for v in votes(cache):
        if not v['votos']:
            checked['unnamed']+=1
            continue
        marks={names[plain(t['nom_parlamentar'])]:str(labels.index(plain(t['voto']))) for t in v['votos']}
        record=local.pop(v['cod_votacao'])
        if len(v['votos'])!=len(ids) or ''.join(marks[i] for i in ids)!=record['marks'] or any(record[k]!=v[f] for k,f in [('date','data'),('ref','identificacao'),('subject','objeto'),('turn','turno'),('result','resultado')]):
            raise ValueError('Votação nominal')
        entry=vote_trace(v,record)
        trace['votes'][record['id']]=entry
        if entry[2]:checked['unreported' if set(record['marks'])=={'5'} else 'partial']+=1
        checked['votes']+=1
    if local:raise ValueError('Votações ausentes')
    return checked

def reuse_portal(folder, view):
    """Usa os mesmos quatro retornos financeiros no catálogo da rodada diária."""
    from evidencias import unpack
    import os
    base=folder.parent.parent/'evidencias'
    batches=[p for p in base.glob('????????-??????-??????') if p.is_dir()]
    if not batches:
        return  # Instalações que executam apenas o catálogo.
    batch=max(batches)
    index=json.loads((batch/'evidencias.json').read_bytes())
    reference=json.JSONDecoder().raw_decode(view.read_text(encoding='utf8').split('const portalCheck = ',1)[1])[0]
    folder.mkdir(parents=True,exist_ok=True)
    for year in (2025,2026):
        for mode,prefix in [('paid','pagos'),('revenue','receitas')]:
            digest,stamp=index[f'PMJ{year}{mode}.json']
            if not -300 <= time.time()-stamp/1e9 <= 3600 or digest!=reference['PMJ'+str(year)][mode]['sha256']:
                raise ValueError('Repetir a conferência financeira antes do catálogo')
            path=folder/f'{prefix}{year}.json'
            path.write_bytes(unpack(batch,digest))
            os.utime(path,ns=(stamp,stamp))


def run_checks(cache,view):
    links.clear()
    frontend=root/'frontend'
    cache.mkdir(parents=True,exist_ok=True)
    html=view.read_text(encoding='utf8')
    report={'time':datetime.datetime.now().astimezone().isoformat(timespec='seconds')}
    errors=[]
    try:
        docs=preview_docs(html)
        initial=check_docs(cache,docs)
        if any(row['pending'] or row['extra'] for row in initial):
            html=refresh(html,cache)
            before={x['id']:x for x in docs}
            after={x['id']:x for x in preview_docs(html)}
            report['updated']=sum(before[i]!=after[i] for i in before.keys() & after.keys())
            report['added']=len(after.keys()-before.keys())
            report['removed']=len(before.keys()-after.keys())
        report['semPrevisao']=[y for y in (2025,2026) if actuals_only(json.loads((cache/f'receitas{y}.json').read_bytes()))]
        docs_trace={}
        report['documents']=check_docs(cache,preview_docs(html),docs_trace)
        if any(r['pending'] or r['extra'] for r in report['documents']):raise ValueError('Documentos divergentes')
        report['docTrace']=docs_trace
        import obras
        obras.collect(cache)
        report['obras']=obras.build(cache,links)
        html=html.replace('Os 7.248 documentos mantêm o registro de 23/12/2026.', 'Cada documento tem a data da sua coleta.')
    except Exception as exc:
        report['documents']=None
        errors.append('Documentos: '+repr(exc))
    try:
        proofs={}
        traces={}
        report['legislature']=check_members(cache,frontend,proofs,traces,html)
        report['memberTrace']=traces
        report['projects']=proofs
    except Exception as exc:
        report['legislature']=None
        errors.append('Câmara: '+repr(exc))
    from conferir_mandato import check
    try:
        report['mandate']=check(cache,frontend,plain,errors)
    except Exception as exc:
        errors.append('Mandatos: '+repr(exc))
        report['mandate']=None
    report['time']=datetime.datetime.now().astimezone().isoformat(timespec='seconds')
    if (cache/'camara-local.txt').exists():
        report['localChecked']=(cache/'camara-local.txt').read_text().strip()
        report['mandate']['time']=report['localChecked']
    if (cache/'camara-anterior.txt').exists():
        report['parliamentChecked']=(cache/'camara-anterior.txt').read_text().strip()
        report['mandate']['time']=report['parliamentChecked']
    report['files']={p.name:dict(url=links[p.name],collected=datetime.datetime.fromtimestamp(p.stat().st_mtime).astimezone().isoformat(timespec='seconds'),sha256=hashlib.sha256(p.read_bytes()).hexdigest()) for p in cache.glob('*.json') if p.name in links}
    dest=frontend/'registros.js'
    runs=[]
    if dest.exists():
        runs=json.loads(dest.read_text(encoding='utf8').split('const recordRuns = ')[1].split(';\n')[0])
    runs.append(dict(time=report['time'],parliamentChecked=report.get('parliamentChecked'),ok=not errors,updated=report.get('updated',0),added=report.get('added',0),removed=report.get('removed',0)))
    script='const recordAudit = '+encode(report)+';\nconst recordRuns = '+encode(runs[-90:])+';\n'
    anchor='<script>const recordAudit = '
    if anchor in html:
        a=html.index(anchor)
        html=html[:a]+'<script>'+script+html[html.index('</script>',a):]
    else:
        html=html.replace('<script>const portalCheck = ','<script>'+script+'</script>\n<script>const portalCheck = ',1)
    if anchor not in html:raise ValueError('Prévia incompatível')
    atomic(cache/'relatorio.json',encode(dict(report,errors=errors)))
    atomic(dest,script)
    atomic(view,html)
    print(encode(runs[-1]))
    if errors:raise RuntimeError(str(errors))

if __name__=='__main__':
    cache=Path(sys.argv[1])
    if '--daily' in sys.argv:
        cache=cache/datetime.datetime.now().strftime('%Y%m%d-%H%M%S-%f')
    view=Path(sys.argv[2])
    if '--daily' in sys.argv:
        mark_attempt(root/'frontend',view,'records',True)
        reuse_portal(cache,view)
        from camara_nuvem import restore_if_unavailable
        restore_if_unavailable(cache,view)
    try:
        run_checks(cache,view)
    finally:
        if '--imprensa' in sys.argv:
            from cruzar_imprensa import build
            database=Path(sys.argv[sys.argv.index('--imprensa')+1])
            try:
                build(database,cache/'imprensa',frontend=True,preview=view)
                from acervo import refresh as refresh_archive
                refresh_archive(database, view)
                from fila_equivalencias import build_queue
                review = Path(sys.argv[1]).parent/'imprensa'/'revisao' if '--daily' in sys.argv else cache/'revisao'
                build_queue(database, review)
            except Exception as exc:
                cache.mkdir(parents=True,exist_ok=True)
                atomic(cache/'erro-imprensa.txt',repr(exc))
                raise
        if '--daily' in sys.argv:
            update_errors=[]
            try:
                from repasses import refresh as refresh_transfers
                refresh_transfers(cache,view,database=database if '--imprensa' in sys.argv else None)
            except Exception as exc:
                cache.mkdir(parents=True,exist_ok=True)
                atomic(cache/'erro-repasses.txt',repr(exc))
                update_errors.append(exc)
            try:
                from coletar_dae import refresh
                refresh(view)
            except Exception as exc:
                cache.mkdir(parents=True,exist_ok=True)
                atomic(cache/'erro-dae.txt',repr(exc))
                update_errors.append(exc)
            if '--imprensa' in sys.argv:
                try:
                    from coletar_entidades import refresh_entities
                    refresh_entities(database,view)
                except Exception as exc:
                    cache.mkdir(parents=True,exist_ok=True)
                    atomic(cache/'erro-entidades.txt',repr(exc))
                    update_errors.append(exc)
            try:
                from pagamentos_tce import refresh as refresh_payments
                refresh_payments(view)
            except Exception as exc:
                cache.mkdir(parents=True,exist_ok=True)
                atomic(cache/'erro-pagamentos.txt',repr(exc))
                update_errors.append(exc)
            if update_errors:
                raise RuntimeError('Falha ao atualizar entidades', update_errors)
    if '--daily' in sys.argv:
        from evidencias import archive
        archive(cache)
        mark_attempt(root/'frontend',view,'records',False)
