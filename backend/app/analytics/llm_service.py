import os
import logging
import google.generativeai as genai
from typing import List, Optional

logger = logging.getLogger(__name__)

# Configuração da API do Gemini
# O usuário deve adicionar GEMINI_API_KEY no arquivo .env
GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
_configured_models = [
    model.strip()
    for model in os.getenv("GEMINI_MODELS", "").split(",")
    if model.strip()
]
_default_model = os.getenv("GEMINI_MODEL", "gemini-2.0-flash").strip() or "gemini-2.0-flash"

MODEL_CANDIDATES = _configured_models or [
    _default_model,
    "gemini-2.0-flash",
    "gemini-2.0-flash-lite",
    "gemini-1.5-flash",
]

if GEMINI_API_KEY:
    genai.configure(api_key=GEMINI_API_KEY)
else:
    logger.warning("GEMINI_API_KEY não configurada. A integração com LLM estará desativada.")

def generate_answer(question: str, evidences: List[dict], structured_data: Optional[dict] = None) -> str:
    """
    Gera uma resposta em linguagem natural usando o Gemini com base no contexto fornecido.
    """
    if not GEMINI_API_KEY:
        return "Integração com IA generativa desativada (chave de API ausente)."

    if not evidences and not structured_data:
        return "Não encontrei informações oficiais suficientes para gerar uma análise detalhada."

    # Preparar o contexto a partir das evidências (chunks)
    context_text = ""
    for i, item in enumerate(evidences, 1):
        doc = item.get("documento") or {}
        trecho = item.get("trecho") or ""
        context_text += f"\n--- DOCUMENTO {i} ({doc.get('titulo', 'Sem título')}) ---\n{trecho}\n"

    # Preparar dados estruturados se houver
    structured_text = ""
    if structured_data:
        structured_text = f"\n--- DADOS FINANCEIROS ESTRUTURADOS ---\n{str(structured_data)}\n"

    prompt = f"""
Você é o assistente virtual do projeto "Fiscaliza Jundiaí", uma plataforma de transparência pública.
Sua missão é responder à pergunta do cidadão de forma clara, objetiva e baseada EXCLUSIVAMENTE nos dados oficiais fornecidos abaixo.

DIRETRIZES:
1. Use os "TRECHOS DE DOCUMENTOS" para embasar sua resposta.
2. Se houver "DADOS FINANCEIROS ESTRUTURADOS", use-os como prioridade para valores monetários.
3. Se a informação não estiver nos dados fornecidos, diga educadamente que não encontrou esse detalhe específico nos registros atuais.
4. Mantenha um tom profissional, mas acessível ao cidadão.
5. Não invente dados. Cite nomes de secretarias, valores e datas quando disponíveis.
6. Se a resposta envolver múltiplos documentos, tente sintetizar os pontos principais.

PERGUNTA DO CIDADÃO:
{question}

{structured_text}

TRECHOS DE DOCUMENTOS OFICIAIS (CONTEXTO):
{context_text}

RESPOSTA PARA O CIDADÃO:
"""

    tried = set()
    last_error = None
    for model_name in MODEL_CANDIDATES:
        if model_name in tried:
            continue
        tried.add(model_name)
        try:
            model = genai.GenerativeModel(model_name)
            response = model.generate_content(prompt)
            text = (getattr(response, "text", None) or "").strip()
            if text:
                return text
        except Exception as e:
            last_error = e
            logger.warning("Falha ao chamar Gemini com modelo %s: %s", model_name, e)

    if last_error:
        logger.error(f"Erro ao chamar Gemini API: {str(last_error)}")
    return "Ocorreu um erro ao processar a resposta com IA. Por favor, verifique os trechos oficiais abaixo."
