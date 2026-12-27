# CNPJ e administração indireta

O piloto cobre o primeiro quadrimestre de 2026. A captura mensal é manual e independente da rotina diária. A fila diária lê o último relatório disponível. A referência é a [API do TCESP](https://transparencia.tce.sp.gov.br/apis). A validação de dígitos segue o [manual da Receita Federal](https://www.gov.br/receitafederal/pt-br/centrais-de-conteudo/publicacoes/documentos-tecnicos/cnpj/manual-dv-cnpj.pdf/@@download/file).

1. Execute `python scripts/coletar_tce.py 2026 1` e repita para os meses 2 a 4. Respeite os limites do servidor. Os arquivos ficam na pasta privada %LOCALAPPDATA%/FiscalizaJundiai/tce. Não publique os arquivos brutos.
2. Execute `python scripts/validar_cnpj.py BANCO PREVIA_HTML`. O segundo argumento é opcional. Com ele o programa também grava o agregado em frontend/indireta.js e na prévia. Edite scripts/indireta.js para alterar a interface. O arquivo auditoria.json guarda os hashes mensais e as linhas do TCESP numeradas a partir de 1. O relatório HTML é privado.
3. Gere novamente a fila de equivalências ou aguarde a rotina diária. O indicador de CNPJ vale apenas para o contrato da primeira coluna. A coincidência da grafia alternativa continua sujeita à revisão.

O filtro de empenhos usa a data do registro municipal. Exige uma única linha Empenhado da Prefeitura com o mesmo número e exercício, data, centavos e nome normalizado. O CNPJ vem do Tribunal. Não há consulta cadastral. A confirmação adicional requer processo, valor original, nome, ausência de contrato conflitante e CNPJ adjacente na publicação. Não conclua que o pagamento ocorreu.

Os pagamentos das entidades são somas em centavos de Valor Pago por órgão e competência do arquivo, mesmo quando a emissão ocorreu antes. Não há soma consolidada. A [lista municipal](https://transparencia.jundiai.sp.gov.br/administracao-indireta/) foi complementada pela [Fundação Serra do Japi](https://serradojapi.jundiai.sp.gov.br/transparencia/). A [TVTEC](https://tvtecjundiai.com.br/afundacao/) aparece como TVE na base do Tribunal. DAE, FUMAS e CIJUN têm atalhos próprios, sem totais calculados no piloto.
