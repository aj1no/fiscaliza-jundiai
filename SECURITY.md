# Política de Segurança - Fiscaliza Jundiaí

A segurança dos dados públicos tratados e do ambiente de execução do **Fiscaliza Jundiaí** é uma prioridade. Como este projeto consome APIs de portais oficiais e utiliza chaves de IA (Gemini API), devemos ter atenção redobrada no tratamento de credenciais e tokens.

Siga as seguintes diretrizes para garantir a segurança do projeto:

---

## 1. Proteção de Credenciais e Variáveis de Ambiente

> [!CAUTION]
> **Nunca envie o arquivo `.env` para o Git!**
> O arquivo `.env` contém credenciais reais (senhas de banco de dados, chaves de API e tokens de administração). Ele está listado no `.gitignore` para proteção automática, mas certifique-se manualmente de nunca forçar o commit dele.

- **`ADMIN_TOKEN`**: A chave usada para chamar os endpoints administrativos (de coleta e reprocessamento de dados) deve ser mantida estritamente privada. Use uma senha forte no ambiente de produção e nunca a insira diretamente no código do repositório.
- **`GEMINI_API_KEY`**: A chave de acesso à API Generativa do Google deve ser configurada apenas como variável de ambiente no seu host local ou servidor de produção.

---

## 2. Tratamento de Dados Pessoais e Sensíveis

Como o projeto coleta dados de diários oficiais e do Portal de Transparência de Jundiaí, aplicam-se as seguintes regras de segurança da informação:
- **Preservação de Dados Originais**: O sistema não altera ou falsifica dados oficiais. No entanto, caso dados sensíveis ou informações pessoais protegidas por lei (como remunerações detalhadas de servidores protegidas por alguma liminar ou dados de menores de idade) necessitem de anonimização, essa operação deve ser tratada com máximo rigor e relatada nos fóruns apropriados.
- **Arquivos Locais Ignorados**: Arquivos baixados e armazenados localmente para extração (como PDFs das edições da Imprensa Oficial e arquivos CSV brutos em `storage/` e `backend/storage/`) não devem ser subidos ao repositório público para manter o Git limpo e livre de dados potencialmente sensíveis.

---

## 3. Como Reportar uma Vulnerabilidade de Segurança

Se você descobrir um problema de segurança ou uma vulnerabilidade neste projeto, siga o procedimento abaixo para evitar a exposição pública da falha antes que ela possa ser corrigida:

1. **Não abra uma Issue pública** para reportar vulnerabilidades de segurança.
2. Envie um e-mail descrevendo detalhadamente a falha para o mantenedor principal: **rodolfo.ajino@gmail.com**.
3. Inclua no e-mail:
   - Uma descrição do problema e seu potencial impacto;
   - Passos detalhados para reproduzir (Proof of Concept);
   - Qualquer sugestão de correção conhecida.

Responderemos em até 48 horas úteis e trabalharemos na resolução da falha de forma privada antes de divulgar a correção.
