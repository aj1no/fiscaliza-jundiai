import subprocess
import sys
import unittest
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1]


class CertificadosTest(unittest.TestCase):
    """Roda em outro processo porque a troca vale para o interpretador inteiro."""

    def _modulo_do_ssl(self, plataforma):
        codigo = (
            f"import sys; sys.platform = {plataforma!r}; import app; import ssl; "
            "c = ssl.create_default_context(); "
            "print(ssl.SSLContext.__module__, c.verify_mode == ssl.CERT_REQUIRED, c.check_hostname)"
        )
        saida = subprocess.run([sys.executable, "-c", codigo], cwd=BACKEND,
                               capture_output=True, text=True, check=True)
        return saida.stdout.split()

    @unittest.skipUnless(sys.platform == "win32", "so no Windows")
    def test_windows_usa_os_certificados_do_sistema_e_continua_verificando(self):
        modulo, verifica, confere_nome = self._modulo_do_ssl("win32")
        self.assertTrue(modulo.startswith("truststore"), modulo)
        self.assertEqual((verifica, confere_nome), ("True", "True"))

    def test_fora_do_windows_nada_muda(self):
        self.assertEqual(self._modulo_do_ssl("linux"), ["ssl", "True", "True"])


if __name__ == "__main__":
    unittest.main()
