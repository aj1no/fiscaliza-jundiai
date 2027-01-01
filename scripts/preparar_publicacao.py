"""Gera a distribuição estática a partir do frontend e da coleta local."""
import argparse, base64, hashlib, json, re, zipfile
from datetime import datetime, timedelta
from pathlib import Path
from conferir_portal import atomic, cents, encode, root
from conferir_registros import document_hash

FRONT=root/'frontend'
PDF='plano-governo-2025-2028.pdf'

def check(ok,message):
    if not ok:raise ValueError(message)

def load(text,name):
    anchor='const '+name+' = '
    check(text.count(anchor)==1,'Bloco ausente ou repetido '+name)
    return json.loads(text.split(anchor,1)[1].split(';\n',1)[0])

def asset(name):
    path=(FRONT/name).resolve()
    check(path.is_relative_to(FRONT.resolve()),'Caminho de recurso inválido')
    mime={'.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.woff2':'font/woff2'}[path.suffix]
    return 'data:'+mime+';base64,'+base64.b64encode(path.read_bytes()).decode()

CARDUME = ('vereadores/cardume-patricia.jpg', 'vereadores/cardume-carol.jpg')

def build(snapshot):
    html=(FRONT/'index.html').read_text(encoding='utf8')
    def style(match):
        css=(FRONT/match[1]).read_text(encoding='utf8')
        css=re.sub(r'url\((marca/[\w.-]+)\)',lambda m:'url('+asset(m[1])+')',css)
        return '<style>'+css+'</style>'
    def script(match):
        name=match[1]
        js=(FRONT/name).read_text(encoding='utf8')
        if name=='emendas.js':
            js=js.replace("script.src='historico.js';","script.src=location.protocol==='file:'?'Fiscaliza-Niagara/frontend/historico.js':'historico.js';")
        if name=='app.js':
            js="const API_URL = '';\nconst snapshot = "+encode(snapshot)+""";
async function snapshotResponse(url) {
    if(!Object.hasOwn(snapshot,url))return {ok:false,status:404};
    return {ok:true,json:async()=>snapshot[url]};
}
"""+js.split('\n',1)[1]
            js=js.replace('await fetch(url,','await snapshotResponse(url,').replace('const cached = targetYear < 2025 ? null : readCamaraSummaryCache(targetYear);','const cached = null;').replace('if (!summary.archive) { writeCamaraSummaryCache(targetYear, summary); }','')
            check('await fetch(' not in js,'Prévia depende do servidor')
        if name=='vereadores.js':
            js=js.replace("script.src='legislaturas.js';","script.src=location.protocol==='file:'?'Fiscaliza-Niagara/frontend/legislaturas.js':'legislaturas.js';")
            js=js.replace("new URL('legislaturas/', document.baseURI)", "new URL(location.protocol==='file:'?'Fiscaliza-Niagara/frontend/legislaturas/':'legislaturas/', document.baseURI)")
            people=load((FRONT/'mandatos.js').read_text(encoding='utf8'),'councilMembers')
            for path in CARDUME:
                js=js.replace(path,asset(path))
            images={str(p['id']):asset('vereadores/'+str(int(p['id']))+'.png') for p in people}
            js='const memberImages = '+encode(images)+';\n'+js.replace('vereadores/$'+'{p.id}.png','$'+'{memberImages[p.id]}')
        check('</script' not in js.lower(),'Fechamento de script em '+name)
        return '<script>'+js+'</script>'
    html=re.sub(r'<link rel="stylesheet" href="([\w.-]+\.css)(?:\?[^"]*)?">',style,html)
    html=re.sub(r'<script src="([\w.-]+\.js)(?:\?[^"]*)?"></script>',script,html)
    html=re.sub(r'"(marca/[\w.-]+\.svg)(?:\?[^"]*)?"',lambda m:'"'+asset(m[1])+'"',html)
    return html.replace('href="./" class="brand"','href="#" class="brand"')

