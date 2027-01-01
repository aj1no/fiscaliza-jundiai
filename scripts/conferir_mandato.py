"""Conferência independente de cada recorte do mandato. Usa apenas a biblioteca padrão."""
import ast, collections, datetime, hashlib, html, json, re, subprocess, sys, time
from decimal import Decimal

SAPL = 'https://sapl.jundiai.sp.leg.br/@@'
ELECTION = 'https://jundiai.sp.leg.br/imprensa/noticias/camara-elege-a-mesa-diretora-do-bienio-2027-2028'
PAY = 'https://portalservidor.jundiai.sp.leg.br/transparencia/consulta3.php'
TRIPS = 'https://transparencia.jundiai.sp.leg.br/prestacao-de-contas/diarias-passagens-e-adiantamentos-2/'

def require(test, field):
    if not test:
        raise ValueError(field)

def text(s):
    return ' '.join(html.unescape(re.sub('<[^>]*>', ' ', s)).split())

def cents(value):
    if isinstance(value, str):
        value=value.replace('R$', '').strip().replace('.', '').replace(',', '.')
    n=Decimal(str(value))*100
    require(n.is_finite() and n==int(n), 'Centavos')
    return int(n)

def check(cache, frontend, plain, errors):
    source=(frontend/'mandatos.js').read_text(encoding='utf8')
    people=json.loads(source.split('const councilMembers = ')[1].strip().rstrip(';'))
    data=(frontend/'atividade.js').read_text(encoding='utf8')
    details=json.loads(data.split('const councilActivity = ')[1].strip().rstrip(';'))['details']
    names={plain(p['full']):str(p['id']) for p in people}
    files={}

    def read(file,url,form=None):
        path=cache/file
        if not path.exists():
            from modo_coleta import antes_de_baixar
            antes_de_baixar(path)
            args=['curl.exe' if sys.platform=='win32' else 'curl','-fsSL','--max-time','30','--retry','1']
            raw=subprocess.check_output(args+(['-d',form] if form else [])+[url])
            path.write_bytes(raw)
            time.sleep(.45)
        raw=path.read_bytes()
        files[file]=dict(url=url,sha256=hashlib.sha256(raw).hexdigest())
        if form: files[file]['post']=form
        return json.loads(raw) if file.endswith('.json') else raw.decode('utf8')

    def committees():
        catalog=read('comissoes.json',SAPL+'comissoes')['items']
        permanent={r['id']:r['title'] for r in catalog if r['tipo']=='Permanente'}
        seats=other=0
        for p in people:
            key=str(p['id'])
            profile=read('v'+key+'.json',SAPL+'vereadores/'+key)
            require(str(profile['id'])==key and plain(profile['title'])==plain(p['full']), 'Perfil '+key)
            rows=[r for r in profile['comissoes'] if r['start']<='2026-12-24'<=(r['end'] or '9999')]
            active=collections.Counter((r['comissao'],r['title'],r['mandato']) for r in rows if r['id'] in permanent)
            require(all(permanent[r['id']]==r['comissao'] for r in rows if r['id'] in permanent),'Nome da comissão')
            require(active==collections.Counter((r['name'],r['role'],r['seat']) for r in p['committees']), 'Permanentes '+key)
            rest=collections.Counter((r['id'],r['comissao'],r['title'],r['mandato'],r['start']) for r in rows if r['id'] not in permanent)
            require(rest==collections.Counter((r['id'],r['name'],r['role'],r['seat'],r['start']) for r in p['other']), 'Outras '+key)
            seats+=sum(active.values())
            other+=sum(rest.values())
        return dict(groups=len(permanent),seats=seats,other=other)

    def board():
        row=read('mesa.json',SAPL+'mesas/54')
        require((row['start'],row['end'])==('2025-01-01','2026-12-31'),'Biênio')
        def role(s):
            return re.sub(r'^(\d)a ',r'\1o ',plain(s)).replace('secretaria','secretario')
        actual=sorted((int(p['id']),role(p['cargo'])) for p in row['items'])
        require(actual==sorted((p['id'],role(p['role'])) for p in people if p['role']),'Mesa 2025')
        return len(actual)

    def election():
        rows=ast.literal_eval(source.split('const electedBoard = ')[1].split(';')[0])
        article=plain(text(read('eleicao.html',ELECTION)))
        elected={p['id']:plain(p['name'].split(' – ')[0]) for p in people}
        expected=[('presidente','juninho adilson'),('vice-presidente','paulo sergio'),
                  ('2a vice-presidente','quezia de lucca'),('1o secretario','joao victor'),
                  ('2o secretario','rodrigo albino'),('3o secretario','ze dias'),('4a secretaria','carla basilio')]
        require([(plain(role),elected[i]) for i,role,_ in rows]==expected,'Eleitos')
        for part in ['juninho adilson (uniao) foi eleito presidente','vice-presidencia foi eleito paulo sergio',
                     '1o secretario ficou com joao victor','2o secretario com rodrigo albino',
                     'quezia de lucca (pl) como 2o vice-presidente','ze dias (republicanos) como 3o secretario',
                     'carla basilio (psd) como 4o secretario']:
            require(part in article,'Notícia da eleição')
        return len(rows)

    def payroll():
        seen=set()
        for job in ('VEREADOR','PRESIDENTE'):
            page=read(job+'.html',PAY,'mesSelecionado=11&anoSelecionado=2026&selecionarCargo='+job+'&buscaNome=')
            blocks=page.split("class='container-servidor'>")[1:]
            require(blocks,job)
            for block in blocks:
                name=text(block.split("class='nome-servidor'>")[1].split('</div>')[0])
                key=names[plain(name)]
                cells=[text(x) for x in re.findall(r'<td[^>]*>(.*?)</td>',block.split('</table>')[0],re.S)]
                require(key not in seen and len(cells)==4 and cells[0]=='11/2026','Competência')
                require(cents(cells[1])==cents(details[key]['gross']) and cells[3]==details[key]['note'],'Folha '+key)
                seen.add(key)
        require(seen==set(details) and len(seen)==19,'Folha incompleta')
        return len(seen)

    def advances():
        found=[]
        pages=0
        for year in (2025,2026):
            base=TRIPS+f'passagens-e-adiantamentos-exercicio-de-{year}/'
            listing=read(f'ano{year}.html',base)
            urls=set(re.findall(r'href="([^"]*adiantamento-[^"]+)"',listing))
            require(urls,'Lista vazia')
            for url in sorted(urls):
                match=re.fullmatch(re.escape(base)+r'detalhes-e-prestacao-de-contas-adiantamento-(\d+)-'+str(year)+'/',url)
                require(match,'Endereço de adiantamento')
                doc=read(url.split('/')[-2]+'.html',url)
                pages+=1
                person=re.search(r'Destinatário do Recurso\s*:\s*([^()]+?)\s*\(([^)]+)\)',text(doc),re.I)
                require(person,'Destinatário')
                name=plain(person[1])
                if name not in names and 'veread' not in plain(person[2]):continue
                key=names[name]
                table=re.search(r'<table.*?</table>',doc,re.S)[0]
                rows=[[text(x) for x in re.findall(r'<td[^>]*>(.*?)</td>',tr,re.S)] for tr in re.findall(r'<tr[^>]*>(.*?)</tr>',table,re.S)]
                require(len(rows)>1 and all(plain(a).startswith(b) for a,b in zip(rows[0][-5:-2],['valor do adiantamento','valor utilizado','valor devolvido'])),'Cabeçalho')
                totals=[0,0,0]
                for row in rows[1:]:
                    given,used,returned=map(cents,row[-5:-2])
                    require(given==used+returned,'Saldo do adiantamento')
                    totals=[a+b for a,b in zip(totals,(given,used,returned))]
                found.append((key,match[1]+'/'+str(year),*totals,url))
        expected=[(key,ref,cents(a),cents(b),cents(c),url) for key,p in details.items() for ref,a,b,c,url in p['trips']]
        require(sorted(found)==sorted(expected),'Adiantamentos nominais')
        return dict(pages=pages,count=len(found))

    result={'files':files}
    for fn in (committees,board,election,payroll,advances):
        try:
            result[fn.__name__]=fn()
        except Exception as exc:
            errors.append(fn.__name__+': '+repr(exc))
            result[fn.__name__]=None
    result['time']=datetime.datetime.now().astimezone().isoformat(timespec='seconds')
    return result
