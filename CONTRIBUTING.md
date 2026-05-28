# Guia de Contribuição - Fiscaliza Jundiaí

Obrigado por se interessar em contribuir com o **Fiscaliza Jundiaí**! Este é um projeto de código aberto voltado para a transparência cívica e fiscalização de dados públicos. 

Para manter o repositório limpo, organizado e profissional, siga as diretrizes abaixo.

---

## Como Começar

### 1. Clonar o Repositório
Faça o fork do projeto na sua conta do GitHub e depois clone localmente:
```bash
git clone https://github.com/SEU_USUARIO/fiscaliza-jundiai.git
cd fiscaliza-jundiai
```

### 2. Configurar o Ambiente de Desenvolvimento
O projeto utiliza Docker e Docker Compose para orquestrar os serviços (Backend FastAPI, PostgreSQL, Redis, Celery Worker e Frontend Nginx).

1. Crie o arquivo de variáveis de ambiente a partir do exemplo:
   - **Bash**:
     ```bash
     cp .env.example .env
     ```
   - **PowerShell**:
     ```powershell
     Copy-Item .env.example .env
     ```
2. Abra o arquivo `.env` e configure as credenciais necessárias (ex: `ADMIN_TOKEN`, `GEMINI_API_KEY`).
3. Inicie os containers com Docker Compose:
   ```bash
   docker compose up --build -d
   ```

---

## Como Rodar os Testes e Validações

Antes de enviar qualquer alteração, certifique-se de que a validação de sintaxe e os testes passam localmente.

### 1. Validar Sintaxe (Compilação Básica)
```bash
docker compose run --rm backend python -m compileall app
```

### 2. Executar Testes Unitários
```bash
docker compose run --rm backend python -m unittest discover -s tests
```

---

## Padrão de Branches

Para manter a organização do histórico de desenvolvimento, utilize o seguinte padrão para nomear suas ramificações (branches):

- `feat/nome-da-funcionalidade` - para novas implementações.
- `fix/nome-do-bug` - para correções de problemas/bugs.
- `docs/nome-da-documentacao` - para melhorias ou adições na documentação.
- `chore/nome-da-tarefa` - para atualizações de dependências, CI/CD ou manutenção de arquivos de configuração.

Crie sua branch a partir da ramificação estável principal (`main`):
```bash
git checkout -b feat/nova-busca-por-data
```

---

## Higiene de Commits (Conventional Commits)

Nós seguimos a especificação [Conventional Commits](https://www.conventionalcommits.org/) para manter as mensagens de commit padronizadas e legíveis para recrutadores e outros desenvolvedores.

Cada mensagem de commit deve seguir o formato: `<tipo>: <descrição curta em letras minúsculas>`

### Principais Tipos Utilizados:
- **`feat`**: Introduz uma nova funcionalidade no sistema.
- **`fix`**: Corrige um bug ou comportamento incorreto.
- **`docs`**: Alterações exclusivas em documentações (como README.md ou arquivos em `docs/`).
- **`test`**: Criação ou ajuste de testes automatizados (unitários ou integração).
- **`chore`**: Mudanças que não alteram o código de produção ou de testes (como `.gitignore`, dependências ou CI).

### Exemplos Práticos:
- `feat: add gold dashboard endpoint`
- `fix: prevent duplicated silver expenses`
- `test: add reconciliation tests`
- `docs: update transparency data architecture`
- `chore: configure github actions ci`

*Dica: Evite commits gigantescos. Divida suas implementações em partes menores e faça commits incrementais com mensagens descritivas.*

---

## Como Abrir um Pull Request (PR)

1. Envie suas alterações para o seu repositório remoto (fork):
   ```bash
   git push origin feat/nova-busca-por-data
   ```
2. Acesse o repositório principal no GitHub e você verá um aviso sugerindo criar um Pull Request.
3. Preencha o template do Pull Request que será gerado automaticamente. Certifique-se de:
   - Fornecer uma descrição clara das modificações;
   - Marcar o tipo de alteração;
   - Confirmar que rodou os testes locais e todos passaram com sucesso.
4. Aguarde a revisão técnica e o resultado do fluxo de CI (GitHub Actions).