def finance(payload,source,council):
    paid=source['paid']
    detail=source['actions'] if council else paid
    reference={x['label']:x for x in detail['rows']}
    check(len(reference)==len(detail['rows']),'Linha de referência duplicada')
    total=payload['despesa' if council else 'despesas']
    income=payload['receita' if council else 'receitas']
    for field in ('valor_arrecadado_coletado','total_arrecadado'):
        if field in income or field=='valor_arrecadado_coletado':
            check(cents(income[field])==source['revenue']['value'],'Receita divergente')
    if council:
        check(len(paid['rows'])==1 and sum(r['budget'] for r in detail['rows'])==paid['rows'][0]['budget'],
              'Dotação das ações divergente')
    if council:check(cents(total['dotacao'])==paid['rows'][0]['budget'],'Dotação divergente')
    lines=payload['acoes' if council else 'secretarias']
    fields={'paid':'pago','booked':'empenhado','checked':'liquidado'}
    for key,pt in fields.items():
        col='total_'+pt if council else 'valor_'+pt+'_coletado'
        expected=sum(r[key] for r in paid['rows'])
        check(expected==cents(total[col])==sum(cents(r[col]) for r in lines),'Total divergente '+pt)
        if key=='paid':check(expected==paid['value']==detail['value'],'Pagamento divergente')
    for item in lines:
        label=item['descricao' if council else 'secretaria']
        ref=reference.pop(label,None)
        check(ref is not None,'Linha sem referência '+label)
        if council:check(cents(item['dotacao'])==ref['budget'],'Dotação divergente em '+label)
        for key,pt in fields.items():
            col='total_'+pt if council else 'valor_'+pt+'_coletado'
            check(cents(item[col])==ref[key],'Diferença em '+label)
    check(not reference,'Linha ausente no painel')

def recent(date,now):
    t=datetime.strptime(date,'%d/%m/%Y').replace(tzinfo=now.tzinfo) if '/' in date else datetime.fromisoformat(date)
    check(t.tzinfo and -timedelta(minutes=5)<=now-t<=timedelta(hours=48),'Consulta fora da janela de 48 h · '+date)

def audit(html,now):
    check(not load(html,'pendingCollections'),'Última coleta em andamento ou interrompida')
    snap=load(html,'snapshot')
    portal=load(html,'portalCheck')
    history=load(html,'portalRuns')[-1]
    run=load(html,'recordRuns')[-1]
    check(history['status']=='ok' and run['ok'],'Última conferência com pendências')
    for t in (history['time'],run['time']):recent(t,now)
    covered=set()
    for route,payload in snap.items():
        if 'financeiro?' not in route:continue
        council='/camara/' in route
        key=('camara' if council else 'PMJ')+str(payload['ano'])
        check(key not in covered and 'ano='+key[-4:] in route,'Exercício divergente')
        covered.add(key)
        for src in portal[key].values():recent(src['time'],now)
        finance(payload,portal[key],council)
    check(covered==set(portal) and {'camara2025','camara2026','PMJ2025','PMJ2026'}<=covered,'Cobertura financeira incompleta')
    for org,section in [('PMJ','gold'),('camara','camara')]:
        years=sorted(int(k[-4:]) for k in covered if k.startswith(org))
        index=snap['/analytics/'+section+'/anos-disponiveis']
        check(min(years)==2025 and max(years)<=now.year and sorted(index['anos'])==years and
              index['ano_padrao']==max(years),'Seletor de anos inválido')
    records=load(html,'recordAudit')
    check(records['time']==run['time'] and records.get('legislature') and records.get('documents'),'Verificação incompleta')
    from acervo import validate
    archive=validate(load(html,'archiveDocs'))
    docs=snap['/documents/catalogo?apos=0']['itens']
    check(len(docs)==len(records['docTrace'])==len({x['id'] for x in docs}) and docs,'Catálogo incompleto')
    for doc in docs:
        file,positions,fingerprint=records['docTrace'][str(doc['id'])]
        check(doc['url_origem'].startswith('https://web21.cijun.sp.gov.br/PMJ/') and
              file in records['files'] and positions and fingerprint==document_hash(doc),'Documento divergente '+str(doc['id']))
    act=load(html,'councilActivity')
    people=load(html,'councilMembers')
    check(sorted(p['id'] for p in people)==act['ids'] and len(people)==records['legislature']['members'],'Mandatos divergentes')
    check(set(records['memberTrace'])=={'votes','requests','sessions','bills','co'},'Conferências ausentes')
    check(len(act['votes'])==len({v['id'] for v in act['votes']}),'Votação duplicada')
    for item in act['votes']+act['sessions']:
        check(len(item['marks'])==len(people),'Lista nominal incompleta')
    for kind,traces in records['memberTrace'].items():
        if kind in ('co','bills'):ids=[f"{p['id']}:{r['id']}" for p in people for r in p[kind]]
        elif kind=='requests':ids=[f"{r['owner']}:{r['id']}" for r in act[kind]]
        else:ids=[str(r['id']) for r in act[kind]]
        check(set(ids)==set(traces) and len(ids)==len(traces)==records['legislature'][kind],'Cobertura divergente '+kind)
        check(all(t[0] in records['files'] for t in traces.values()),'Arquivo ausente '+kind)
    transfers=load(html,'repassesDados')
    pix=load(html,'transferenciasPix')
    recent(pix['date'],now)
    check(not transfers.get('pixPending') and not transfers.get('pressPending') and pix['items'],'Repasses pendentes')
    for year in ['2025','2026']:
        for source in ['city','sp']:
            entry=transfers[source+year]
            recent(entry['date'],now)
            check(not entry['pending'] and entry['rows'],'Repasses incompletos')
        city=transfers['city'+year]
        check(len(city['totals'])==2,'Totais ausentes')
        for total in city['totals']:
            for k in ['amount','budget']:
                check(total[k]==sum(r[k] for r in city['rows'] if r['code'][:2]==total['code'][:2]),'Transferências divergentes')
    check(hashlib.sha256((FRONT/PDF).read_bytes()).hexdigest()==load(html,'planosDados')['plano']['sha256'],'PDF divergente')
    check(not re.search(r'(?i)(?:\b(?:admin_token|gemini_api_key|authorization)\b\s*[:=]|[a-z]:[\\]+Users[\\]+|https?://(?:localhost|127\.0\.0\.1)|\b\d{3}\.\d{3}\.\d{3}-\d\d\b)',html),'Revisar conteúdo privado ou referência local')
    check('data-tab="documentos"' not in html and 'data-tab="gestao"' in html,'Navegação desatualizada')
    check(html.count('id="footer-sources"')==1 and '<script src=' not in html,'Estrutura inesperada')
    return dict(documentos=len(docs)+sum(archive.values()),portal=len(docs),acervo=archive,mandatos=len(people),contas=sorted(covered),exerciciosPendentes=history.get('pendingYears',{}),comparacoes=sorted(history.get('periods',{})),financeiro=history['time'],registros=run['time'],ultimaConsultaParlamentar=records.get('parliamentChecked') or records.get('localChecked') or run['time'],camaraPendente=bool(records.get('parliamentChecked')))

