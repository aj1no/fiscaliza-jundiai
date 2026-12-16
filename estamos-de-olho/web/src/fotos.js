export const VALIDADE_URL_S = 600

export const caminhoNovaFoto = (uuid) => `${uuid}.jpg`

// Uma chamada para todas as fotos. Itens com erro (ex.: foto de conta excluída) ficam de fora.
export async function urlsAssinadas(cliente, paths) {
  const mapa = new Map()
  if (!paths?.length) return mapa
  try {
    const { data, error } = await cliente.storage.from('fotos').createSignedUrls(paths, VALIDADE_URL_S)
    if (error || !Array.isArray(data)) return mapa
    for (const it of data) if (!it.error && it.signedUrl && it.path) mapa.set(it.path, it.signedUrl)
  } catch {
    return new Map()
  }
  return mapa
}
