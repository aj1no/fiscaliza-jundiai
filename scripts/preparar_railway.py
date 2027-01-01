"""Gera a pasta isolada do Railway após as conferências locais."""
import argparse
from pathlib import Path
import shutil
import sys
import tempfile
import zipfile
from preparar_publicacao import package, root

SERVICE = root / 'railway'
sys.path.insert(0,str(SERVICE))
from extract import verify

FILES = ('.dockerignore','.railwayignore','Dockerfile','extract.py','nginx.conf.template','railway.json')


def bundle(source, destination):
    with zipfile.ZipFile(source) as z:
        info=verify(z)
    with zipfile.ZipFile(destination,'w',zipfile.ZIP_DEFLATED) as z:
        for name in FILES:
            z.write(SERVICE/name,name)
        z.write(source,'site.zip',compress_type=zipfile.ZIP_STORED)
    with zipfile.ZipFile(destination) as z:
        if z.testzip():
            raise ValueError('Arquivo de publicação incompleto')
    print('Distribuição do Railway ·',info['gerado'])


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('view',type=Path)
    parser.add_argument('--database',type=Path,required=True)
    parser.add_argument('--output',type=Path,default=root.parent/'Fiscaliza-Jundiai-Railway.zip')
    args=parser.parse_args()
    destination=args.output.resolve()
    if (destination.suffix.lower()!='.zip' or SERVICE in destination.parents or
            destination in {args.view.resolve(),args.database.resolve()}):
        parser.error('Use um caminho .zip fora de railway/')
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        source=Path(tmp)/'site.zip'
        package(args.view,source,web=True,database=args.database)
        output=Path(tmp)/'railway.zip'
        bundle(source,output)
        source.replace(SERVICE/'site.zip')
        shutil.move(str(output),str(destination))
    print(destination)


if __name__=='__main__':
    main()
