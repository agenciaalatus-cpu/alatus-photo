# Presets Lightroom ↔ Alatus Photo

Extensão da fase 6. O processamento e o armazenamento dos presets são locais ao navegador. Nenhuma foto ou arquivo de preset é enviado ao Gemini ou ao servidor durante a importação/exportação.

## Alatus → Lightroom

1. Abra uma foto no estúdio, acesse **Cor → Presets**.
2. Dê um nome ao estilo da foto e clique em **Salvar estilo desta foto**, ou selecione um preset existente.
3. Clique em **Exportar Lightroom (.xmp)**. Com mais de um preset salvo, **Exportar todos para Lightroom (.zip)** gera um ZIP com um XMP por preset.
4. No Lightroom Classic, abra Revelação/Develop → Predefinições/Presets → botão + → Importar predefinições. Selecione XMP ou ZIP. No Lightroom desktop, use Arquivo → Importar perfis e predefinições (XMP).
5. Revise a aplicação na foto. Os XMP importados aparecem no grupo Alatus Photo, quando o programa respeita a informação de grupo.

## Lightroom → Alatus

No Lightroom Classic, clique com o botão direito sobre um preset de usuário compatível e escolha Exportar. Selecione o arquivo XMP no botão **Importar XMP / Alatus**, que permite múltiplos arquivos. Se recebeu um pacote ZIP, extraia-o primeiro. O Alatus mostra o preset importado e seus avisos de compatibilidade; não altera fotos até que o usuário clique em **Aplicar**. Escolha foto atual, selecionadas ou lote inteiro. A aplicação integra o histórico de desfazer/refazer.

## Compatibilidade

| Ajuste | XMP ↔ Alatus |
|---|---|
| Exposição | EV; limitada a ±2 no Alatus |
| Sombras, realces, brancos, pretos | ±100 |
| Contraste, saturação, vibração | faixa Adobe ±100 mapeada para ±50 |
| Nitidez | 0–150 Adobe para 0–100 Alatus |
| Redução de ruído | LuminanceSmoothing, 0–100 |
| HSL | oito faixas; matiz ±100 Adobe para ±60 Alatus; saturação/luminância ±100 |
| Curvas PV2012 RGB e canais | coordenadas Adobe 0–255 convertidas para cinco âncoras fixas 0/25/50/75/100; curvas não monotônicas são ignoradas |
| Color grading | matiz, saturação e luminância das sombras, meios-tons e realces; tags SplitToning e ColorGrade |
| Balanço de branco | temperatura/tint absolutos ou incrementais ignorados, pois o modelo do Alatus é relativo |
| Perfis, LUTs, Look, máscaras, crop, calibração, desembaçar, textura, grão, correção de lente e demais campos não mapeados | não transferidos; avisos no preset importado |
| Preto e branco e XMP somente de perfil | não suportados |
| Proteção cromática de pele | exclusiva do motor Alatus; permanece na foto quando se aplica XMP importado; não sai no XMP |

A conversão é paramétrica e aproximada, **não uma reprodução visual idêntica**. Mesmo com valores de ajustes equivalentes, os motores, o tratamento RAW, a interpolação de curvas, o processamento de cores e o perfil de entrada podem diferir. Presets XMP importados são incrementados à biblioteca e afetam **somente** campos explicitamente definidos e compatíveis, incluindo valores zero. Presets nativos novos continuam estilos de cor, não capturam exposição, balanço de branco, detalhes nem máscaras individuais. A exportação respeita essa ausência de campos.

**Backup Alatus (.json)** gera um arquivo versionado que conserva o preset completo, inclusive proteção de pele de um estilo nativo, e pode ser importado em outro navegador ou outro endereço de implantação. Não confundir com XMP compatível com Lightroom. O armazenamento local comporta 40 presets e cada arquivo importado pode ter até 1 MiB. Arquivos .lrtemplate e DNG não são importados diretamente.

## Verificação

Testes automatizados verificam mapeamento, campos ausentes, limites, curva, XML, segurança de namespace, backup, biblioteca existente, ZIP e desfazer. A conformidade estrutural pode ser checada com um parser XML; a aparência e a aceitação final dos arquivos junto ao Lightroom instalado precisam ser validadas pelo fotógrafo com um preset real e suas próprias fotos.

Referências:
- [Adobe Lightroom Classic — aplicar e importar predefinições](https://helpx.adobe.com/lightroom-classic/desktop/process-and-develop-photos/apply-presets.html)
- [Adobe Camera Raw XMP namespace](https://developer.adobe.com/xmp/docs/xmp-namespaces/crs/)
