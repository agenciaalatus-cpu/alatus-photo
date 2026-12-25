# Fase 7 — Revelação Pro e fidelidade de presets

## Motivação

A conversão anterior importava os ajustes básicos, HSL e rodas de cor, mas descartava muitos parâmetros de acabamento. Em especial, a saturação Lightroom -100 era mapeada para -50 no Alatus, cuja escala legada não chegava ao cinza completo. As curvas eram reduzidas a 5 pontos. Pequenas variações RGB das sombras quase neutras podiam produzir diferenças exageradas de luminosidade HSL.

## O que mudou

- A importação XMP reconhece e preserva, além dos parâmetros da fase 6, **Texture, Clarity2012, Dehaze, calibração dos primários RGB e ShadowTint, curva paramétrica e divisões, balanço/mesclagem e grading global, vinheta e ponto médio (lente e pós-corte), granulação, raio/detalhe/máscara de nitidez, controles de ruído de luminância e cor, ConvertToGrayscale e GrayMixer**. Os algoritmos são aproximações independentes em sRGB, não o motor Adobe.
- **Curvas de pontos**: todas as coordenadas do XMP (até 128 pontos por canal), incluindo curvas não monotônicas, são preservadas e usadas na renderização e reexportação. Interpolação cúbica limitada ao intervalo de cada segmento. Os cinco controles antigos continuam disponíveis como uma aproximação editável; mexer em um deles substitui somente a curva original daquele canal.
- Saturação de alcance completo para presets importados: Adobe -100 produz cinza, sem depender de ConvertToGrayscale. O modo antigo continua disponível para as sessões que já tinham a semântica original; o controle Pro pode mudar a escala explicitamente. HSL atenúa mudanças excessivas nos pixels quase neutros e escuros.
- Nova seção **Cor → Pro**, com controles manuais de presença, calibração, curva paramétrica, grading, acabamento, P&B e detalhes. Prévia e exportação usam o mesmo motor e coordenadas globais, inclusive em bandas. O grão é determinístico.
- **Cor → Presets**: modo **Fiel aos ajustes XMP** desliga a atenuação cromática de pele exclusivamente durante a aplicação; **Preservar proteção de pele** usa a proteção já presente. Não é correção automática de exposição, nem uma reprodução proprietária da Adobe. Apenas os parâmetros explicitamente existentes no preset são aplicados. Importações antigas precisam ser refeitas a partir dos arquivos XMP originais para recuperar os campos que foram descartados.
- Backup JSON inclui os novos parâmetros, exportação XMP volta a incluir as tags suportadas e pontos originais. Histórico de desfazer/refazer, sincronização seletiva por grupos, alterações manuais e reanálise parcial preservam os campos ausentes, retirando a curva importada somente quando ela é substituída.
- Avisos contam campos reconhecidos e listam os sem equivalente, priorizando os que não são nulos. Essa contagem **não é um percentual de fidelidade visual** nem significa que cada valor produz o mesmo resultado do Lightroom.

## Limitações

Perfis / Looks Adobe, LUTs e DCP não são renderizados pelo Alatus, que trabalha com pixels já revelados, não com um pipeline Camera Raw. Temperatura e tint absolutos continuam não transferidos; máscaras, correção de lente geométrica, aberração cromática e demais recursos não mapeados permanecem fora. O suporte a vinheta, calibração, textura, dehaze, curvas, detalhes e grading usa aproximações próprias. A nitidez/ruído e granulação podem apresentar diferenças entre resoluções (preview vs exportação), ainda que sejam renderizados pelo mesmo motor em cada resolução.

Presets que não incluem Exposure2012 não corrigem a exposição por conta própria. Para fotografias subexpostas, corrija a exposição original ou rode uma análise antes de aplicar o preset.

## Verificação

- Testes automatizados sintéticos para parsing e exportação XMP, campos ausentes, curvas de pontos, saturação -100 monocromática, HSL de sombras quase neutras, acabamento, calibração, nitidez, redução de ruído cromático, bandas equivalentes, histórico e sincronização.
- Validação privada das 3 amostras XMP fornecidas sobre a foto original, sem incluir os arquivos, conteúdo dos presets, imagens ou renderizações no repositório. O teste verificou pixel cinza exato no preset P&B e efeitos visíveis nas outras duas amostras. Sem uma exportação Lightroom de referência, não foi possível avaliar quantitativamente a fidelidade ou confirmar semelhança exata ao Adobe.
