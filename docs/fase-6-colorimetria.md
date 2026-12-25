# Alatus Photo — Fase 6: colorimetria e identidade fotográfica

Base: branch da Fase 5 com painel redimensionável. Nenhuma alteração direta na main.

## Estúdio > Cor

- **Básico:** balanço de branco, saturação e vibrância já existentes.
- **Curvas:** RGB por luminância preservando crominância, e canais vermelho, verde e azul independentes. Cinco pontos em entradas fixas 0, 25, 50, 75 e 100% com interpolação cúbica monotônica. Arraste os pontos no gráfico ou selecione um ponto e use o slider; zerar canal restaura a diagonal. Não é uma curva RAW ou em espaço de cor de amplo gamut.
- **HSL:** oito faixas cromáticas (vermelho, laranja, amarelo, verde, ciano, azul, roxo e magenta), com transição contínua entre vizinhos e no círculo vermelho/magenta. Matiz ±60°, saturação e luminosidade ±100. Alterar matiz/saturação mantém luminância perceptual; somente a luminosidade altera essa componente. Cores quase neutras são poupadas.
- **Grading:** roda cromática e sliders de matiz, intensidade e luminosidade, por sombras, meios-tons e realces. Transições tonais suaves e redução cromática para manter o gamut sRGB; preto e branco absolutos são preservados nessa etapa.
- **Proteção cromática de pele:** 65% por padrão nos ajustes avançados; reduz alterações de crominância em matizes quentes semelhantes à pele. Não é segmentação, não identifica pessoas, pode proteger madeira, objetos e luzes quentes; não altera luminância em função de tom de pele. Controle independente que pode ser zerado para produto/arte.
- **Presets:** até 40 estilos nomeados, salvos localmente no navegador. Exemplo de nome: Aviva Church – Natural. Salva contraste, saturação, vibrância e ajustes avançados; não copia exposição, temperatura/matiz, sombras/realces básicos, detalhes, máscaras, geometria nem análise individual. Aplicação explícita à foto atual, às selecionadas ou ao lote inteiro. Desfazer/refazer em uma transação; exclusão do preset não apaga edições aplicadas.
- Sincronização ganhou grupo separado de cor avançada. Grupos básicos desmarcados e máscaras posicionais permanecem individuais.
- Prévia de cor avançada/máscaras usa o motor de exportação em resolução de 1050 px no lado maior; ao mover controles, 720 px e refinamento após breve pausa. Arquivos finais seguem a resolução e o formato de saída originais. Ajustes são não destrutivos, persistem com a sessão, e projetos antigos sem advancedColor permanecem compatíveis.

## Gemini
- Mesmo teste de conexão prévio, consentimento de fallback, 12 controles obrigatórios e nenhuma chamada adicional. O Gemini pode recomendar opcionalmente advancedColor (curvas, HSL, grading, proteção); não precisa inventar um estilo se não houver necessidade. Respostas antigas sem o campo continuam válidas.
- Normalização de números, canais conhecidos e curvas monotônicas. O processamento automático usa limites menores, respeita intensidade (0% sem efeitos), perfil produto/neutro, presença de pessoas e teste de clipping na amostra. Reanálise conserva os campos omitidos, inclusive as máscaras anteriores; apenas campos explicitamente válidos são modificados. O heurístico local mantém o comportamento anterior e não inventa sugestões de grading por IA.
- A chave real do usuário não foi usada; integração validada com respostas simuladas. Visualização em monitor calibrado, RAW, ICC amplo gamut e máscaras semânticas ainda não são parte desta fase.

## Verificações
- 104 testes automatizados aprovados (13 novos), incluindo neutralidade, curvas monotônicas, seleção HSL/feather, luminância, alpha, proteção cromática, igualdade das bandas com quadro completo, presets, undo/sync e respostas Gemini opcionais/parciais.
- Build TypeScript/Vite aprovado; lint sem erros, com avisos remanescentes.
- Teste opt-in offline: `node scripts/validate-color-batch.mjs DIRETORIO_PRIVADO`. 16/16 fotos reais alteradas, prévias alteradas, renderização por bandas idêntica ao quadro integral, alpha e hashes dos originais preservados; 18 formatos/arquivos JPEG, PNG, WebP verificados e ZIP com 16 entradas/CRC. Nenhuma fotografia foi carregada no GitHub ou Gemini. Tempo médio no host: 1.838 ms por render completo combinado e 301 ms em prévia 1050 px com cor avançada (sem extrapolar para o navegador do usuário).
- Comparação visual offline da foto de baixa luz entre original, revelação básica e cor avançada moderada; verificação não equivale a calibrar todos os estilos. A interface interativa e o desempenho no navegador do usuário ainda precisam de teste de aceitação.

## Roteiro para aceitar
1. Abra o Estúdio > Cor > Curvas; arraste o ponto central para cima e compare Original/Editada, depois zere o canal.
2. Entre em HSL e ajuste apenas a cor azul ou laranja. Teste a proteção cromática nas fotos com pele/objetos quentes e compare.
3. Em Grading, selecione Sombras e arraste a roda suavemente; experimente outro matiz em Realces. Zere a faixa, se desejado.
4. Em Presets, dê um nome ao estilo e salve. Aplique em outra foto ou em uma seleção explícita; confirme que exposição, balanço de branco e máscaras individuais não foram copiados. Desfaça e refaça.
5. Teste o Gemini com sua credencial e examine os controles da aba Cor depois de uma análise. Se não retornar colorimetria adicional, não haverá efeito avançado inventado. Compare o arquivo final ao resultado da prévia no seu monitor.
