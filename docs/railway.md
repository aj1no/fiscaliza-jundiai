# Publicação e alternativa Docker

A produção no Railway usa a branch `deploy/website`. O processo de build confere o manifesto e copia os arquivos de `public` para `dist`. As instruções abaixo descrevem a alternativa em Docker para quem mantém uma instalação própria e tem as evidências de coleta. Para usar os dados já publicados, consulte o [guia da prévia](../README.pt-br.md#para-quem-desenvolve).

## Primeira publicação pela CLI

1. Extraia **Fiscaliza-Jundiai-Railway.zip** em uma pasta vazia fora do repositório. Mantenha **site.zip** fechado ao lado do Dockerfile.
2. Com a [CLI instalada](https://docs.railway.com/cli), abra o terminal nessa pasta e execute `railway login`. No painel do Railway crie um projeto com um serviço vazio ou escolha um serviço destinado ao Fiscaliza.
3. Execute `railway link` e selecione o projeto, o ambiente e o serviço. Confira com `railway status`. Execute [`railway up`](https://docs.railway.com/cli/up).
4. Quando o serviço estiver ativo, em **Settings → Networking → Public Networking**, use **Generate Domain**. Teste a página inicial, o histórico, uma legislatura e Fontes no endereço HTTPS.

## Alternativa pelo GitHub

Envie a pasta completa `railway/` ao branch que será implantado. Verifique se `site.zip` está versionado como arquivo binário normal. Em um serviço vazio, configure [Root Directory](https://docs.railway.com/guides/monorepo) como `/railway` e [Config File Path](https://docs.railway.com/config-as-code/reference) como `/railway/railway.json`, relativo à raiz do repositório. Conecte o repositório e selecione o branch correto. Gere o domínio após a implantação. Evite enviar os arquivos de trabalho locais.

## Atualizações

Após a [conferência diária](pre-publicacao.md), execute na raiz do repositório, com o banco local e o Docker disponíveis. Ajuste o caminho do banco.

```powershell
python scripts/preparar_railway.py "../Fiscaliza Jundiaí - Niagara Rosada.html" --database "CAMINHO_DO_BANCO_DE_COLETA.db"
if ($LASTEXITCODE -ne 0) { throw "Falha ao preparar o pacote" }
python scripts/validar_railway.py
```

O preparo exige as verificações da distribuição web e gera `railway/site.zip` e um novo ZIP para a CLI na pasta acima do repositório. O teste monta um contêiner temporário e confere as respostas HTTP. Se houver falha, interrompa a publicação. Confira o campo `gerado` de `/conferencia.json` antes e depois de publicar. Repita a extração e o envio pela CLI ou envie a alteração de `site.zip` ao branch conectado.

A [verificação de saúde](https://docs.railway.com/deployments/healthchecks) em `/healthz` retorna `ok` quando o servidor encontra a página. A data de atualização e a cobertura de cada base aparecem em Fontes. A coleta local não modifica o serviço já publicado. Se houver regressão, restaure a implantação anterior em **Deployments** e confira novamente a data e a navegação.
