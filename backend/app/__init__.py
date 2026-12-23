import sys

if sys.platform == "win32":
    # Antivirus como o Avast assinam os sites com um certificado proprio, que so o Windows
    # conhece. Usar os certificados do sistema mantem a verificacao ligada.
    import truststore

    truststore.inject_into_ssl()
