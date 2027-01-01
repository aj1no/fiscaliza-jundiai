"""Gera índices locais a partir da proposta do TSE e do Anexo IV do PPA original."""
import json, re, hashlib, sys
from pathlib import Path
import fitz

def clean(s):
    return ' '.join(s.split())

def governo(pdf):
    items=[]
    for page in pdf:
        text=page.get_text()
        if '@ricardo.benassi' not in text:continue
        theme=clean(text.split('@')[0]).capitalize()
        text=text.split('@ricardo.benassi',1)[1]
        for n,part in enumerate(text.split('\uf076')):
            lines=[]
            for line in part.splitlines():
                if lines and lines[-1].endswith((';','.')) and line.strip().isupper():break
                if line.strip():lines.append(line.strip())
            fragment=clean(' '.join(lines))
            if n and fragment:
                items.append(dict(page=page.number+1,theme=theme,text=fragment))
            elif fragment and items and items[-1]['theme']==theme and not items[-1]['text'].endswith((';','.')):
                items[-1]['text']+=' '+fragment
    return items

def metas(pdf):
    lines=[]
    columns=[]
    for i in range(15,134):
        # Leitura independente da ordem textual, pelas coordenadas das colunas anuais.
        words=pdf[i].get_text("words")
        for x,y,_,_,word,*rest in words:
            if word=="Indicador" and x<100:
                row=sorted((a,t) for a,b,_,_,t,*_ in words if a>345 and 20<b-y<45 and t[0].isdigit())
                columns.append([t for _,t in row])
        for line in pdf[i].get_text(sort=True).splitlines():
            line=clean(line)
            if not line or re.fullmatch(r"Página [0-9]+",line) or line.startswith(('Imprensa Of','Edição 5722','LEIS','PREFEITURA DE JUNDIAÍ','PLANO PLURIANUAL','ANEXO IV','PROGRAMAS E AÇÕES','Assinado Digitalmente','jundiai.sp.gov.br')):continue
            lines.append((i+1,line))
    results=[]
    for index,(page,line) in enumerate(lines):
        if not line.startswith('AÇÃO:'):continue
        parts=[]
        for _,l in lines[index:]:
            if parts and l.startswith(('AÇÃO:','Programa:')):break
            parts.append(l)
        name=' '.join(parts).split('Orgão Responsável')[0].split(':',1)[1].strip()
        body=' '.join(parts)
        unit=body.split('Unidade Medida ')[-1].split('Meta Física')[0].strip()
        numbers=re.findall(r'(?<!\S)\d[\d.,]*(?!\S)',unit)
        label=body.split('Meta Física ')[-1]
        if len(numbers)!=4 or len(label)>145 or len(name)>180:
            raise ValueError(f'Meta ilegível na página {page}')
        org=re.search(r'Orgão Responsável (\d+) ',body)
        if not org:
            raise ValueError(f'Órgão ausente na página {page}')
        results.append(dict(page=page,org=int(org[1]),text=name,metric=label,unit=unit.split(numbers[0])[0].strip(),targets=numbers))
    if columns != [r["targets"] for r in results]:
        raise ValueError("Revisar alinhamento das metas anuais")
    return results

# RREO municipal, anexo 2. A coluna de liquidação é acumulada, não mensal.
# https://transparencia.jundiai.sp.gov.br/wp-content/uploads/RREO-Anexo-02-Funcao-e-Subfuncao-5o-Bimestre-5.pdf
def execucao():
    source=Path(__file__).parent/'fontes'/'rreo-2026-b5.pdf'
    def cents(s):
        if s=='-':return 0
        if not re.fullmatch(r'[\d.]+,\d{2}',s):raise ValueError(s)
        return int(s.replace('.','').replace(',',''))
    with fitz.open(source) as doc:
        text=doc[0].get_text()
        words=doc[0].get_text('words')
    if '5º BIMESTRE - 2026' not in text or 'DESPESAS LIQUIDADAS' not in text:
        raise ValueError('Verificar período e colunas do relatório')
    rows={}
    for x,y,_,_,t,*_ in words:
        if x>45 or not t.isupper() or t in ('NOTA:', 'RREO'):continue
        line=[w[4] for w in sorted(words) if abs(w[1]-y)<1]
        if len(line)<3 or not re.fullmatch(r'[\d.,-]+',line[-1]):continue
        n=2 if t=='RESERVA' else 10
        label=' '.join(line[:-n])
        if not label.isupper() or label in rows:continue
        cells=line[-n:]
        updated=cents(cells[1])
        settled=cents(cells[7]) if n==10 else 0
        if n==10 and updated-settled!=cents(cells[9]):
            raise ValueError(label)
        rows[label]=[updated,settled]
        if label=='TOTAL':break
    total=rows.pop('TOTAL')
    if len(rows)!=29 or [sum(values) for values in zip(*rows.values())]!=total:
        raise ValueError(f'Conferir funções do RREO: {list(rows)}')
    return dict(total=total,rows=rows,sha256=hashlib.sha256(source.read_bytes()).hexdigest())

if __name__=='__main__':
    folder=Path(sys.argv[1])
    data={}
    for key,reader in [('plano',governo),('ppa',metas)]:
        source=folder/(key+'.pdf')
        with fitz.open(source) as pdf:
            items=reader(pdf)
        print(key,len(items))
        data[key]=dict(items=items,sha256=hashlib.sha256(source.read_bytes()).hexdigest())
    if len(data['plano']['items'])!=708 or len(data['ppa']['items'])!=339:
        raise ValueError('Revisar versão e paginação dos documentos')
    gov=Path(__file__).resolve().parents[1]/'frontend'/'plano-governo-2025-2028.pdf'
    if hashlib.sha256(gov.read_bytes()).hexdigest()!=data['plano']['sha256']:
        raise ValueError('PDF público diferente do arquivo de origem')
    dest=Path(__file__).resolve().parents[1]/'frontend'/'planos-dados.js'
    data['rreo2026b5']=execucao()
    payload=json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
    dest.write_text('const planosDados = '+payload+';\n',encoding='utf8')