def protect(html,extra=None):
    hashes=["'sha256-"+base64.b64encode(hashlib.sha256(s.encode()).digest()).decode()+"'" for s in re.findall(r'<script>(.*?)</script>',html,re.S)]
    check(hashes,'Scripts ausentes')
    if extra:hashes.extend("'"+item+"'" for item in ([extra] if isinstance(extra,str) else extra))
    policy="default-src 'none'; base-uri 'none'; form-action 'none'; object-src 'none'; connect-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src "+' '.join(hashes)
    if extra:
        policy=policy.replace("img-src data:", "img-src data: 'self'")
        policy=policy.replace("connect-src 'none'", "connect-src https://cloudflareinsights.com/cdn-cgi/rum")
        policy+=" https://static.cloudflareinsights.com/beacon.min.js"
        # Identificador público de medição. Somente o pacote web carrega o módulo.
        beacon="""<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon='{"token":"9edc2238613840e8a5564cf5edd45514","spa":false}'></script>"""
        check(html.count('</body>')==1 and 'data-cf-beacon' not in html,'Instalação de métricas duplicada')
        html=html.replace('</body>',beacon+'\n</body>')
    return html.replace('<meta charset="UTF-8">','<meta charset="UTF-8">\n    <meta http-equiv="Content-Security-Policy" content="'+policy+'">',1)

