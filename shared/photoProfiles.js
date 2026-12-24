// Single source of truth for the browser, Gemini prompt and server allowlist.
// The local values are gentle styling biases, not fixed presets.
export const PHOTO_PROFILES = {
  natural: { name: 'Natural', desc: 'Cores fiéis, luz equilibrada e acabamento discreto.', direction: 'Preserve a intenção da cena, cores reais, pele natural e contraste moderado. Corrija apenas o necessário.', contrast: 3, saturation: 0, vibrance: 4, sharpness: 14, shadows: 3, tone: 'balanced' },
  portrait: { name: 'Retrato', desc: 'Pele natural, contraste macio e textura preservada.', direction: 'Priorize o rosto e a exposição do assunto em vez do fundo. Preserve todos os tons de pele, textura, olhos e luz de recorte. Não clareie a pele de forma artificial.', contrast: 1, saturation: 0, vibrance: 3, sharpness: 9, shadows: 5, tone: 'balanced' },
  event: { name: 'Eventos & documental', desc: 'Pessoas, luz mista e sequência visual coerente.', direction: 'Priorize pessoas, expressões e ambiente. Equilibre luz mista sem eliminar a atmosfera; preserve roupas brancas e detalhes de sombras.', contrast: 4, saturation: 0, vibrance: 5, sharpness: 12, shadows: 5, tone: 'balanced' },
  stage: { name: 'Cultos & palco', desc: 'Preserva a atmosfera da iluminação LED e os detalhes do assunto.', direction: 'Cultos, concertos e palco: proteja realces de refletores e telas, preserve a cor cênica intencional (LED azul, roxo, vermelho) e exposição das pessoas. Não transforme o ambiente escuro em dia; evite remover toda a luz de palco ou forçar balanço neutro.', contrast: 5, saturation: -2, vibrance: 2, sharpness: 9, shadows: 2, tone: 'dark' },
  product: { name: 'Produto & e-commerce', desc: 'Fidelidade de cores, detalhes e fundos claros limpos.', direction: 'Priorize a cor real do produto, texturas e bordas, fundo branco limpo sem apagar o produto. Não reduza exposição apenas porque o fundo é branco. Evite saturação criativa.', contrast: 3, saturation: 0, vibrance: 0, sharpness: 18, shadows: 2, tone: 'bright' },
  landscape: { name: 'Paisagem & natureza', desc: 'Profundidade, detalhe, céu protegido e cores naturais.', direction: 'Preserve gradações do céu, folhagem, detalhes distantes e luz da hora dourada; recupere realces sem produzir HDR artificial, verde fluorescente ou halos.', contrast: 6, saturation: 1, vibrance: 8, sharpness: 20, shadows: 3, tone: 'balanced' },
  architecture: { name: 'Arquitetura & interiores', desc: 'Linhas naturais, janelas protegidas e materiais fiéis.', direction: 'Preserve materiais, texturas e luz natural de janelas. Equilibre interior e exterior com cuidado; não endireite, recorte ou transforme geometria automaticamente. Branco neutro apenas onde houver evidência.', contrast: 3, saturation: 0, vibrance: 2, sharpness: 18, shadows: 5, tone: 'balanced' },
  night: { name: 'Noturna & baixa luz', desc: 'Mantém a noite escura, reduz ruído e protege luzes pontuais.', direction: 'Preserve a baixa luminosidade intencional e as luzes pontuais. Não force exposição diurna. Reduza ruído com moderação sem apagar estrelas, cabelo ou textura; nitidez discreta.', contrast: 4, saturation: 0, vibrance: 2, sharpness: 8, shadows: 2, tone: 'dark' },
  cinematic: { name: 'Cinematográfico', desc: 'Contraste elegante, realces suaves e cor contida.', direction: 'Estética cinematográfica discreta, sombras profundas com detalhe, realces suaves, saturação contida. Não aplique teal-and-orange obrigatório nem aquecimento indiscriminado.', contrast: 8, saturation: -3, vibrance: 3, sharpness: 11, shadows: -2, tone: 'balanced' },
  vibrant: { name: 'Vibrante', desc: 'Cores expressivas sem exagerar pele ou estourar canais.', direction: 'Valorize cores existentes por vibrância seletiva, sem exagero em pele, vermelhos ou verdes intensos. Preserve gradações e detalhes.', contrast: 6, saturation: 3, vibrance: 12, sharpness: 15, shadows: 3, tone: 'balanced' },
  clean: { name: 'Clean', desc: 'Luz aberta, branco limpo e contraste delicado.', direction: 'Acabamento claro, leve e limpo, preservando branco e textura; abra sombras moderadamente e evite desbotar cores ou lavar pretos.', contrast: 0, saturation: -1, vibrance: 2, sharpness: 12, shadows: 7, tone: 'bright' },
  neutral: { name: 'Correção neutra', desc: 'Apenas correções técnicas necessárias, sem look criativo.', direction: 'Faça apenas correções técnicas sustentadas pela imagem. Se equilibrada, recomende zero; não invente ajustes nem estilo criativo.', contrast: 0, saturation: 0, vibrance: 0, sharpness: 0, shadows: 0, tone: 'balanced' }
}

export function normalizeProfile(id) {
  return typeof id === 'string' && Object.hasOwn(PHOTO_PROFILES, id) ? id : 'natural'
}

export function getPhotoProfile(id) {
  return PHOTO_PROFILES[normalizeProfile(id)]
}
