from sqlalchemy import Column, Integer, String, Text, DateTime, ForeignKey, Float, Date, Boolean, Numeric, Index, LargeBinary, UniqueConstraint, DDL, event
from sqlalchemy.orm import relationship, declarative_base
from datetime import datetime
import enum

Base = declarative_base()

class StatusProcessamento(str, enum.Enum):
    COLETADO = "coletado"
    PROCESSADO = "processado"
    ERRO = "erro"

class DocumentoBruto(Base):
    __tablename__ = "documentos_brutos"
    id = Column(Integer, primary_key=True)
    fonte = Column(String(100), nullable=False)
    tipo_documento = Column(String(100))
    titulo = Column(String(255))
    # URL pode se repetir em dados financeiros vivos (mesmo endpoint, conteudo atualizado).
    # A deduplicacao/atualizacao deve ser controlada pelo coletor usando hash e chave natural.
    url_origem = Column(String(500), index=True)
    data_publicacao = Column(DateTime, index=True)
    # Exercicio a que o registro se refere, para dados do Portal (que nao tem data de publicacao).
    ano_referencia = Column(Integer, index=True)
    data_coleta = Column(DateTime, default=datetime.utcnow)
    formato = Column(String(20))
    # Referencia ao conteudo bruto no banco ("db:<hash>.json"). Vazio para PDF e HTML,
    # dos quais so o texto e guardado.
    caminho_arquivo = Column(String(500))
    hash_arquivo = Column(String(64), unique=True)
    hash_texto = Column(String(64))
    tamanho_bytes = Column(Integer)
    paginas = Column(Integer)
    tem_texto = Column(Boolean)
    status_processamento = Column(String(50), default="coletado")
    erro_processamento = Column(Text)
    criado_em = Column(DateTime, default=datetime.utcnow)
    atualizado_em = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow)

class DocumentoProcessado(Base):
    """Resultado do tratamento de um documento. O texto fica em documento_paginas."""
    __tablename__ = "documentos_processados"
    id = Column(Integer, primary_key=True)
    documento_bruto_id = Column(Integer, ForeignKey("documentos_brutos.id"), index=True)
    tema_principal = Column(String(100), index=True)
    confianca = Column(Float) # Anteriormente confianca_classificacao
    status = Column(String(50))
    criado_em = Column(DateTime, default=datetime.utcnow)

    documento_bruto = relationship("DocumentoBruto")


class DocumentoPagina(Base):
    """Unica copia do texto extraido, uma linha por pagina."""
    __tablename__ = "documento_paginas"
    id = Column(Integer, primary_key=True)
    documento_id = Column(Integer, ForeignKey("documentos_brutos.id"), nullable=False)
    pagina = Column(Integer, nullable=False)
    texto = Column(Text, nullable=False)

    __table_args__ = (
        UniqueConstraint("documento_id", "pagina", name="uq_documento_paginas_documento_pagina"),
    )


# Indice de busca textual. "content=" faz o FTS5 ler o texto da propria tabela, sem duplicar;
# os gatilhos mantem o indice em dia.
for _ddl in (
    """CREATE VIRTUAL TABLE IF NOT EXISTS documento_paginas_fts USING fts5(
        texto, content='documento_paginas', content_rowid='id',
        tokenize='unicode61 remove_diacritics 2')""",
    """CREATE TRIGGER IF NOT EXISTS documento_paginas_ai AFTER INSERT ON documento_paginas BEGIN
        INSERT INTO documento_paginas_fts(rowid, texto) VALUES (new.id, new.texto);
    END""",
    """CREATE TRIGGER IF NOT EXISTS documento_paginas_ad AFTER DELETE ON documento_paginas BEGIN
        INSERT INTO documento_paginas_fts(documento_paginas_fts, rowid, texto)
        VALUES ('delete', old.id, old.texto);
    END""",
    """CREATE TRIGGER IF NOT EXISTS documento_paginas_au AFTER UPDATE ON documento_paginas BEGIN
        INSERT INTO documento_paginas_fts(documento_paginas_fts, rowid, texto)
        VALUES ('delete', old.id, old.texto);
        INSERT INTO documento_paginas_fts(rowid, texto) VALUES (new.id, new.texto);
    END""",
):
    event.listen(DocumentoPagina.__table__, "after_create", DDL(_ddl).execute_if(dialect="sqlite"))


