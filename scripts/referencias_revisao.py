"""Evidências de grafia. Nunca alteram os identificadores usados no cruzamento."""
import hashlib
import re
from urllib.parse import urlsplit

from cruzar_imprensa import PUBLIC, aliases, clean, normalize, process_key

PORTAL = 'https://web21.cijun.sp.gov.br/PMJ/YC/Despesas/Contrato?'
REF = re.compile(r'(?<![\w/])(?P<tag>CT|CTR|CONTR|CONT|EMP|EMPEN|NEMP|'
                 r'PROC|PREG|DISP|INEX|TP|PP|CP)\.?\s+(?:N[.º°o]*\s*)?'
                 r'(?P<num>\d{1,7})\s*/\s*(?P<year>20\d\d)\b', re.I)
KINDS = {
    'CONTRATO': {'CT','CTR','CONTR','CONT'},
    'EMPENHO': {'EMP','EMPEN','NEMP'},
    'PROCESSO': {'PROC'},
    'PREGAO ELETRONICO': {'PREG'},
    'PREGAO PRESENCIAL': {'PP','PREG'},
    'DISPENSA DE LICITACAO': {'DISP'},
    'INEXIGIBILIDADE': {'INEX'},
    'TOMADA DE PRECO': {'TP'},
    'CHAMADA PUBLICA': {'CP'},
}
# Vocabulário para localizar definições explícitas, não equivalências ativas.
TITLES = ('ATA DE REGISTRO DE PRECOS','SISTEMA DE REGISTRO DE PRECOS',
          'TERMO DE REFERENCIA','TERMOS DE REFERENCIA','ESTUDO TECNICO PRELIMINAR',
          'ESTUDOS TECNICOS PRELIMINARES','DOCUMENTO DE FORMALIZACAO DA DEMANDA',
          'PLANO DE CONTRATACOES ANUAL','NOTA DE EMPENHO','NOTA FISCAL',
          'ORDEM DE SERVICO','ORDEM DE COMPRA','TERMO DE CONTRATO',
          'TERMO DE ADITAMENTO','TERMO DE COLABORACAO','TERMO DE FOMENTO')


def portal_ref(row, text):
    return dict(text=text, title='Contrato '+str(row['id']), url=row['url_origem'])


def suppliers(db, pages):
    seen = set()
    for row in db.execute("""SELECT c.id,c.url_origem,f.nome FROM contratos c
        JOIN fornecedores f ON f.id=c.fornecedor_id WHERE f.nome LIKE '%.%'
        ORDER BY c.ano DESC,c.id"""):
        name = row['nome']
        if name in seen or not (row['url_origem'] or '').startswith(PORTAL):
            continue
        seen.add(name)
        words = re.findall(r'[^\W_]+\.?',name.upper())
        if not re.fullmatch(r'[\w\s.,&/-]+',name) or re.search(r'\d',name):
            continue
        if not re.search(r'\bLTDA(?: (?:ME|EPP))?$',clean(name)):
            continue
        mask = [w.endswith('.') and len(w)>=4 and clean(w) not in ('LTDA','EPP') for w in words]
        if not any(mask) or not any(not m and len(clean(w))>=5 for w,m in zip(words,mask)):
            continue
        if clean(name) in aliases('fornecedor')[1]:
            continue
        query = ' + '.join('"'+clean(w)+'"'+('*' if m else '') for w,m in zip(words,mask))
        for ref in pages(db,query):
            parts = clean(ref['text']).split()
            if len(parts)!=len(words) or not all(
                (p.startswith(clean(w)) and len(p)>=len(clean(w))+2) if m else p==clean(w)
                for p,w,m in zip(parts,words,mask)):
                continue
            if normalize(name,'fornecedor') != normalize(ref['text'],'fornecedor'):
                yield 'Fornecedores',name,clean(ref['text']),portal_ref(row,name),ref


