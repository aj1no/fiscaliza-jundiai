# Leitura independente do PDF e do Excel do relatório: biblioteca padrão e pypdf, sem o ExcelJS nem o código do painel.
#   python conferir-arquivos.py <pdf> <xlsx> <json de admin_relatorio_dados> [--titulo=…] [--nota=…] [--sem-bairros] [--sem-ocorrencias] [--autoteste]
# As planilhas das seções pedidas e a Ocorrências são exigidas. --sem-bairros: a seção só foi pedida por causa do mapa, e a planilha não pode
# aparecer. --sem-ocorrencias: quem baixou não lê Ocorrências. O PDF tem de ter sido gerado no mesmo minuto do Excel: a folha diz a hora.
# O JSON é a resposta que o Excel usou. Com KIT no ambiente, a estrutura também é comparada com a do Panorama.xlsx do kit.
# --autoteste: estraga cópias do Excel na memória e confere que cada estrago reprova. Num relatório filtrado, só os filtros ditos no Resumo.
import datetime as dt
import io
import json
import os
import re
import sys
import zipfile
import zlib
from collections import Counter
from xml.etree import ElementTree as ET

from pypdf import PdfReader

N = '{http://schemas.openxmlformats.org/spreadsheetml/2006/main}'
REL = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
MEDIDAS = [('recebidos', 'Recebidas'), ('resolvidos', 'Resolvidas'), ('taxa', 'Taxa de resolução'), ('media_dias', 'Tempo médio (dias)'), ('abertos', 'Em aberto'), ('validacao', 'Em validação')]
SITUACOES = {'Em aberto': 'abertos', 'Em validação': 'validacao', 'Resolvido': 'resolvidos', 'Expirado': 'expirados'}
FILTRO_DE_SITUACAO = {None: 'Todas as situações', 'aberto': 'Em aberto', 'validacao': 'Em validação', 'resolvido': 'Resolvido'}
CATEGORIAS = {
    'buraco': 'Buraco na via',
    'mato_alto': 'Mato alto',
    'iluminacao': 'Iluminação pública',
    'lixo_entulho': 'Lixo/entulho',
    'calcada': 'Calçada danificada',
    'sinalizacao': 'Sinalização',
    'arvore': 'Árvore (queda/risco/poda)',
    'vazamento_esgoto': 'Vazamento/esgoto',
    'outros': 'Outros',
}
DIAS = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom']
OCORRENCIAS = ['Protocolo', 'Data', 'Horário', 'Bairro', 'Categoria', 'Situação', 'Dias até conserto', 'Latitude', 'Longitude']
DATA = 'dd/mm/yyyy'


class Conferencia:
    def __init__(self):
        self.total, self.falhas = 0, []

    def certo(self, nome, ok, detalhe=''):
        self.total += 1
        if not ok:
            self.falhas.append(f'{nome}{": " + str(detalhe)[:300] if detalhe != "" else ""}')

    def igual(self, nome, veio, esperado):
        self.certo(nome, veio == esperado, '' if veio == esperado else f'veio {veio!r}, esperado {esperado!r}')


# ===== leitura do XLSX =====
def posicao(ref):
    letras, linha = re.fullmatch(r'\$?([A-Z]+)\$?(\d+)', ref).groups()
    coluna = 0
    for c in letras:
        coluna = coluna * 26 + ord(c) - 64
    return int(linha), coluna