class ConteudoBruto(Base):
    """Respostas originais do Portal (JSON/CSV), compactadas com gzip."""
    __tablename__ = "conteudos_brutos"
    referencia = Column(String(100), primary_key=True)
    conteudo_gzip = Column(LargeBinary, nullable=False)
    tamanho_original = Column(Integer, nullable=False)


class SchemaVersao(Base):
    __tablename__ = "schema_versao"
    versao = Column(Integer, primary_key=True)


class Mandato(Base):
    __tablename__ = "mandatos"
    id = Column(Integer, primary_key=True)
    inicio = Column(Date, nullable=False, unique=True)
    fim = Column(Date, nullable=False)
    prefeito = Column(String(255))
    legislatura = Column(String(50))


class ProgressoHistorico(Base):
    """Blocos da carga historica ja concluidos, para retomar de onde parou."""
    __tablename__ = "progresso_historico"
    fonte = Column(String(50), primary_key=True)
    ano = Column(Integer, primary_key=True)
    concluido_em = Column(DateTime, default=datetime.utcnow)


class Execucao(Base):
    """Relatorio de cada rodada, para comparar com a seguinte."""
    __tablename__ = "execucoes"
    id = Column(Integer, primary_key=True)
    criado_em = Column(DateTime, default=datetime.utcnow)
    relatorio_json = Column(Text, nullable=False)


class LogColeta(Base):
    __tablename__ = "logs_coleta"
    id = Column(Integer, primary_key=True)
    fonte = Column(String(100)) # Anteriormente coletor
    status = Column(String(50))
    mensagem = Column(Text)
    criado_em = Column(DateTime, default=datetime.utcnow) # Anteriormente data_inicio

# Mantendo as outras tabelas se necessário, mas ajustando nomes de timestamps se houver
class Entidade(Base):
    __tablename__ = "entidades"
    id = Column(Integer, primary_key=True)
    tipo = Column(String(50), index=True)
    nome = Column(String(255), unique=True)
    metadados = Column(Text)

class DocumentoEntidade(Base):
    __tablename__ = "documento_entidades"
    id = Column(Integer, primary_key=True)
    documento_id = Column(Integer, ForeignKey("documentos_processados.id"))
    entidade_id = Column(Integer, ForeignKey("entidades.id"))
    valor_extraido = Column(String(255))


class EntidadeExtraida(Base):
    __tablename__ = "entidades_extraidas"
    id = Column(Integer, primary_key=True)
    documento_processado_id = Column(Integer, ForeignKey("documentos_processados.id"), index=True)
    tipo_entidade = Column(String(80), index=True)
    valor = Column(String(255), index=True)
    contexto = Column(Text)
    confianca = Column(Float)
    criado_em = Column(DateTime, default=datetime.utcnow)

    documento_processado = relationship("DocumentoProcessado")


class Vereador(Base):
    __tablename__ = "vereadores"
    id = Column(Integer, primary_key=True, autoincrement=False)  # codigo do parlamentar na Camara
    nome = Column(String(255), nullable=False)
    nome_completo = Column(String(255), nullable=False)
    partido = Column(String(50))
    cod_autor = Column(Integer)
    em_exercicio = Column(Boolean, nullable=False, default=False)
    url_foto = Column(String(500))
    url_origem = Column(String(500))

    mandatos = relationship("VereadorMandato", order_by="VereadorMandato.ordem", cascade="all, delete-orphan")
    filiacoes = relationship("VereadorFiliacao", order_by="VereadorFiliacao.ordem", cascade="all, delete-orphan")
    comissoes = relationship("VereadorComissao", order_by="VereadorComissao.ordem", cascade="all, delete-orphan")


class VereadorMandato(Base):
    __tablename__ = "vereadores_mandatos"
    vereador_id = Column(Integer, ForeignKey("vereadores.id"), primary_key=True)
    ordem = Column(Integer, primary_key=True)
    legislatura = Column(Integer)
    inicio = Column(Date)
    fim = Column(Date)
    natureza = Column(String(50))
    votos = Column(Integer)


