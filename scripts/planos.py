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
            if not line or line.startswith(('Imprensa Oficial','Edição 5722','LEIS','PREFEITURA DE JUNDIAÍ','PLANO PLURIANUAL','ANEXO IV','PROGRAMAS E AÇÕES','Assinado Digitalmente','jundiai.sp.gov.br')):continue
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
        results.append(dict(page=page,text=name,metric=label,unit=unit.split(numbers[0])[0].strip(),targets=numbers))
    if columns != [r["targets"] for r in results]:
        raise ValueError("Revisar alinhamento das metas anuais")
    return results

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
    payload=json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
    dest.write_text('const planosDados = '+payload+';\n',encoding='utf8')