class Planilha:
    def __init__(self, raiz, textos, formatos):
        self.celulas, self.formulas, self.larguras = {}, 0, {}
        for c in raiz.iter(N + 'c'):
            tipo, v = c.get('t', 'n'), c.find(N + 'v')
            self.formulas += c.find(N + 'f') is not None
            if tipo == 'inlineStr':
                valor = ''.join(t.text or '' for t in c.iter(N + 't'))
            elif v is None:
                continue
            elif tipo == 's':
                valor = textos[int(v.text)]
            elif tipo == 'n':
                valor = float(v.text)
            else:
                valor = (tipo, v.text)  # erro, booleano ou texto de fórmula: nenhum é esperado
            self.celulas[posicao(c.get('r'))] = (valor, formatos[int(c.get('s', 0))])
        self.formulas += sum(1 for _ in raiz.iter(N + 'f'))
        filtro, painel = raiz.find(N + 'autoFilter'), raiz.find(f'.//{N}pane')
        self.filtro = filtro.get('ref') if filtro is not None else None
        self.painel = (painel.get('state'), painel.get('ySplit'), painel.get('xSplit')) if painel is not None else None
        for c in raiz.iter(N + 'col'):
            for i in range(int(c.get('min')), int(c.get('max')) + 1):
                self.larguras[i] = float(c.get('width'))
        self.ligacoes = sum(1 for _ in raiz.iter(N + 'hyperlink'))
        self.fim = posicao(self.filtro.split(':')[1]) if self.filtro else (0, 0)

    def valor(self, linha, coluna):
        return self.celulas.get((linha, coluna), (None, None))[0]

    def formato(self, linha, coluna):
        return self.celulas.get((linha, coluna), (None, None))[1]

    @property
    def cabecalho(self):
        return [self.valor(1, j) for j in range(1, self.fim[1] + 1)]

    @property
    def dados(self):  # o que está dentro do filtro
        return [[self.valor(i, j) for j in range(1, self.fim[1] + 1)] for i in range(2, self.fim[0] + 1)]

    @property
    def notas(self):  # o que vem depois dele
        return [v for (i, _), (v, _) in sorted(self.celulas.items()) if i > self.fim[0]]


PRONTOS = {0: 'General', 1: '0', 2: '0.00', 9: '0%', 10: '0.00%', 14: 'data curta do sistema'}


def ler_xlsx(bytes_):
    z = zipfile.ZipFile(io.BytesIO(bytes_))
    abrir = lambda nome: ET.fromstring(z.read(nome))
    nomes = z.namelist()
    textos = [''.join(t.text or '' for t in si.iter(N + 't')) for si in abrir('xl/sharedStrings.xml').iter(N + 'si')]
    estilos = abrir('xl/styles.xml')
    proprios = {int(f.get('numFmtId')): f.get('formatCode') for f in estilos.iter(N + 'numFmt')}
    formatos = [proprios.get(int(x.get('numFmtId')), PRONTOS.get(int(x.get('numFmtId')), x.get('numFmtId'))) for x in estilos.find(N + 'cellXfs')]
    alvos = {r.get('Id'): r.get('Target') for r in abrir('xl/_rels/workbook.xml.rels')}
    folhas, imagens = {}, {}
    for s in abrir('xl/workbook.xml').iter(N + 'sheet'):
        caminho = 'xl/' + alvos[s.get(REL + 'id')].removeprefix('/xl/')
        folhas[s.get('name')] = Planilha(abrir(caminho), textos, formatos)
        rels = caminho.replace('worksheets/', 'worksheets/_rels/') + '.rels'
        desenhos = [r.get('Target') for r in abrir(rels)] if rels in nomes else []
        pngs = []
        for d in desenhos:
            dele = 'xl/drawings/_rels/' + d.split('/')[-1] + '.rels'
            for r in abrir(dele):
                pngs.append(z.read('xl/media/' + r.get('Target').split('/')[-1]))
        imagens[s.get('name')] = pngs
    propriedades = {e.tag.split('}')[1]: e.text for e in abrir('docProps/core.xml')}
    estranhos = [n for n in nomes if re.search(r'vbaProject|externalLinks|embeddings|activeX', n)]
    return folhas, imagens, propriedades, estranhos


def medida(png):
    return (int.from_bytes(png[16:20], 'big'), int.from_bytes(png[20:24], 'big')) if png[:8] == b'\x89PNG\r\n\x1a\n' else None