class VereadorFiliacao(Base):
    __tablename__ = "vereadores_filiacoes"
    vereador_id = Column(Integer, ForeignKey("vereadores.id"), primary_key=True)
    ordem = Column(Integer, primary_key=True)
    partido = Column(String(50))
    inicio = Column(Date)
    fim = Column(Date)


class VereadorComissao(Base):
    __tablename__ = "vereadores_comissoes"
    vereador_id = Column(Integer, ForeignKey("vereadores.id"), primary_key=True)
    ordem = Column(Integer, primary_key=True)
    comissao = Column(String(255))
    cargo = Column(String(100))
    inicio = Column(Date)
    fim = Column(Date)


class Sessao(Base):
    __tablename__ = "sessoes"
    id = Column(Integer, primary_key=True, autoincrement=False)
    titulo = Column(String(255))
    tipo = Column(String(80))
    numero = Column(Integer)
    data = Column(Date, nullable=False, index=True)
    url_origem = Column(String(500))
    url_video = Column(String(500))
    completa = Column(Boolean, nullable=False, default=False)  # falso se faltou ler algum voto


class Presenca(Base):
    __tablename__ = "presencas"
    sessao_id = Column(Integer, ForeignKey("sessoes.id"), primary_key=True)
    vereador_id = Column(Integer, ForeignKey("vereadores.id"), primary_key=True, index=True)
    fase = Column(String(20), primary_key=True)  # abertura, ordem_dia, encerramento
    situacao = Column(String(30), nullable=False)  # presente, falta, ausencia_justificada

    vereador = relationship("Vereador")


class Proposicao(Base):
    __tablename__ = "proposicoes"
    id = Column(String(40), primary_key=True)  # materia-codigo ou emenda-codigo
    materia_id = Column(String(40), index=True)  # nas emendas, a materia emendada
    tipo = Column(String(100), nullable=False, index=True)
    titulo = Column(String(255))
    ementa = Column(Text)
    numero = Column(Integer)
    ano = Column(Integer, index=True)
    data_apresentacao = Column(Date, index=True)
    situacao = Column(String(255))
    data_situacao = Column(Date)
    em_tramitacao = Column(Boolean, index=True)
    norma = Column(String(100))
    url_norma = Column(String(500))
    url_origem = Column(String(500))
    texto_busca = Column(Text)

    autorias = relationship("Autoria", order_by="Autoria.ordem", cascade="all, delete-orphan")


class Autoria(Base):
    __tablename__ = "autorias"
    proposicao_id = Column(String(40), ForeignKey("proposicoes.id"), primary_key=True)
    ordem = Column(Integer, primary_key=True)
    nome = Column(Text, nullable=False)
    vereador_id = Column(Integer, ForeignKey("vereadores.id"), index=True)  # nulo: prefeito, comissao, mesa
    principal = Column(Boolean)  # nulo: o site nao informa


class Votacao(Base):
    __tablename__ = "votacoes"
    id = Column(String(60), primary_key=True)  # sessao-fase-ordem
    sessao_id = Column(Integer, ForeignKey("sessoes.id"), nullable=False, index=True)
    fase = Column(String(20), nullable=False)
    cod_ordem = Column(Integer, nullable=False)
    cod_materia = Column(Integer)
    proposicao_id = Column(String(40), index=True)  # sem chave: a materia pode ser anterior ao acervo
    titulo = Column(String(255))
    ementa = Column(Text)
    resultado = Column(String(100))
    nominal = Column(Boolean, nullable=False)
    votos_registrados = Column(Integer, nullable=False, default=0)  # zero se ninguem chegou a votar

    sessao = relationship("Sessao")
    votos = relationship("Voto", back_populates="votacao")


class Voto(Base):
    __tablename__ = "votos"
    votacao_id = Column(String(60), ForeignKey("votacoes.id"), primary_key=True)
    vereador_id = Column(Integer, ForeignKey("vereadores.id"), primary_key=True, index=True)
    voto = Column(String(30), nullable=False)

    votacao = relationship("Votacao", back_populates="votos")
    vereador = relationship("Vereador")


class Secretaria(Base):
    __tablename__ = "secretarias"
    id = Column(Integer, primary_key=True)
    nome = Column(String(255), nullable=False)
    nome_normalizado = Column(String(255), unique=True, index=True, nullable=False)
    criado_em = Column(DateTime, default=datetime.utcnow)


