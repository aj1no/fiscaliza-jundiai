# Rodar no computador (Windows)

Não precisa de Docker nem de servidor de banco. Use o **PowerShell**.

## 1. Instalar uma vez

- [Git](https://git-scm.com/downloads/win)
- [Python 3.11 ou mais novo](https://www.python.org/downloads/). Na instalação, marque **Add python.exe to PATH**.

## 2. Baixar o projeto

```powershell
cd $HOME\Documents
git clone --branch claude/amazing-noether-0pgjxd https://github.com/aj1no/fiscaliza-jundiai.git
cd fiscaliza-jundiai\backend
python -m venv .venv
.\.venv\Scripts\python -m pip install -r requirements.txt
```

## 3. Colocar o banco

Crie a pasta `backend\data` e extraia nela o `fiscaliza.db` do zip recebido:

```powershell
mkdir data
Expand-Archive $HOME\Downloads\fiscaliza-2021-2026.zip -DestinationPath data
```

O banco tem nomes e salários de servidores. A pasta `data` é ignorada pelo Git: **não publique esse arquivo**.

## 4. Usar

Dentro de `fiscaliza-jundiai\backend`:

```powershell
.\.venv\Scripts\python -m app.cli buscar "merenda escolar" --mandato 2021-2024
.\.venv\Scripts\python -m app.cli atualizar      # traz as novidades dos sites oficiais
```

O `atualizar` grava um resumo em `data\relatorio.md`. A Câmara aparece como `erro` ou `bloqueado`, porque o site mudou ou recusa o acesso; é esperado por enquanto.

## 5. Abrir o painel

Deixe duas janelas do PowerShell abertas em `fiscaliza-jundiai\backend`:

```powershell
.\.venv\Scripts\python -m uvicorn app.main:app --port 8000
```

```powershell
.\.venv\Scripts\python -m http.server 8080 --bind 127.0.0.1 --directory ..\frontend
```

Abra <http://localhost:8080>. Para parar, tecle `Ctrl+C` em cada janela.

## 6. Continuar no Claude Code

Abra o Claude Code na pasta `fiscaliza-jundiai` e mande:

> Leia `docs/HANDOFF-CLAUDE-CODE.md` e continue a partir das pendências.

## Cópia de segurança

O único arquivo que não está no GitHub é `backend\data\fiscaliza.db`. Copie-o de vez em quando para um HD externo ou outro local privado, com o painel e as coletas parados.
