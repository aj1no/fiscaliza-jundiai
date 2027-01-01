"""Galeria histórica por legislatura, com uma entrada por ID da Câmara."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import os
import time
import subprocess

from conferir_portal import atomic, encode, root

CACHE = Path(os.environ.get('LOCALAPPDATA', Path.home()))/'FiscalizaJundiai'/'historico'/'legislaturas'
FRONT = root/'frontend'/'legislaturas'
SOURCE = root/'scripts'/'legislaturas.json'
BASE = 'https://sapl.jundiai.sp.leg.br/'
PHOTO = BASE+'@@sapl_documentos_download?path=parlamentar/fotos/{}_foto_parlamentar'
PROFILE = BASE+'consultas/parlamentar/parlamentar_mostrar_proc?cod_parlamentar='


def fetch_one(path,url):
    if not path.exists():
        raw=subprocess.check_output(['curl.exe','-fsSL','--max-time','30','--retry','1',url])
        if path.suffix=='.json':
            json.loads(raw)
        path.write_bytes(raw)
        time.sleep(.22)


def collect():
    CACHE.mkdir(parents=True,exist_ok=True)
    photos=set()
    for i in range(18,0,-1):
        fetch_one(CACHE/f'{i}.json',BASE+f'@@legislaturas/{i}')
        file=CACHE/f'galeria-{i}.json'
        fetch_one(file,BASE+f'@@vereadores?op=init&num_legislatura_sel={i}')
        for group in json.loads(file.read_bytes())['grupos'].values():
            photos.update(int(row['id']) for row in group if row['url_foto'])
    FRONT.mkdir(exist_ok=True)
    with ThreadPoolExecutor(2) as pool:
        list(pool.map(photo,sorted(photos,reverse=True)))


def photo(key):
    from PIL import Image
    file=CACHE/f'{key}.img'
    try:
        fetch_one(file,PHOTO.format(key))
    except subprocess.CalledProcessError:
        print('Sem retrato',key,flush=True)
        return
    with Image.open(file) as img:
        img.thumbnail((104,104), Image.Resampling.LANCZOS)
        img.convert('RGB').save(FRONT/f'{key}.webp',quality=73)

def roster(period, gallery, number):
    if (int(period['id'])!=number or int(gallery['filters']['num_legislatura_sel'])!=number
            or gallery['alerta'] or gallery['grupos']['inativos']):
        raise ValueError('Revisar período da Câmara')
    roles={}
    for row in period['items']:
        if row['mandato'] not in ('Titular','Suplente'):
            raise ValueError('Vínculo desconhecido')
        roles.setdefault(int(row['id']),set()).add(row['mandato'])
    members={}
    for group in ('titulares','suplentes'):
        for row in gallery['grupos'][group]:
            key=int(row['id'])
            if (key in members or group!=('titulares' if 'Titular' in roles[key] else 'suplentes')
                    or row['parlamentar_href']!=PROFILE+str(key)
                    or row['url_foto'] not in ('',PHOTO.format(key))):
                raise ValueError(f'Revisar galeria {number}, ID {key}')
            members[key]=(row,'/'.join(sorted(roles[key],reverse=True)))
    if not members or members.keys()!=roles.keys():
        raise ValueError('Composição divergente')
    return members


def build():
    people={}
    terms={}
    evidence={}
    for i in range(18,0,-1):
        paths=[CACHE/f'{i}.json',CACHE/f'galeria-{i}.json']
        period,gallery=[json.loads(p.read_bytes()) for p in paths]
        members=roster(period,gallery,i)
        links=[]
        for key,(person,role) in members.items():
            has_photo=bool(person['url_foto']) and (FRONT/f'{key}.webp').exists()
            info=[person['nom_parlamentar'].strip(),person['nom_completo'].strip(),int(has_photo)]
            if not info[0] or people.setdefault(key,info)!=info:
                raise ValueError('Identidade divergente')
            links.append([key,role])
        terms[i]=dict(start=period['start'],end=period['end'],members=links,
                      date=datetime.fromtimestamp(paths[1].stat().st_mtime).date().isoformat())
        evidence[i]=[sha256(p.read_bytes()).hexdigest() for p in paths]
    hashes={key:[sha256(p.read_bytes()).hexdigest() for p in (CACHE/f'{key}.img', FRONT/f'{key}.webp')]
            for key,info in people.items() if info[2]}
    return dict(terms=terms,people=people),dict(records=evidence,images=hashes)


def payload(data):
    return 'window.pastCouncils='+encode(data).replace('<','\\u003c')+';\n'


def verified():
    data,evidence=build()
    script=(FRONT.parent/'legislaturas.js').read_text(encoding='utf8')
    if script!=payload(data) or json.loads(SOURCE.read_text('utf8'))!=json.loads(encode(evidence)):
        raise ValueError('Revisar fontes das legislaturas')
    return script, {f'legislaturas/{k}.webp':(FRONT/f'{k}.webp').read_bytes() for k in evidence['images']}


if __name__=='__main__':
    collect()
    data,evidence=build()
    atomic(SOURCE,encode(evidence))
    atomic(FRONT.parent/'legislaturas.js',payload(data))