class Despesa(Base):
    __tablename__ = "despesas"
    id = Column(Integer, primary_key=True)
    fonte_documento_id = Column(Integer, ForeignKey("documentos_brutos.id"), index=True)
    ano = Column(Integer, index=True)
    secretaria = Column(String(255), index=True)
    fornecedor = Column(String(255))
    cnpj = Column(String(32))
    objeto = Column(Text)
    valor_empenhado = Column(Numeric(18, 2))
    valor_liquidado = Column(Numeric(18, 2))
    valor_pago = Column(Numeric(18, 2))
    data_referencia = Column(DateTime)
    url_origem = Column(String(500))
    criado_em = Column(DateTime, default=datetime.utcnow)

    fonte_documento = relationship("DocumentoBruto")


class Fornecedor(Base):
    """O Portal nao informa CNPJ: nomes escritos de formas diferentes ficam separados."""
    __tablename__ = "fornecedores"
    id = Column(String(255), primary_key=True)
    nome = Column(String(255), nullable=False)
    nome_normalizado = Column(String(255), nullable=False, index=True)


class Licitacao(Base):
    __tablename__ = "licitacoes"
    id = Column(String(40), primary_key=True)  # ano-modalidade-numero
    documento_id = Column(Integer, ForeignKey("documentos_brutos.id"), index=True)
    ano = Column(Integer, nullable=False, index=True)
    numero = Column(Integer, nullable=False)
    codigo_modalidade = Column(Integer, nullable=False, index=True)
    modalidade = Column(String(120))
    objeto = Column(Text)
    registro_preco = Column(Boolean)
    url_origem = Column(String(500))
    texto_busca = Column(Text)


class Contrato(Base):
    """Uma linha por contrato, com os valores oficiais do Portal."""
    __tablename__ = "contratos"
    id = Column(String(40), primary_key=True)  # ano-tipo-numero
    documento_id = Column(Integer, ForeignKey("documentos_brutos.id"), index=True)
    ano = Column(Integer, nullable=False, index=True)
    tipo = Column(Integer, nullable=False)
    numero = Column(Integer, nullable=False)
    fornecedor_id = Column(String(255), ForeignKey("fornecedores.id"), nullable=False, index=True)
    objeto = Column(Text)
    # Vazio quando a licitacao e de um ano que nao foi coletado; ano e numero ficam guardados.
    licitacao_id = Column(String(40), ForeignKey("licitacoes.id"), index=True)
    licitacao_ano = Column(Integer)
    licitacao_numero = Column(Integer)
    modalidade = Column(String(120))
    processo_sei = Column(String(60))
    data_assinatura = Column(Date, index=True)
    data_fim_prevista = Column(Date)
    data_prorrogacao = Column(Date)
    valor_original = Column(Numeric(18, 2))
    valor_atual = Column(Numeric(18, 2))
    valor_empenhado = Column(Numeric(18, 2))
    saldo_a_empenhar = Column(Numeric(18, 2))
    gestores = Column(Text)
    fiscais = Column(Text)
    url_origem = Column(String(500))
    texto_busca = Column(Text)

    documento = relationship("DocumentoBruto")
    fornecedor = relationship("Fornecedor")
    licitacao = relationship("Licitacao")
    secretarias = relationship("ContratoSecretaria", order_by="ContratoSecretaria.codigo_secretaria", viewonly=True)
    aditivos = relationship("ContratoAditivo", order_by="ContratoAditivo.ordem", viewonly=True)
    empenhos = relationship("Empenho", order_by="[Empenho.ano, Empenho.numero]", viewonly=True)


class ContratoSecretaria(Base):
    __tablename__ = "contratos_secretarias"
    contrato_id = Column(String(40), ForeignKey("contratos.id"), primary_key=True)
    codigo_secretaria = Column(Integer, primary_key=True, index=True)
    secretaria = Column(String(255))


class ContratoAditivo(Base):
    __tablename__ = "contratos_aditivos"
    contrato_id = Column(String(40), ForeignKey("contratos.id"), primary_key=True)
    ordem = Column(Integer, primary_key=True)
    data = Column(Date)
    descricao = Column(Text)
    valor = Column(Numeric(18, 2))
    novo_fim = Column(Date)