def package(view,out,rebuild=False,web=False,database=None):
    original=view.read_text(encoding='utf8')
    check(out.suffix.lower()=='.zip' and out.resolve()!=view.resolve(),'Destino deve ser um novo pacote ZIP')
    html=build(load(original,'snapshot'))
    now=datetime.now().astimezone()
    summary=audit(html,now)
    # Somente o pacote fechado recebe hashes CSP. As rotinas diárias alteram a prévia.
    from historico import validate, render
    from ipca import indices
    history=(FRONT/'historico.js').read_bytes()
    script=history.decode('utf8')
    years=load(script.replace('\r\n','\n'),'historicYears')
    validate(years)
    from verificar_fontes import verify
    check(database is not None,'Informe --database com o banco de coleta')
    summary['evidencias']=verify(database,html,load,years)
    expected=render(years,indices())
    check(script.replace('\r\n','\n')==expected,'Histórico ou IPCA divergente')
    if rebuild:
        try:
            prices=indices(refresh=True)
        except OSError as exc:
            print('IBGE indisponível, usando IPCA arquivado:', exc)
        else:
            script=render(years,prices)
            atomic(FRONT/'historico.js',script)
            history=(FRONT/'historico.js').read_bytes()
    summary['ipca']=load(script.replace('\r\n','\n'),'historicPrices')['sha256']
    digest='sha256-'+base64.b64encode(hashlib.sha256(history).digest()).decode()
    html_public=html.replace("location.protocol==='file:'?'Fiscaliza-Niagara/frontend/plano-governo-2025-2028.pdf':'plano-governo-2025-2028.pdf'",repr(PDF))
    marker='const packagedReview = null;'
    check(html_public.count(marker)==1,'Referência de publicação ausente')
    html_public=html_public.replace(marker,'const packagedReview = '+encode(now.isoformat(timespec='seconds'))+';')
    loader="script.src=location.protocol==='file:'?'Fiscaliza-Niagara/frontend/historico.js':'historico.js';"
    check(html_public.count(loader)==1,'Histórico sem carregador')
    from legislaturas import verified
    gallery, portraits=verified()
    gallery_loader="script.src=location.protocol==='file:'?'Fiscaliza-Niagara/frontend/legislaturas.js':'legislaturas.js';"
    check(html_public.count(gallery_loader)==1 and '</script' not in gallery.lower(),'Galeria histórica inválida')
    files={PDF:(FRONT/PDF).read_bytes()}
    photos={key:(FRONT/'prefeitos'/(key+'.jpg')).read_bytes() for key in ('bigardi','machado','martinelli','haddad','fossen')}
    check(all(data.startswith(b'\xff\xd8') and len(data)<50000 for data in photos.values()),'Revisar fotos dos prefeitos')
    if web:
        for path in CARDUME:
            check(asset(path) in html_public,'Retrato ausente no perfil do Cardume')
            html_public=html_public.replace(asset(path),path)
            files[path]=(FRONT/path).read_bytes()
        files.update({'prefeitos/'+key+'.jpg':data for key,data in photos.items()})
        files.update(portraits)
        files['legislaturas.js']=gallery.encode()
        gallery_digest='sha256-'+base64.b64encode(hashlib.sha256(gallery.encode()).digest()).decode()
        html_public=html_public.replace(gallery_loader, f"script.integrity='{gallery_digest}';script.src='legislaturas.js';")
        public=protect(html_public.replace(loader, f"script.integrity='{digest}';script.src='historico.js';"),[digest,gallery_digest])
        files['historico.js']=history
    else:
        # Arquivos file:// não suportam SRI. Na edição offline o próprio CSP protege a função.
        start=html_public.index("const script=document.createElement('script');",html_public.index('function loadCouncils()'))
        end=html_public.index('document.head.append(script);',start)+len('document.head.append(script);')
        embedded={Path(path).stem:'data:image/webp;base64,'+base64.b64encode(raw).decode() for path,raw in portraits.items()}
        html_public=(html_public[:start]+gallery+'resolve(window.pastCouncils);'+html_public[end:]).replace(
            'const offlinePhotos = null;', 'const offlinePhotos = '+encode(embedded)+';')
        check('</script' not in script.lower(),'Histórico inválido')
        start=html_public.index("        const script=document.createElement('script');",html_public.index('function loadHistory()'))
        end=html_public.index('document.head.append(script);',start)+len('document.head.append(script);')
        images={k:'data:image/jpeg;base64,'+base64.b64encode(v).decode() for k,v in photos.items()}
        script=script.replace("new URL(key+'.jpg', portraitPath).href",'('+encode(images)+')[key]')
        public=protect(html_public[:start]+script.replace('\r\n','\n')+'\n        resolve(timeline.accounts);'+html_public[end:])
    files['index.html']=public.encode()
    info=dict(gerado=now.isoformat(timespec='seconds'),conferencia=summary,
              arquivos={k:hashlib.sha256(v).hexdigest() for k,v in files.items()})
    tmp=out.with_suffix('.tmp')
    with zipfile.ZipFile(tmp,'w',zipfile.ZIP_DEFLATED) as z:
        for k,v in files.items():z.writestr(k,v)
        z.writestr('conferencia.json',encode(info))
    with zipfile.ZipFile(tmp) as z:check(z.testzip() is None,'Erro de leitura do pacote')
    check(view.read_text(encoding='utf8')==original,'Coleta alterada durante a montagem. Gere novamente.')
    tmp.replace(out)
    if rebuild:atomic(view,html)
    print(encode(summary))

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('view',type=Path)
    parser.add_argument('out',type=Path)
    parser.add_argument('--rebuild',action='store_true')
    parser.add_argument('--web',action='store_true',help='Carregar o histórico apenas por HTTP(S), ao abrir a seção')
    parser.add_argument('--database',type=Path,required=True,help='Banco local de coleta, aberto somente para leitura')
    args=parser.parse_args()
    package(args.view,args.out,args.rebuild,args.web,args.database)
