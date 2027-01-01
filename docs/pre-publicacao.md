# Preparação da versão pública

O pacote é uma fotografia dos dados locais. A geração não publica arquivos, não executa o backend e não altera a tarefa agendada.

## Gerar e conferir

A partir da raiz do repositório, com o ambiente Python das coletas, execute após a conferência diária.

```powershell
python -m unittest discover -s scripts
python scripts/preparar_publicacao.py "../Fiscaliza Jundiaí - Niagara Rosada.html" "../Fiscaliza-Jundiai-candidato.zip" --database "CAMINHO_DO_BANCO_DE_COLETA.db"
```

O pacote padrão funciona offline e inclui o histórico no HTML. Para hospedagem HTTPS, acrescente `--web` e use outro nome de ZIP. Publique todo o conteúdo do ZIP, preservando os caminhos dos históricos, das legislaturas, das fotos e do PDF. Para o Railway, siga o [guia de implantação](railway.md). O navegador só solicita o histórico ao entrar nessa seção e confere seu SHA-256. Alterar o JS ou usar uma cópia de outro pacote impede o carregamento.

O primeiro argumento deve apontar para o HTML local com o bloco de dados snapshot. O código da interface e os demais dados vêm de frontend. Use a opção `--rebuild` para sincronizar também o HTML de trabalho depois das validações. A prévia de trabalho continua editável pelas coletas.

Extraia o ZIP em uma pasta separada. Confira index.html, o PDF eleitoral e conferencia.json. O manifesto identifica os arquivos do pacote com SHA-256. Ele não atesta a autoria do pacote. Antes de substituir uma versão anterior, confira que a execução terminou com sucesso e que o horário do manifesto corresponde à nova geração. Uma falha preserva o ZIP anterior.

## Critérios desta versão

- O processo confere receitas, pagamentos, empenhos e liquidações da Prefeitura e da Câmara para 2025 e 2026, incluindo os valores por linha. Diferenças de centavos interrompem a montagem.
- Cada ficha do catálogo precisa corresponder à impressão digital armazenada pela coleta. Para a Câmara, o preparo confere a cobertura dos identificadores e das listas. A comparação com os documentos originais pertence à rotina de registros.
- O pacote exige coletas principais sem pendência e dentro da janela operacional escolhida de 48 horas. Para fontes com data sem hora, o relógio começa à meia-noite local. Execute na hora de Brasília. A regra não atualiza o período de cobertura de edições da imprensa, planos, obras, autarquias ou proposições.
- O pacote usa uma política de conteúdo que autoriza os scripts incorporados por hash, sem requisições de dados externas. Para preservar os hashes, não reformate o HTML gerado. Os links oficiais continuam disponíveis mediante ação do visitante.
- A versão é estática. Mudanças nas fontes e correções exigem um novo pacote. O aviso de atraso usa o relógio do dispositivo e não testa se o portal está no ar.

## Antes de entrar em produção

Revisar o recorte temporal, a exposição de dados pessoais e os vínculos editoriais. Confirmar quem receberá os pedidos públicos de correção. Conferir HTTPS e cabeçalhos no endereço definitivo, testar as quatro abas e a Central de Transparência no ambiente de destino e preservar a versão anterior para reversão. Não enviar o repositório, o banco local ou os arquivos de coleta ao servidor de arquivos estáticos.

## Reprodução das conferências

Execute a partir do ambiente que guarda as evidências. O banco indicado em `--database` precisa conter o acervo da Imprensa e as sessões. É aberto somente para leitura. Os demais arquivos privados ficam em `%LOCALAPPDATA%/FiscalizaJundiai`. Nunca publique esses diretórios.

Antes de substituir o pacote, o programa reabre os manifestos das últimas coletas, recupera os arquivos temporariamente, reprocessa as linhas e confere as referências. Uma tentativa mais nova sem manifesto bloqueia a geração. Refaça primeiro as contas e depois os registros se uma coleta for interrompida. A rotina do catálogo reutiliza as quatro respostas da Prefeitura da mesma rodada, com limite operacional de uma hora entre as etapas, para evitar misturar consultas.

O processo também compara os agregados de 2003 a 2024 aos arquivos de `historico/2003-2024` e verifica o histórico da Câmara, reproduz os índices dos PDFs em `planos`, compara os registros das entidades com o acervo disponível, confere o cruzamento com a Imprensa e recalcula os repasses a partir das respostas guardadas. Não baixa arquivos faltantes na reprodução. As datas das fontes continuam independentes.

O selo de data indica a reconstituição dos dados cobertos. Os resumos editoriais, os temas, as informações eleitorais adicionais e a execução das políticas exigem verificação própria. Um pacote já distribuído não exibe tentativas posteriores. Gere outra versão depois de conferir mudanças.