# Os pontos de um PNG de 8 bits, sem entrelaçar, em RGB. Com transparência em algum ponto, nada: a folha é opaca.
def pontos(png):
    largura, altura = medida(png)
    canais = {2: 3, 6: 4}[png[25]]
    if png[24] != 8 or png[28] != 0:
        raise ValueError('PNG fora do esperado')
    dados, i = b'', 8
    while i < len(png):
        n = int.from_bytes(png[i:i + 4], 'big')
        if png[i + 4:i + 8] == b'IDAT':
            dados += png[i + 8:i + 8 + n]
        i += 12 + n
    dados, passo = zlib.decompress(dados), largura * canais
    acima, saida = bytearray(passo), bytearray()
    for y in range(altura):
        inicio = y * (passo + 1)
        filtro, l = dados[inicio], bytearray(dados[inicio + 1:inicio + 1 + passo])
        if filtro == 1:
            for x in range(canais, passo):
                l[x] = (l[x] + l[x - canais]) & 255
        elif filtro == 2:
            l = bytearray([(a + b) & 255 for a, b in zip(l, acima)])
        elif filtro == 3:
            for x in range(passo):
                l[x] = (l[x] + (((l[x - canais] if x >= canais else 0) + acima[x]) >> 1)) & 255
        elif filtro == 4:
            for x in range(passo):
                a, b, c = (l[x - canais], acima[x], acima[x - canais]) if x >= canais else (0, acima[x], 0)
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                l[x] = (l[x] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
        saida += l
        acima = l
    if canais == 3:
        return bytes(saida)
    if saida[3::4].count(255) != largura * altura:
        return None
    rgb = bytearray(largura * altura * 3)
    for k in range(3):
        rgb[k::3] = saida[k::4]
    return bytes(rgb)


def dia(numero):
    return (dt.date(1899, 12, 30) + dt.timedelta(days=int(numero))).isoformat()


def inteiros(valores):
    return all(isinstance(v, float) and v == int(v) for v in valores)


# ===== as conferências =====
def conferir_pdf(c, caminho, titulo, folhas):  # folhas: os pontos da imagem de cada página do Excel
    pdf = PdfReader(caminho)
    c.igual('PDF: uma página por folha do Excel', len(pdf.pages), len(folhas))
    for i, p in enumerate(pdf.pages, 1):
        c.igual(f'PDF, página {i}: A4', (round(float(p.mediabox.width), 2), round(float(p.mediabox.height), 2)), (595.28, 841.89))
        desenhos = [o.get_object() for o in p['/Resources'].get('/XObject', {}).values()]
        medidas = [(o['/Width'], o['/Height'], o['/ColorSpace'], o['/BitsPerComponent'], '/SMask' in o) for o in desenhos]
        c.igual(f'PDF, página {i}: a folha inteira numa imagem', medidas, [(1600, 2264, '/DeviceRGB', 8, False)])
        c.certo(f'PDF, página {i}: a mesma imagem do Excel, ponto a ponto', i <= len(folhas) and folhas[i - 1] is not None and [o.get_data() for o in desenhos] == [folhas[i - 1]])
        c.certo(f'PDF, página {i}: nada que abra ou rode', not p.get('/Annots') and '/AA' not in p)
    c.certo('PDF: nada roda ao abrir', not {'/OpenAction', '/AA', '/Names'} & set(pdf.trailer['/Root']))
    c.igual('PDF: título e autor', (pdf.metadata.title, pdf.metadata.author), (titulo, 'Juntos de Olho'))
    c.igual('PDF: idioma', pdf.trailer['/Root'].get('/Lang'), 'pt-BR')


def conferir_xlsx(c, bytes_, r, titulo=None, nota=None, sem_bairros=False, sem_ocorrencias=False):
    folhas, imagens, propriedades, estranhos = ler_xlsx(bytes_)
    paginas = [n for n in folhas if n.startswith('Página ')]
    secoes = r['secoes']
    comparavel = r.get('comparavel') is True
    expiradas = r['atual']['expirados'] > 0 or (comparavel and r['anterior']['expirados'] > 0)
    medidas = MEDIDAS + ([('expirados', 'Expiradas')] if expiradas else [])
    rotulos = [x for _, x in medidas]
    sem_mapa = 'map' in secoes and r['mapa']['com_pontos'] is False

    c.igual('XLSX: sem macro, ligação externa nem objeto', estranhos, [])
    c.igual('XLSX: nenhuma célula com fórmula nem ligação', {n: (p.formulas, p.ligacoes) for n, p in folhas.items() if p.formulas or p.ligacoes}, {})
    c.igual('XLSX: toda célula é número ou texto', [(n, k) for n, p in folhas.items() for k, (v, _) in p.celulas.items() if isinstance(v, tuple)], [])
    c.igual('XLSX: autor', propriedades.get('creator'), 'Juntos de Olho')
    c.igual('XLSX: páginas em ordem, cada uma com a sua imagem', [(n, [medida(x) for x in imagens[n]]) for n in paginas], [(f'Página {i + 1}', [(1600, 2264)]) for i in range(len(paginas))])

    esperadas = ['Resumo', 'Indicadores'] + [n for s, n in [('districts', 'Bairros'), ('categories', 'Categorias'), ('trend', 'Evolução'), ('hours', 'Horários')] if s in secoes]
    tem = [n for n in folhas if n not in paginas]
    c.igual('XLSX: as planilhas das seções pedidas, na ordem do kit', tem, [n for n in esperadas if not (sem_bairros and n == 'Bairros')] + ([] if sem_ocorrencias else ['Ocorrências']))
    for n in tem:
        p = folhas[n]
        c.igual(f'{n}: primeira linha congelada', p.painel, ('frozen', '1', None))
        c.certo(f'{n}: filtro do A1 até a última linha de dados', p.filtro and p.filtro.startswith('A1:') and p.valor(p.fim[0], 1) is not None and p.valor(p.fim[0] + 1, 1) is None, p.filtro)
        c.certo(f'{n}: cabeçalho de texto', all(isinstance(v, str) and v for v in p.cabecalho), p.cabecalho)

    # Resumo
    resumo = {k: v for k, v in folhas['Resumo'].dados}
    campos = ['Relatório', 'Fonte', 'Período', 'Gerado em', 'Bairros', 'Categorias', 'Situação', 'Observação', 'Registros'] + (['Expiradas'] if r['atual']['expirados'] else [])
    c.igual('Resumo: os campos', [l[0] for l in folhas['Resumo'].dados], campos)
    c.igual('Resumo: registros', resumo['Registros'], r['total'])
    if r['atual']['expirados']:
        c.igual('Resumo: expiradas', resumo['Expiradas'], r['atual']['expirados'])
    br = lambda d: '/'.join(reversed(d.split('-')))
    f = r['filtros']
    periodo = br(f['de']) + ('' if f['de'] == f['ate'] else ' a ' + br(f['ate']))
    c.igual('Resumo: período', resumo['Período'], periodo)
    gerado = dt.datetime.fromisoformat(r['gerado_em']).astimezone(dt.timezone(dt.timedelta(hours=-3)))
    c.igual('Resumo: quando foi gerado', resumo['Gerado em'], gerado.strftime('%d/%m/%Y às %H:%M'))
    c.igual('Resumo: fonte', resumo['Fonte'], 'Juntos de Olho · Sem ocorrências recusadas')
    c.igual('Resumo: título do arquivo', propriedades.get('title'), resumo['Relatório'])
    if titulo is not None:
        c.igual('Resumo: o título como foi digitado', resumo['Relatório'], titulo)
    if nota is not None:
        c.igual('Resumo: a observação como foi digitada', resumo['Observação'] or '', nota)
    if not f.get('categorias'):
        c.igual('Resumo: categorias', resumo['Categorias'], 'Todas as categorias')
    else:
        c.igual('Resumo: categorias', resumo['Categorias'].split(', '), [CATEGORIAS[k] for k in f['categorias']])
    nomes = {b['bairro_id']: b['nome'] for b in r.get('por_bairro', [])}
    c.igual('Resumo: bairros', resumo['Bairros'], ', '.join(nomes.get(x) or f'sem nome na resposta: {x}' for x in f['bairros']) if f.get('bairros') else 'Todos os bairros')
    c.igual('Resumo: situação', resumo['Situação'], FILTRO_DE_SITUACAO[f.get('situacao')])

    # Os totais, medida por medida
    def esperado(o):
        return [None if o[k] is None else round(o[k] / 100, 4) if k == 'taxa' else float(o[k]) for k, _ in medidas]

    def totais(nome, antes, itens):
        if nome not in folhas:
            return
        p = folhas[nome]
        c.igual(f'{nome}: colunas', p.cabecalho, antes + rotulos)
        c.igual(f'{nome}: cada linha é a do servidor, na ordem', p.dados, [(a + esperado(o)) for a, o in itens])
        base = len(antes)
        for i in range(2, p.fim[0] + 1):
            fmt = {k: p.formato(i, base + j) for j, (k, _) in enumerate(medidas, 1) if p.valor(i, base + j) is not None}
            if any(v != {'taxa': '0.0%', 'media_dias': '0.0'}.get(k, 'General') for k, v in fmt.items()):
                c.certo(f'{nome}, linha {i}: formatos', False, fmt)
        c.certo(f'{nome}: contagens inteiras', all(inteiros([l[base + j] for j, (k, _) in enumerate(medidas) if k not in ('taxa', 'media_dias')]) for l in p.dados))
        c.certo(f'{nome}: diz o período, a geração e as recusadas', f"Período: {periodo} · Gerado em {resumo['Gerado em']} · Recusadas não entram." in p.notas, p.notas)
        if r['atual']['expirados']:
            n = f"{r['atual']['expirados']:,}".replace(',', '.')
            c.certo(f'{nome}: diz as expiradas', any(f'Recebidas inclui {n} expirada' in x for x in p.notas), p.notas)

    a = r['atual']
    # A tabela de bairros continua noutra folha quando não cabe: 35 linhas é o que entra numa.
    if 'Bairros' in folhas and len(r['por_bairro']) > 35:
        c.certo('Bairros: a tabela ocupa mais de uma página', len(paginas) >= 3, len(paginas))
    c.igual('Servidor: as situações somam o total', a['abertos'] + a['validacao'] + a['resolvidos'] + a['expirados'], r['total'])
    linhas = [([periodo], a)]
    if comparavel:
        ref = r['referencia']
        linhas.append(([br(ref['de']) + ('' if ref['de'] == ref['ate'] else ' a ' + br(ref['ate']))], r['anterior']))
    totais('Indicadores', ['Período'], linhas)
    if 'por_bairro' in r:
        totais('Bairros', ['Bairro'], [([b['nome'] or 'Sem bairro'], b['atual']) for b in r['por_bairro']])
    if 'por_categoria' in r:
        totais('Categorias', ['Categoria'], [([CATEGORIAS[x['categoria']]], x['atual']) for x in r['por_categoria']])
    if 'Evolução' in folhas:
        p = folhas['Evolução']
        serial = lambda d: float((dt.date.fromisoformat(d) - dt.date(1899, 12, 30)).days)
        totais('Evolução', ['De', 'Até'], [([serial(t['de']), serial(t['ate'])], t['atual']) for t in r['tendencia']])
        c.igual('Evolução: datas com formato de data', {p.formato(i, j) for i in range(2, p.fim[0] + 1) for j in (1, 2)}, {DATA})
    for nome in ('Bairros', 'Categorias', 'Evolução'):
        if nome in folhas:
            base = 2 if nome == 'Evolução' else 1
            for j, (k, rot) in enumerate(medidas):
                if k not in ('taxa', 'media_dias'):
                    c.igual(f'{nome}: {rot} soma o total', sum(l[base + j] for l in folhas[nome].dados), a[k])
    if 'Horários' in folhas:
        grade = [[0.0] * 8 for _ in DIAS]
        for h in r['horarios']:
            grade[h['dia']][h['faixa']] = float(h['atual'])
        c.igual('Horários: as 56 casas do servidor', folhas['Horários'].dados, [[d, *g] for d, g in zip(DIAS, grade)])
        c.igual('Horários: somam o total', sum(map(sum, grade)), r['total'])
        if r['atual']['expirados']:
            c.certo('Horários: diz as expiradas', any('sem confirmação' in x for x in folhas['Horários'].notas))

    imagens = [x for n in paginas for x in imagens[n]]
    if 'Ocorrências' not in folhas:
        return folhas, imagens
    # As ocorrências, contadas de novo a partir das linhas
    p = folhas['Ocorrências']
    com_ponto = 'Latitude' in p.cabecalho
    c.igual('Ocorrências: colunas', p.cabecalho, OCORRENCIAS if com_ponto else OCORRENCIAS[:7])
    if 'map' in secoes:
        c.igual('Ocorrências: coordenadas só para quem tem o Mapa', com_ponto, not sem_mapa)
    d = p.dados
    c.igual('Ocorrências: uma linha por registro', len(d), r['total'])
    c.igual('Ocorrências: nenhum protocolo repetido', len({l[0] for l in d}), len(d))
    numeros = [int(l[0].removeprefix('JO-')) for l in d]
    c.igual('Ocorrências: da mais nova para a mais antiga', numeros, sorted(numeros, reverse=True))
    c.igual('Ocorrências: data com formato de data', {p.formato(i, 2) for i in range(2, p.fim[0] + 1)}, {DATA})
    c.certo('Ocorrências: horário HH:MM', all(re.fullmatch(r'([01]\d|2[0-3]):[0-5]\d', l[2]) for l in d))
    c.certo('Ocorrências: dias até conserto só nas resolvidas', all(l[6] is None or l[5] == 'Resolvido' for l in d))
    if com_ponto:
        c.certo('Ocorrências: coordenadas em Jundiaí, como número', all(isinstance(l[7], float) and isinstance(l[8], float) and -23.4 < l[7] < -23 and -47.15 < l[8] < -46.7 for l in d))
    datas = [dia(l[1]) for l in d]
    c.certo('Ocorrências: todas no período', all(f['de'] <= x <= f['ate'] for x in datas))
    c.igual('Ocorrências por situação', Counter(SITUACOES.get(l[5], l[5]) for l in d), Counter({k: a[k] for k in SITUACOES.values() if a[k]}))
    if 'por_bairro' in r:
        por = Counter()
        for b in r['por_bairro']:
            por[b['nome'] or 'Sem bairro'] += b['atual']['recebidos']
        c.igual('Ocorrências por bairro', Counter(l[3] for l in d), por)
    if 'por_categoria' in r:
        c.igual('Ocorrências por categoria', Counter(l[4] for l in d), Counter({CATEGORIAS[x['categoria']]: x['atual']['recebidos'] for x in r['por_categoria']}))
    if 'tendencia' in r:
        c.igual('Ocorrências por intervalo', [sum(t['de'] <= x <= t['ate'] for x in datas) for t in r['tendencia']], [t['atual']['recebidos'] for t in r['tendencia']])
    if 'horarios' in r:
        casas = Counter((dt.date.fromisoformat(x).weekday(), int(l[2][:2]) // 3) for x, l in zip(datas, d))
        c.igual('Ocorrências por dia e horário', casas, Counter({(h['dia'], h['faixa']): h['atual'] for h in r['horarios'] if h['atual']}))
    resolvidas = [l[6] for l in d if l[6] is not None]
    if resolvidas and a['media_dias'] is not None:
        c.certo('Ocorrências: a média dos dias é a do servidor', abs(sum(resolvidas) / len(resolvidas) - a['media_dias']) <= 0.11, (sum(resolvidas) / len(resolvidas), a['media_dias']))
    return folhas, imagens


# A estrutura do arquivo do kit, com as diferenças de docs/admin-v1/divergencias.md (lote 08, parte B).
def conferir_kit(c, folhas, kit):
    dele, imagens, _, _ = ler_xlsx(open(os.path.join(kit, 'capturas', 'Panorama.xlsx'), 'rb').read())
    nomes = [n for n in dele if not n.startswith('Página')]
    comuns = [n for n in folhas if n in nomes]
    c.igual('Kit: as planilhas em comum, na ordem dele', comuns, [n for n in nomes if n in folhas])
    c.certo('Kit: as imagens das páginas têm o mesmo tamanho', all([medida(x) for x in v] == [(1600, 2264)] for n, v in imagens.items() if n.startswith('Página')))
    for n in comuns:
        meu, seu = folhas[n], dele[n]
        cabecalho = [x for x in meu.cabecalho if x != 'Expiradas']
        do_kit = seu.cabecalho[:len(cabecalho)] if n == 'Ocorrências' else seu.cabecalho
        c.igual(f'Kit, {n}: cabeçalho', cabecalho, do_kit)
        c.igual(f'Kit, {n}: painel congelado', meu.painel, seu.painel)
        c.igual(f'Kit, {n}: larguras', [meu.larguras[i] for i in range(1, len(cabecalho) + 1)], [seu.larguras[i] for i in range(1, len(cabecalho) + 1)])
        fmt = lambda p, j: next((p.formato(i, j) for i in range(2, p.fim[0] + 1) if p.valor(i, j) is not None), None)
        for j, x in enumerate(cabecalho, 1):
            m, s = fmt(meu, j), fmt(seu, j)
            if None not in (m, s):
                c.igual(f'Kit, {n}, {x}: formato', m, DATA if s == PRONTOS[14] else s)
    resumo = [l[0] for l in folhas['Resumo'].dados if l[0] not in ('Gerado em', 'Expiradas')]
    c.igual('Kit, Resumo: os campos', resumo, [l[0] for l in dele['Resumo'].dados])


# ===== estragos que têm de reprovar =====
def estragar(bytes_, mudar):
    entrada, saida = zipfile.ZipFile(io.BytesIO(bytes_)), io.BytesIO()
    nomes = {s.get('name'): i for i, s in enumerate(ET.fromstring(entrada.read('xl/workbook.xml')).iter(N + 'sheet'), 1)}
    feito = False
    with zipfile.ZipFile(saida, 'w', zipfile.ZIP_DEFLATED) as z:
        for n in entrada.namelist():
            antes = entrada.read(n)
            depois = mudar(n, antes.decode(), nomes) if n.endswith('.xml') else antes
            depois = depois.encode() if isinstance(depois, str) else depois
            feito |= depois != antes
            z.writestr(n, depois)
    return saida.getvalue() if feito else None


def autoteste(c, bytes_, r, pdf, folhas):
    reprova = lambda nome, falhas, feito=True: c.certo(f'Autoteste: {nome} reprova', feito and falhas, 'passou' if feito else 'o estrago não foi feito')
    def na(planilha, de, para, vezes=1):
        return lambda n, t, nomes: re.sub(de, para, t, count=vezes) if n == f'xl/worksheets/sheet{nomes[planilha]}.xml' else t
    sem = lambda planilha: lambda n, t, nomes: re.sub(rf'<sheet [^>]*name="{planilha}"[^>]*/>', '', t) if n == 'xl/workbook.xml' else t
    escrito = lambda linha, texto: na('Resumo', rf'<c r="B{linha}"([^>]*) t="s"><v>\d+</v></c>', rf'<c r="B{linha}"\1 t="inlineStr"><is><t>{texto}</t></is></c>')

    # A célula da linha 2 passa a dizer o que a mesma coluna diz noutra linha.
    def outro(coluna):
        def mudar(n, t, nomes):
            if n != f'xl/worksheets/sheet{nomes["Ocorrências"]}.xml':
                return t
            valores = re.findall(rf'<c r="{coluna}(?!1")\d+"[^>]*><v>(\d+)</v>', t)
            novo = next(v for v in valores if v != valores[0])
            return re.sub(rf'(<c r="{coluna}2"[^>]*><v>)\d+', rf'\g<1>{novo}', t)
        return mudar
    estragos = {
        'um bairro trocado no Resumo': escrito(6, 'Bairro Trocado, Outro Bairro'),
        'uma categoria trocada no Resumo': escrito(7, 'Mato alto'),
        'a situação trocada no Resumo': escrito(8, 'Em aberto'),
    } if r['filtros'].get('bairros') else {
        'sem a planilha Ocorrências': sem('Ocorrências'),
        'sem a planilha Bairros': sem('Bairros'),
        'o bairro de uma ocorrência trocado': outro('D'),
        'a categoria de uma ocorrência trocada': outro('E'),
        'a situação de uma ocorrência trocada': outro('F'),
        'uma fórmula no Resumo': na('Resumo', r'(<c r="B2"[^>]*>)<v>', r'\1<f>1+1</f><v>'),
        'um total trocado em Indicadores': na('Indicadores', r'(<c r="B2"[^>]*><v>)\d+', r'\g<1>1'),
        'um número como texto': na('Indicadores', r'<c r="B2"', '<c t="str" r="B2"'),
        'o filtro com uma linha a menos': na('Indicadores', r'(autoFilter ref="A1:[A-Z]+)\d+', r'\g<1>1'),
        'a primeira linha solta': na('Resumo', r'<pane [^>]*/>', ''),
        'uma data fora do lugar': na('Ocorrências', r'(<c r="B2"[^>]*><v>)\d+', r'\g<1>40000'),
        'uma linha sem protocolo próprio': na('Ocorrências', r'(<c r="A2"[^>]*><v>)\d+(</v></c>.*?<c r="A3"[^>]*><v>)(\d+)', r'\g<1>\g<3>\2\3'),
        'o formato da data': lambda n, t, nomes: t.replace('dd/mm/yyyy', 'mm/dd/yyyy') if n == 'xl/styles.xml' else t,
        'um texto trocado': lambda n, t, nomes: t.replace('Sem ocorrências recusadas', 'Dados simulados') if n == 'xl/sharedStrings.xml' else t,
    }
    for nome, mudar in estragos.items():
        ruim = estragar(bytes_, mudar)
        teste = Conferencia()
        try:
            if ruim:
                conferir_xlsx(teste, ruim, r)
        except Exception as e:  # não conseguir ler também reprova
            teste.falhas.append(repr(e))
        reprova(nome, teste.falhas, ruim is not None)
    if len(folhas) > 1:
        teste = Conferencia()
        conferir_pdf(teste, pdf, None, [folhas[1], folhas[0], *folhas[2:]])
        reprova('a imagem de uma página na outra', [x for x in teste.falhas if 'ponto a ponto' in x])
    mudada = bytearray(folhas[0])
    mudada[len(mudada) // 2] ^= 1
    teste = Conferencia()
    conferir_pdf(teste, pdf, None, [bytes(mudada), *folhas[1:]])
    reprova('um ponto diferente na imagem', [x for x in teste.falhas if 'ponto a ponto' in x])


def main(args):
    opcoes = dict(a[2:].split('=', 1) if '=' in a else (a[2:], '') for a in args if a.startswith('--'))
    caminhos = [a for a in args if not a.startswith('--')]
    if len(caminhos) != 3:
        sys.exit('Uso: python conferir-arquivos.py <pdf> <xlsx> <json> [--titulo=…] [--nota=…] [--sem-bairros] [--sem-ocorrencias] [--autoteste]')
    pdf, xlsx, resposta = caminhos
    with open(resposta, encoding='utf-8') as a, open(xlsx, 'rb') as b:
        r, bytes_ = json.load(a), b.read()
    c = Conferencia()
    folhas, imagens = conferir_xlsx(c, bytes_, r, opcoes.get('titulo'), opcoes.get('nota'), 'sem-bairros' in opcoes, 'sem-ocorrencias' in opcoes)
    imagens = [pontos(x) for x in imagens]
    conferir_pdf(c, pdf, {k: v for k, v in folhas['Resumo'].dados}['Relatório'], imagens)
    if os.environ.get('KIT'):
        conferir_kit(c, folhas, os.environ['KIT'])
    if 'autoteste' in opcoes:
        autoteste(c, bytes_, r, pdf, imagens)
    for f in c.falhas:
        print('FALHA', f)
    print(f'{c.total} conferências, {len(c.falhas)} falhas · {len(imagens)} páginas · {r["total"]} registros{"" if os.environ.get("KIT") else " · sem o kit"}')
    return 1 if c.falhas else 0


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main(sys.argv[1:]))