class Empenho(Base):
    """Empenhos ligados a contratos. Valor negativo e estorno."""
    __tablename__ = "empenhos"
    id = Column(String(40), primary_key=True)  # ano-numero
    contrato_id = Column(String(40), ForeignKey("contratos.id"), nullable=False, index=True)
    documento_id = Column(Integer, ForeignKey("documentos_brutos.id"), index=True)
    ano = Column(Integer, nullable=False, index=True)
    numero = Column(Integer, nullable=False)
    data = Column(Date)
    codigo_secretaria = Column(Integer, index=True)
    codigo_natureza = Column(Integer)
    natureza = Column(String(255))
    observacao = Column(Text)
    valor = Column(Numeric(18, 2))


class Receita(Base):
    __tablename__ = "receitas"
    id = Column(Integer, primary_key=True)
    fonte_documento_id = Column(Integer, ForeignKey("documentos_brutos.id"), index=True)
    ano = Column(Integer, index=True)
    classificacao = Column(String(255), index=True)
    descricao = Column(Text)
    valor_orcado = Column(Numeric(18, 2))
    valor_arrecadado = Column(Numeric(18, 2))
    percentual = Column(Numeric(12, 6))
    data_referencia = Column(DateTime)
    url_origem = Column(String(500))
    criado_em = Column(DateTime, default=datetime.utcnow)

    fonte_documento = relationship("DocumentoBruto")


class ServidorRemuneracao(Base):
    __tablename__ = "servidores_remuneracao"
    id = Column(Integer, primary_key=True)
    fonte_documento_id = Column(Integer, ForeignKey("documentos_brutos.id"), index=True)
    ano = Column(Integer)
    mes = Column(Integer)
    codigo_funcionario = Column(String(50))
    nome_funcionario = Column(String(255), index=True)
    secretaria = Column(String(255), index=True)
    cargo = Column(String(255))
    provimento = Column(String(120))
    carga_horaria = Column(String(40))
    data_admissao = Column(DateTime)
    valor_total_venc = Column(Numeric(18, 2))
    valor_total_mes = Column(Numeric(18, 2))
    valor_salario_base = Column(Numeric(18, 2))
    data_atualizacao = Column(DateTime)
    criado_em = Column(DateTime, default=datetime.utcnow)

    fonte_documento = relationship("DocumentoBruto")

    # Sao dezenas de milhares de linhas por ano: so os indices que as consultas usam.
    __table_args__ = (Index("ix_servidores_remuneracao_ano_mes", "ano", "mes"),)

    @property
    def url_origem(self):
        return self.fonte_documento.url_origem if self.fonte_documento else None


class ColetaSnapshot(Base):
    __tablename__ = "coleta_snapshots"
    id = Column(Integer, primary_key=True)
    fonte = Column(String(100), index=True, nullable=False)
    categoria = Column(String(100), index=True, nullable=False)
    tipo_documento = Column(String(100), index=True)
    ano = Column(Integer, index=True)
    mes = Column(Integer, index=True)
    data_inicio = Column(Date)
    data_fim = Column(Date)
    granularidade = Column(String(20), default="anual")
    endpoint = Column(String(500))
    parametros = Column(Text)
    status_code = Column(Integer)
    coleta_completa = Column(Boolean, default=False)
    registros_encontrados = Column(Integer)
    registros_coletados = Column(Integer)
    registros_novos = Column(Integer, default=0)
    registros_atualizados = Column(Integer, default=0)
    limite_aplicado = Column(Integer)
    total_itens_informado = Column(Integer)
    hash_conteudo = Column(String(64), index=True)
    nivel_confiabilidade = Column(String(40), default="parcial")
    motivo_incompletude = Column(Text)
    observacoes = Column(Text)
    criado_em = Column(DateTime, default=datetime.utcnow, index=True)


