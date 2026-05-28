## Descrição
Por favor, forneça um resumo claro e conciso das alterações introduzidas por este Pull Request, bem como a motivação e o contexto.

Resolução da Issue: # (se aplicável)

## Tipo de Alteração
- [ ] Correção de bug (bug fix que resolve um problema sem quebrar funcionalidades existentes)
- [ ] Nova funcionalidade (feature que adiciona comportamento sem quebrar funcionalidades existentes)
- [ ] Refatoração ou Melhoria de Código (mudança que melhora a legibilidade ou desempenho, mantendo o comportamento original)
- [ ] Atualização de Documentação (apenas mudanças na documentação, como README ou docs do projeto)
- [ ] Configuração / CI (alterações em workflows do GitHub Actions, Docker ou arquivos de configuração)

## Como isso foi testado?
Descreva os testes que você executou para verificar suas alterações. Forneça instruções para que possamos reproduzir.
- **Teste Unitário/Integração**: `python -m unittest discover -s backend/tests`
- **Validação de Sintaxe/Lint**: `python -m compileall app`
- **Manual**: [ex: Testado carregamento do dashboard local e as secretarias ordenadas por gasto]

## Checklist de Qualidade:
- [ ] Meu código segue as diretrizes de estilo do projeto.
- [ ] Eu fiz uma auto-revisão do meu próprio código.
- [ ] Adicionei comentários explicativos em áreas complexas do código.
- [ ] Minhas alterações não geram novos avisos de compilação ou alertas do interpretador.
- [ ] Adicionei testes que provam que minha correção é eficaz ou que minha funcionalidade funciona.
- [ ] Todos os testes locais existentes e novos passam com sucesso.
- [ ] Documentei as novas variáveis no `.env.example`, se houver.
- [ ] Não commitei credenciais de acesso locais nem o arquivo `.env`.
