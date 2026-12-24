# Fase 4 — validação fotográfica e exportação confiável

Branch derivada da Fase 3, sem alteração da main.

## Melhorias
- O perfil Cultos & palco distingue cenas ambientes de baixa luminosidade e baixa cromaticidade de cenas intencionalmente escuras ou com LEDs saturados. Isso é uma heurística de estatísticas de pixels, não reconhecimento de pessoas ou cenas religiosas.
- Antes de aplicar ajustes automáticos, simula o estágio tonal na amostra e limita exposição positiva se aumentar demasiadamente a proporção de canais quase saturados (>=252). É uma proteção aproximada; não recria dados perdidos, nem limita ajustes manuais.
- Histograma da prévia compara proporção de canais quase saturados no original e na edição quando não há transformação geométrica.
- Processamento em bandas com halos de pixels originais evita alocar cópias de processamento da imagem inteira. A imagem decodificada e o canvas completo continuam em memória; a interface cede tempo entre bandas durante a exportação. 
- Exportação valida MIME, assinatura do formato e dimensões do cabeçalho, preservando a resolução sem rotação. A rotação expande a área de saída para não recortar o conteúdo.
- ZIPs em partes opcionais (10, 25, 50 fotos ou todas), limite de segurança de 256 MiB de arquivos codificados por parte, nomes únicos e seguros, cancelamento antes do download, repetição dos itens com falha, relatório de dimensões e tamanho. A compactação e codificação do navegador podem terminar antes de efetivar cancelamento. O navegador é responsável por salvar o download; a UI informa apenas que foi solicitado.
- Gemini mantém teste de análise de uma imagem sintética antes de cada execução e exige consentimento para motor local em caso de falha. O servidor informa o modelo selecionado, exibido na análise e com a duração do teste nas configurações. Não expõe chaves.

## Validação realizada em 24/12/2026

Amostra privada de 16 fotos fornecidas pelo proprietário, sem envio ao Gemini nem ao GitHub. Todas de um mesmo tipo de fotografia de interior com iluminação variada. Sem imagens, nomes de arquivos ou dados pessoais no repositório.

| Medição | Resultado |
|---|---|
| Imagens de 1024 × 1536 | 2 |
| Imagens de 1280 × 1920 | 14 |
| Mediana das medianas de luminância (escala 0–255) | 69,5 → 94,5 |
| Fotos com mediana de luminância superior após edição | 16/16 |
| Maior aumento de canais quase saturados na amostra redimensionada | 2,07 pontos percentuais |
| Igualdade pixel a pixel entre processamento em bandas e quadro inteiro | 16/16 |
| JPEG, PNG e WebP codificados, cabeçalhos verificados e decodificados | 48/48 |
| ZIP JPEG, CRC verificado | 16/16 (7.005.498 bytes) |
| Hash SHA-256 dos originais inalterado | 16/16 |

Teste reproduzível: `node scripts/validate-photo-batch.mjs DIRETORIO_PRIVADO stage`. Executa o motor TypeScript e o algoritmo de bandas reais, com adaptador de pixels em memória e Sharp para decodificação/codificação local, sem escrever ou transmitir fotos. Não testa o Canvas/toBlob real de um navegador. 

`npm test`: 70 testes aprovados; `npm run build`: aprovado. Lint apresenta avisos, incluindo regras de hooks legadas e regex de caracteres de controle intencional, sem falhas.

## Limites e critérios de aceite restantes
- Qualidade estética deve ser revisada no Studio por fotógrafo. A medição de luminância não garante qualidade visual. A amostra não valida todos os 12 perfis nem sensores/RAW, resoluções grandes ou dispositivos móveis. A exportação do navegador usa pixels renderizados, não mantém RAW, EXIF ou perfil ICC original; JPEG/WebP podem introduzir perdas. O verificador em produção inspeciona cabeçalhos, não decodifica outra vez a imagem inteira.
- Validar no preview Vercel, com chave Gemini configurada pelo proprietário (não foi usada chave real no ensaio). Testar erro de credencial e recusa/autorização do motor local, modelo selecionado, download das partes, verificação e reabertura dos arquivos em navegador.
- O app não faz restauração generativa de desfoque, rostos ou áreas realmente estouradas. O aumento de luz pode tornar ruído existente mais visível.
