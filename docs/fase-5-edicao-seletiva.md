# Fase 5 — ajustes seletivos não destrutivos

Base: Fase 4. Branch separada, sem alterar a main.

## Studio: Máscaras
- Até quatro camadas de máscara independentes por fotografia: região radial, sombras, realces e tons quentes. A máscara radial comporta até quatro elipses, com união por peso máximo (sem duplicar intensidade na interseção); inverta para selecionar o exterior.
- Controles de intensidade, transição suave, posição, tamanho, visualização da cobertura em vermelho, liga/desliga, exclusão e nome. Ajustes locais de exposição, contraste, realces, sombras, temperatura, matiz, saturação, vibrância, nitidez e redução de ruído.
- O mapa tonal/cromático usa a imagem original, não pixels já alterados; os deltas de revelação são aplicados depois dos ajustes globais e compostos na ordem das camadas. A máscara de tons quentes é uma aproximação cromática e pode selecionar objetos/luzes; não identifica pessoas ou pele.
- Posição normalizada em relação à imagem orientada original. A rotação usa transformação inversa para preservar a posição da máscara no resultado. Com rotação, revise/manipule a cobertura no modo Original. Prévia de ajustes ativos pode usar resolução reduzida para manter responsividade; exportação usa o tamanho de saída de resolução original.
- Desfazer/refazer e persistência no histórico usam os mesmos ajustes imutáveis. Sincronização existente de luz/cor/detalhe não altera máscaras. Grupo opcional de sincronização de máscaras tonais e de cor substitui apenas as não espaciais do destino, preservando regiões individuais até o limite de camadas.

## Gemini e motor local
- A análise Gemini passa a pedir até quatro caixas de assunto aproximadas, com coordenadas 0..1000, e deltas suaves opcionais de assunto e fundo. O fundo inverte a união das regiões. Não há modelo de segmentação pixel a pixel, reconhecimento facial, retoque generativo ou promessa de recuperar dados ausentes. As caixas podem estar incorretas: a UI explicita que precisam de revisão.
- O cliente valida caixas/controles e limita ajustes automáticos (exposição ±0,35 EV; ajustes de cor/detalhe mais estreitos). Resposta sem sugestões válidas continua sendo uma análise global válida.
- Máscaras sugeridas podem ser adicionadas individualmente à foto. Aplicação automática no lote é uma opção **desativada por padrão**; respeita intensidade global, modo somente análise, máscaras já presentes e a origem Gemini. As máscaras não são inferidas pelo motor heurístico; ele pode oferecer sugestões tonais locais baseadas em distribuição de luminância, para aplicação manual.
- O teste Gemini antes de analisar e o diálogo de consentimento para fallback continuam inalterados. Reanálise global conserva máscaras existentes; posições das máscaras manuais não são enviadas no corpo da reanálise. As fotos só são enviadas ao Gemini pelo fluxo normal de análise do aplicativo, conforme configuração/consentimento já existentes.

## Processamento e exportação
- Mesmo pipeline de processamento em bandas para prévia e exportação. O halo acumula o raio de cada etapa de redução de ruído/nitidez global e local. O original é a referência de cobertura; a composição preserva alpha e os pixels não selecionados de uma edição exclusivamente radial.
- A verificação do cabeçalho do formato e da resolução, exportação em partes, cancelamento e limite do ZIP da Fase 4 permanecem. PNG não perde pixels renderizados; JPEG/WebP são codificados com perdas. A proteção de recorte de realces da Fase 4 é aplicada à revelação global, não garante ausência de clipping em combinações locais; usar histograma/revisão.
- Reanálise global, harmonização de lote e sincronização não transferem coordenadas de outra foto.

## Ensaios de 24/12/2026
- `npm test`: 84 testes aprovados (14 novos). `npm run build`: aprovado. Lint: avisos remanescentes, sem falhas.
- 16 fotos privadas fornecidas pelo proprietário, sem upload ao GitHub ou Gemini; teste reproducível: `node scripts/validate-selective-batch.mjs DIRETORIO_PRIVADO`.
- Uso de Sharp local para decodificação/codificação, adaptador de Canvas em memória e motor TypeScript real. Região central de teste não é uma detecção de pessoa. Aferições:
  - 16/16: processamento seletivo por bandas igual pixel a pixel ao quadro inteiro.
  - 16/16: pixels fora da região radial mantidos na prévia com máscara radial isolada.
  - 16/16: alteração seletiva efetivamente aplicada; arquivos originais com hash SHA-256 inalterado.
  - 18/18: arquivos codificados, verificados e decodificados (16 JPEG, 1 PNG, 1 WebP); dimensões preservadas.
  - ZIP JPEG com 16 arquivos, CRC verificado (5.931.821 bytes).
- Casos sintéticos verificam feather, inversão/união, máscaras tonais, rotação, preview escalado, composição sequencial, limites/sanitização de resposta, exclusão de fallback automático, sincronização e undo.
- Pendente: confirmar UX real no navegador e visualmente em diferentes fotografias, desempenho em dispositivos móveis e análise real com credencial Gemini do proprietário. Seleções do Gemini foram testadas com respostas simuladas, não chamadas ao serviço real.