def numbered(db):
    sql = """SELECT c.id,c.url_origem,c.tipo,c.numero,c.ano,c.processo_sei,c.modalidade,
        c.licitacao_numero,c.licitacao_ano,e.numero AS en,e.ano AS ea,e.observacao
        FROM empenhos e JOIN contratos c ON c.id=e.contrato_id
        WHERE e.observacao IS NOT NULL ORDER BY e.ano DESC,e.numero DESC,c.id"""
    for r in db.execute(sql):
        if not (r['url_origem'] or '').startswith(PORTAL):
            continue
        refs = [('Empenhos','EMPENHO',r['en'],r['ea']),
                ('Administrativos',clean(r['modalidade'] or ''),r['licitacao_numero'],r['licitacao_ano'])]
        if r['tipo']==1:
            refs.append(('Contratos','CONTRATO',r['numero'],r['ano']))
        key = process_key(r['processo_sei'])
        if key:
            refs.append(('Administrativos','PROCESSO',*key))
        for match in REF.finditer(r['observacao']):
            tag = match['tag'].upper()
            if tag in aliases('documento')[1]:
                continue
            for group,kind,num,year in refs:
                if (tag in KINDS.get(kind,()) and num==int(match['num']) and str(year)==match['year']):
                    short = portal_ref(r,match[0])
                    short['title'] = f"Observação do empenho {r['en']}/{r['ea']} · {r['id']}"
                    full = portal_ref(r,f'{kind} {num}/{year}')
                    full['title'] = 'Cadastro do Portal · '+str(r['id'])
                    yield group,tag,kind,short,full


def commitments(db):
    pattern = re.compile(r'\b(EMPENHO|EMP)[. ]+(ESTIMADO|ESTIM|ESTM|EST|PARCIAL)\b', re.I)
    sql = """SELECT c.id,c.url_origem,e.numero,e.ano,e.observacao
        FROM empenhos e JOIN contratos c ON c.id=e.contrato_id
        WHERE e.observacao LIKE '%EMP%' ORDER BY c.id DESC,e.ano DESC,e.numero DESC"""
    pairs = {}
    for row in db.execute(sql):
        if not (row['url_origem'] or '').startswith(PORTAL):
            continue
        m = pattern.search(row['observacao'])
        if not m:
            continue
        label = clean(m[0])
        target = 'EMPENHO '+('PARCIAL' if m[2].upper()=='PARCIAL' else 'ESTIMADO')
        ref = portal_ref(row,m[0])
        ref['title'] = f"Empenho {row['numero']}/{row['ano']} · {row['id']}"
        pairs.setdefault((row['id'],target),{}).setdefault(label,ref)
    for (_,target), variants in pairs.items():
        if target not in variants:
            continue
        for label,ref in variants.items():
            if label!=target and label not in aliases('documento')[1]:
                yield 'Empenhos',label,target,ref,variants[target]


def definitions(db):
    for title in TITLES:
        initials = ''.join(w[0] for w in title.split() if w not in ('DE','DA','DO','DOS','DAS'))
        if initials in aliases('documento')[1]:
            continue
        query = '"'+title+' '+initials+'"'
        sql = """SELECT snippet(documento_paginas_fts,0,char(1),char(2),' ',18),
            d.titulo,d.url_origem,d.hash_arquivo,p.pagina
            FROM documento_paginas_fts JOIN documento_paginas p ON p.id=documento_paginas_fts.rowid
            JOIN documentos_brutos d ON d.id=p.documento_id
            WHERE documento_paginas_fts MATCH ? AND d.fonte='imprensa_oficial'
            AND d.status_processamento='processado' ORDER BY p.id"""
        for s,edition,url,digest,page in db.execute(sql,(query,)):
            if not (url or '').startswith(PUBLIC) or not page or page<1:
                continue
            m = re.search(r'\x01([\w\s]+?)\s*\(\s*'+initials+r'\x02\s*\)',s)
            if not m or clean(m[1])!=title:
                continue
            ref = dict(title=edition,url=url,page=page,sha256=digest)
            group = {'TERMO DE CONTRATO':'Contratos','NOTA DE EMPENHO':'Empenhos'}.get(title,'Administrativos')
            yield group,initials,title,dict(ref,text=initials),dict(ref,text=' '.join(m[1].split()))
            break


def additions(db,pages):
    found = {}
    targets = {}
    for source in (suppliers(db,pages),numbered(db),commitments(db),definitions(db)):
        for group,label,target,short,full in source:
            if not all(urlsplit(ref['url']).hostname in ('web21.cijun.sp.gov.br',
                       'imprensaoficial.jundiai.sp.gov.br') for ref in (short,full)):
                continue
            domain = 'fornecedor' if group=='Fornecedores' else 'documento'
            key = hashlib.sha256((domain+'|'+clean(label)+'|'+target).encode()).hexdigest()
            targets.setdefault((domain,clean(label)),set()).add(target)
            found.setdefault(key,dict(id=key,group=group,label=label,target=target,domain=domain,
                                      short=short,full=full))
    for item in found.values():
        item['ambiguous'] = len(targets[item['domain'],clean(item['label'])])>1
    return list(found.values())