class RawPortalResponse(Base):
    __tablename__ = "raw_portal_responses"
    id = Column(Integer, primary_key=True)
    fonte = Column(String(100), default="portal_transparencia", index=True, nullable=False)
    modulo = Column(String(120), index=True, nullable=False)
    url_visual = Column(String(500))
    url_real = Column(String(500))
    metodo = Column(String(10))
    parametros_json = Column(Text)
    ano = Column(Integer, index=True)
    mes = Column(Integer, index=True)
    mes_inicial = Column(Integer)
    mes_final = Column(Integer)
    data_inicio = Column(Date)
    data_fim = Column(Date)
    granularidade = Column(String(20), default="anual")
    status_http = Column(Integer)
    content_type = Column(String(120))
    tamanho_bytes = Column(Integer)
    hash_conteudo = Column(String(64), index=True)
    caminho_arquivo = Column(String(500))
    conteudo_texto = Column(Text)
    data_coleta = Column(DateTime, default=datetime.utcnow, index=True)
    passou_validacao = Column(Boolean, default=False)
    status_validacao = Column(String(80))
    motivo_rejeicao = Column(Text)
    tem_template_html = Column(Boolean, default=False)
    tem_dados_tabulares = Column(Boolean, default=False)
    tem_total_geral = Column(Boolean, default=False)
    possui_hierarquia = Column(Boolean, default=False)
    seguro_para_indicador = Column(Boolean, default=False)
    observacoes = Column(Text)

    __table_args__ = (
        Index('ix_raw_portal_responses_ano_mes', 'ano', 'mes'),
    )


class DespesaNormalizada(Base):
    __tablename__ = "despesas_normalizadas"
    id = Column(Integer, primary_key=True)
    raw_response_id = Column(Integer, ForeignKey("raw_portal_responses.id"), index=True)
    ano = Column(Integer, index=True)
    mes = Column(Integer, index=True)
    mes_inicial = Column(Integer)
    mes_final = Column(Integer)
    data_inicio = Column(Date)
    data_fim = Column(Date)
    granularidade = Column(String(20), default="mensal")
    secretaria = Column(String(255), index=True)
    funcao = Column(String(120))
    subfuncao = Column(String(120))
    programa = Column(String(120))
    projeto = Column(String(120))
    elemento = Column(String(120))
    fonte_recurso = Column(String(120))
    fornecedor = Column(String(255))
    valor_empenhado = Column(Numeric(18, 2))
    valor_liquidado = Column(Numeric(18, 2))
    valor_pago = Column(Numeric(18, 2))
    data_referencia = Column(DateTime)
    fonte_url = Column(String(500))
    hash_registro = Column(String(64), index=True)
    nivel_confiabilidade = Column(String(40), default="parcial")
    observacoes = Column(Text)
    criado_em = Column(DateTime, default=datetime.utcnow)

    raw_response = relationship("RawPortalResponse")

    __table_args__ = (
        Index('ix_despesas_normalizadas_ano_mes', 'ano', 'mes'),
    )


class ReceitaNormalizada(Base):
    __tablename__ = "receitas_normalizadas"
    id = Column(Integer, primary_key=True)
    raw_response_id = Column(Integer, ForeignKey("raw_portal_responses.id"), index=True)
    ano = Column(Integer, index=True)
    mes = Column(Integer, index=True)
    mes_inicial = Column(Integer)
    mes_final = Column(Integer)
    data_inicio = Column(Date)
    data_fim = Column(Date)
    granularidade = Column(String(20), default="mensal")
    categoria = Column(String(120))
    origem = Column(String(120))
    especie = Column(String(120))
    rubrica = Column(String(120), index=True)
    descricao = Column(Text)
    valor_previsto = Column(Numeric(18, 2))
    valor_arrecadado = Column(Numeric(18, 2))
    data_referencia = Column(DateTime)
    fonte_url = Column(String(500))
    hash_registro = Column(String(64), index=True)
    possui_total_geral = Column(Boolean, default=False)
    nivel_confiabilidade = Column(String(40), default="parcial")
    observacoes = Column(Text)
    criado_em = Column(DateTime, default=datetime.utcnow)

    raw_response = relationship("RawPortalResponse")

    __table_args__ = (
        Index('ix_receitas_normalizadas_ano_mes', 'ano', 'mes'),
    )


