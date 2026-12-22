# Admin V1 · Pendências

Itens abertos que um lote seguinte precisa fechar. Cada item diz de onde veio e quem fecha.

## Lote 01 (ambiente de prova)

### Relógio do banco: plano A funciona, prova final no lote 02

- **O que foi provado em 22/12/2026, na pilha descartável:**
  - `alter database postgres set app.agora_teste = '2026-12-22 15:30:00-03'` é negado ao papel `postgres` ("permission denied to set parameter"). Com `supabase_admin` funciona. `relogio.mjs` tenta os dois, nessa ordem.
  - Depois de reiniciar o container `rest`:
    - uma sessão nova de psql vê `app.agora() = 2026-12-22T18:30:00Z`;
    - uma chamada pelo PostgREST com a chave anônima também vê `18:30:00Z`.
  - Depois de `soltar`, as duas voltam à hora real.
  - A chamada usa uma função de sonda criada só durante a prova e apagada no fim.
- **Pendente (lote 02):** refazer a prova com `admin_sessao()`, quando ela existir, conferindo que `agora` é igual ao fixado. Até lá, o plano B (datas absolutas) não é necessário. Mesmo assim, a semente já grava só instantes absolutos.
- **Atenção:** o `pg_cron` da pilha descartável também lê `app.agora()`. Com o relógio fixo, a varredura de suspeitas (a cada 15 min) e a expiração (06h20) trabalham na hora fixa. A semente é determinística, mas o banco depois de algumas horas de pé pode ganhar sinais da varredura.

### Contas de teste

- `contas.mjs` cria as 8 contas, inscreve o TOTP (aal2 conferido) e grava equipe e permissões pelos perfis de `fixtures/permissoes.json`.
- **Feito (lote 02):** `tornarProprietario()` em `scripts/admin-v1/contas.mjs` torna `dono_teste` proprietário por `app.definir_proprietario`, o mesmo comando da implantação (D10). Ele nunca marca proprietário por fora da função. Para recriar as contas, `apagar()` liga `app.manutencao_equipe` na própria transação, porque a trava de "ao menos um dono" recusaria apagar o único dono.
- A equipe e as permissões das contas de teste são gravadas por SQL direto, como dado de prova. Quando as RPCs de equipe existirem (lote 02), vale trocar pelo caminho oficial, para a auditoria registrar a criação.

### Semente: o que ainda não é gravado

O kit tem estes dados, mas o banco ainda não tem onde guardá-los. Cada lote acrescenta a tradução em `semear.mjs`, sem afrouxar regra do servidor:

| Dado do kit | Quantidade | Falta | Lote do plano |
|---|---|---|---|
| Suspensões de exemplo | 4 | tabela de penalidades com prazo e reversão | 05 |
| Fila "Fraudes e duplicidades" | 33 | estrutura de duplicidade ou fraude no servidor | 05 |
| Deslocamentos atípicos | 6 | alerta de deslocamento | 05 |
| Histórico de decisões e "Recusado" | 0 no estado inicial | decisões motivadas | 05 |
| Notas e "Acompanhar" | 0 no estado inicial | notas e acompanhamento | 04 |
| Equipe e histórico de auditoria do kit | 4 membros fictícios | trocados pelas 8 contas de teste; o histórico vem das RPCs | 02 e 10 |
| Versões de configuração | as do kit | versionamento de config | 09 |
| Fotos | ~75% dos registros (`número mod 4 ≠ 0`) | envio ao bucket privado na pilha descartável | 04 |

As diferenças que já existem estão em `divergencias.md`.
