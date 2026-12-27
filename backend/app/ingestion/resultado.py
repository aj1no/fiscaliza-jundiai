from dataclasses import dataclass, field


@dataclass
class ResultadoColeta:
    """O que aconteceu na coleta de uma fonte. status: sucesso, parcial, erro ou bloqueado."""
    fonte: str
    status: str = "sucesso"
    novos: int = 0
    atualizados: int = 0
    erros: list = field(default_factory=list)

    def falhou(self, mensagem, *, status="parcial"):
        self.erros.append(str(mensagem)[:500])
        self.status = status
