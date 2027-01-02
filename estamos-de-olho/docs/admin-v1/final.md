# Admin V1 · Resumo final

Painel administrativo do Juntos de Olho, feito a partir do Kit Administrativo V1 e ligado ao banco real.

- **Branch:** `feat/app-simples`. Os lotes 01 a 05 foram ao GitHub em 25/12/2026 (`e30abe9`), e os lotes 06 a 11, em 02/01/2027, no PR 3.
- **O painel não está no ar**, e nenhum banco remoto foi alterado. O banco local de uso recebeu `1100`, `1110` e `1120` em 02/01/2027, com cópia antes, e está na `1120`; os dados não mudaram.
- **Companheiros deste documento:** `levantamento.md` (decisões D1 a D24), `divergencias.md` (o que é diferente do kit, e por quê), `pendencias.md` (o que falta) e `implantacao.md` (como pôr no ar).

## O que foi feito

| Lote | Entrega | Commits |
|---|---|---|
| 01 | Modelo da equipe, auditoria que só acrescenta, protocolo, pilha descartável | `2483140`..`96e639c` |
| 02 | Entrada, segunda etapa, permissões por área, equipe, histórico | `e9decbb`..`57a8059` |
| 03 | Filtros comuns, Visão geral, Mapa, exportações | `21ed659`..`bde6385` |
| 04 | Central de ocorrências, ficha, notas, fotos | `7b12fb9`..`555c439` |
| 05 | Moderação, decisões, penalidades, deslocamentos, devolução | `6c13089`..`99336ea` |
| 06 | Comunidade, perfil, emblemas | `6348d52`..`7b00798` |
| 07 | Estatísticas e recorrências | `f3929be`..`184c6c0` |
| 08 | Central de Relatórios, PDF e Excel | `64e340c`..`7ea0f01` |
| 09 | Configurações, metas, versões | `25f6b6c`..`19a19e8` |
| 10 | Administradores, "Ver como", histórico completo | `d882043`..`a22ebd4` |
| 11 | Volume, desempenho, estados extremos, provas e documentos | a partir de `5508c24` |

São 32 migrações novas, cada uma com a sua reversão. Nenhuma migração antiga foi editada, e os testes do app do morador (pgTAP 00 a 39) não mudaram para acomodar o painel.

## Cobertura

As tabelas de requisitos estão em `levantamento.md`, seção 3.

| Requisito | Resultado |
|---|---|
| Capturas 01 a 38, no tema do kit | 38 iguais fora das regiões declaradas em `divergencias.json` |
| As mesmas no outro tema | 34 iguais. 01, 05, 06 e 35 não têm par aprovado: a prova ainda não tem os ajustes delas (`pendencias.md`) |
| Cenários E1 a E8 | passaram |
| T1 a T10, requisitos transversais | cobertos pelos testes indicados no levantamento |
| T11, licenças | parcial: falta listar o que vem dentro do ExcelJS |
| T12, app do morador | ver "App do morador" |

## Provas finais

Rodadas em 01 e 02/01/2027 na pilha descartável, com a semente do kit e o relógio em 22/12/2026 15h30 onde a prova pede.

| Comando, em `web/` | Resultado |
|---|---|
| `npm test` | 2.275 passam, 2 pulados |
| `npm run build` | passou |
| `admin-v1:sem-atalhos` | nenhum atalho de simulação nem chave de serviço |
| `admin-v1:conferir-kit` | cópias iguais às do kit |
| pgTAP inteiro | 72 arquivos, 5.810 testes |
| `admin-v1:reversao` | 32 migrações revertidas e reaplicadas, banco igual ao retrato |
| `admin-v1:e1` a `e8` | 1.871, 129, 170, 158, 88, 53, 1.368 e 242 conferências, 0 falhas |
| Concorrência: nota, decisão, equipe, penalidade, metas | passaram |

- A reversão foi repetida no fim, com o pgTAP inteiro dentro dela, e passou.
- A prova de penalidades falhou uma vez, e a causa era a própria prova (`pendencias.md`, lote 11). Corrigida, passou: 61 conferências.

### Desempenho

Com 100 mil ocorrências, 300 mil relatos e 12 mil contas, no computador de desenvolvimento: 63 de 106 leituras ficam abaixo de 500 ms, e a pior leva 3,9 s. **A meta do plano, todas abaixo de 500 ms, não foi atingida nesse volume.** Antes do lote 11, eram 37, e 12 passavam do limite de 8 s. Com a semente, de 12.818 ocorrências, as leituras ficam em até 0,3 s. Tabelas em `provas/explain/resumo.md`.

### App do morador

Rodado em 02/01/2027 no banco local de uso, na migração `1000`; as contagens de contas, ocorrências e relatos ficaram como antes.

| Comando, em `web/` | Resultado |
|---|---|
| `v5:conferir-kit` | 87 arquivos conferidos |
| `v5:estados`, `v5:fluxo` | 40 e 27 conferências, todas passaram |
| `v5:final` | 253 conferências passaram; **15 pares passam do teto de imagem**, os mesmos de 31/12/2026, por diferença de suavização de letra (`pendencias.md`, R106) |
| `teste:presenca`, `mapa`, `fotos`, `emblemas`, `admin-mfa` | passaram |

Com as migrações do lote 11, o app do morador foi provado só pelo pgTAP, na pilha descartável.

### Tamanho, comprimido

| Parte | KB |
|---|---|
| App do morador: entrada, com o código comum | 111 de código, 33 de estilo |
| Painel: entrada, com o código comum | 180 de código, 17 de estilo |
| Mapa, nos dois, ao abrir um mapa | 280 |
| PDF, ao baixar | 175 |
| Excel, ao baixar | 259 |

O morador não baixa nada do painel, e o painel não fica guardado no aparelho.

## Aprovado, incompleto e não testado

**Aprovado pelo proprietário:** as decisões D1 a D24, os textos novos dos lotes 05 a 10 e os ajustes do kit listados em `divergencias.md`.

**Incompleto ou à espera do proprietário:**
- permissão da Prefeitura para publicar o mapa;
- licenças do que vem dentro do ExcelJS;
- três achados de acessibilidade, com proposta;
- o app do morador, de novo, no banco local de uso depois das migrações do lote 11;
- a referência de imagens da v5;
- os consertos pequenos listados como não feitos, em `pendencias.md`.

**Não testado:**
- arquivos no Microsoft Excel e num leitor de PDF instalado (foram conferidos por leitores automáticos);
- leitor de tela e comando de voz reais;
- qualquer coisa num servidor remoto ou com gente de verdade;
- a exportação de um ano com 100 mil ocorrências depois da mudança para páginas de 10 mil.

## Abrir aqui no computador

Com a pilha descartável, sem tocar nos dados locais de uso (precisa do Docker e da variável `KIT` com a pasta do kit), em `web/`:

```
npm run admin-v1:ambiente -- recriar
npm run admin-v1:semear -- --aplicar
npm run admin-v1:contas
```

A URL e a chave anônima dessa pilha ficam em `scripts/admin-v1/.ambiente.json`, e as contas de teste, em `scripts/admin-v1/.contas.json`; nenhum dos dois vai para o repositório. Abra o site com esses valores em `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`, e entre em `/admin.html`. Para desligar: `npm run admin-v1:ambiente -- derrubar`.

Com o banco local de uso, o painel também abre, em `/admin.html`. A exportação de ocorrências detalhadas precisa da `1120`, que já está nele: conferida direto no banco, devolveu as 25 ocorrências do recorte padrão.