class IndicadorFinanceiroMensal(Base):
    __tablename__ = "indicadores_financeiros_mensais"
    id = Column(Integer, primary_key=True)
    ano = Column(Integer, index=True, nullable=False)
    mes = Column(Integer, index=True, nullable=False)
    mes_inicial = Column(Integer)
    mes_final = Column(Integer)
    data_inicio = Column(Date)
    data_fim = Column(Date)
    granularidade = Column(String(20), default="mensal")
    modulo = Column(String(120), index=True, nullable=False)
    secretaria = Column(String(255), index=True)
    valor_empenhado_coletado = Column(Numeric(18, 2))
    valor_liquidado_coletado = Column(Numeric(18, 2))
    valor_pago_coletado = Column(Numeric(18, 2))
    valor_previsto_coletado = Column(Numeric(18, 2))
    valor_arrecadado_coletado = Column(Numeric(18, 2))
    total_empenhado = Column(Numeric(18, 2))
    total_liquidado = Column(Numeric(18, 2))
    total_pago = Column(Numeric(18, 2))
    total_arrecadado = Column(Numeric(18, 2))
    totais_consolidados = Column(Boolean, default=False)
    nivel_confiabilidade = Column(String(40), default="parcial")
    fonte_snapshot_id = Column(Integer, ForeignKey("coleta_snapshots.id"), index=True)
    observacoes = Column(Text)
    data_atualizacao = Column(DateTime, default=datetime.utcnow)

    fonte_snapshot = relationship("ColetaSnapshot")

    __table_args__ = (
        Index('ix_indicadores_financeiros_mensais_ano_mes_modulo', 'ano', 'mes', 'modulo'),
    )


class DespesaMensal(Base):
    """Despesa de cada mes por secretaria. Fica a parte para nunca se somar ao valor do ano inteiro."""
    __tablename__ = "despesas_mensais"
    ano = Column(Integer, primary_key=True)
    mes = Column(Integer, primary_key=True)
    codigo_secretaria = Column(Integer, primary_key=True)
    secretaria = Column(String(255), nullable=False)
    valor_empenhado = Column(Numeric(18, 2), nullable=False)
    valor_liquidado = Column(Numeric(18, 2), nullable=False)
    valor_pago = Column(Numeric(18, 2), nullable=False)
    coletado_em = Column(DateTime, nullable=False, default=datetime.utcnow)


class ReconciliacaoFinanceira(Base):
    __tablename__ = "reconciliacao_financeira"
    id = Column(Integer, primary_key=True)
    ano = Column(Integer, index=True, nullable=False)
    mes = Column(Integer, index=True)
    mes_inicial = Column(Integer)
    mes_final = Column(Integer)
    data_inicio = Column(Date)
    data_fim = Column(Date)
    granularidade = Column(String(20), default="anual")
    modulo = Column(String(120), index=True, nullable=False)
    valor_mensal_coletado = Column(Numeric(18, 2))
    valor_anual_por_soma_mensal = Column(Numeric(18, 2))
    valor_total_oficial = Column(Numeric(18, 2))
    diferenca_absoluta = Column(Numeric(18, 2))
    diferenca_percentual = Column(Numeric(12, 6))
    status = Column(String(40), index=True)
    observacoes = Column(Text)
    data_reconciliacao = Column(DateTime, default=datetime.utcnow)

    __table_args__ = (
        Index('ix_reconciliacao_financeira_ano_mes_modulo', 'ano', 'mes', 'modulo'),
    )


# Todo documento e indicador ja com o mandato correspondente, calculado pela data.
for _ddl in (
    """CREATE VIEW IF NOT EXISTS vw_documentos_mandato AS
       SELECT d.*, m.legislatura AS mandato, m.prefeito
       FROM documentos_brutos d
       LEFT JOIN mandatos m
         ON coalesce(date(d.data_publicacao), d.ano_referencia || '-01-01') BETWEEN m.inicio AND m.fim""",
    """CREATE VIEW IF NOT EXISTS vw_indicadores_mandato AS
       SELECT i.*, m.legislatura AS mandato, m.prefeito
       FROM indicadores_financeiros_mensais i
       LEFT JOIN mandatos m
         ON printf('%d-%02d-01', i.ano, i.mes) BETWEEN m.inicio AND m.fim""",
):
    event.listen(Base.metadata, "after_create", DDL(_ddl.replace("%", "%%")).execute_if(dialect="sqlite"))
