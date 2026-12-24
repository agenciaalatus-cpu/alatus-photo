# Alatus Photo — Fase 2: inteligência editorial e consistência do lote

A Fase 2 parte da versão refinada da Fase 1 (inclusive teste obrigatório do Gemini e decisão explícita de fallback). Não altera a main nem troca o provedor/modelos configurados.

## O que mudou

- Catálogo único de 12 perfis (Natural, Retrato, Eventos & documental, Cultos & palco, Produto & e-commerce, Paisagem & natureza, Arquitetura & interiores, Noturna & baixa luz, Cinematográfico, Vibrante, Clean e Correção neutra), compartilhado entre interface, validação de API e prompts. São diretrizes editoriais, não filtros fixos.
- A cada fotografia, o navegador mede percentis tonais, sombras/realces, proximidade de clipping em um canal, crominância e evidência de áreas quase neutras por amostragem de até 144 px no lado maior. Essas informações compactas acompanham a requisição normal ao Gemini; nenhuma segunda análise por fotografia foi adicionada. Os prompts de produção e desenvolvimento são os mesmos.
- Correções automáticas respeitam uma faixa mais conservadora que os controles manuais, protegem realces e preservam cenas de iluminação intencional. A geometria não é alterada automaticamente. A exposição continua em EV, conforme o motor da Fase 1.
- O modo local autorizado usa distribuição de pixels e o perfil escolhido, não afirma reconhecer pessoas ou assuntos por cor. Reanálises locais suportam algumas instruções por palavras-chave; pedidos fora desse conjunto informam a limitação. A revisão Gemini usa valores absolutos e preserva controles não modificados e geometria manual.
- Intensidade dos ajustes automáticos: 0 a 100%, padrão 85%. 0% preserva a imagem original (o diagnóstico ainda é realizado); 100% aplica as recomendações calibradas, não os valores brutos sem proteção. Não altera fotos processadas anteriormente nem escala edições/revisões manuais.
- Harmonização opcional, habilitada por padrão, no fim da execução de um lote. Considera somente fotos concluídas naquela execução com estilo, origem, classificação, iluminação e medições próximas. Aproxima contraste, saturação e vibrância pela mediana de vizinhos semelhantes (mudança máxima de quatro pontos). Temperatura/matiz só recebem pequenos ajustes quando há regiões quase neutras suficientes, nunca em palco, noite, golden hour ou iluminação mista. Não copia exposição, recuperação de realces, sombras, nitidez, ruído ou geometria. Sem chamadas extras à API.
- No modo Somente Diagnóstico, o lote harmoniza as recomendações, mas mantém a imagem sem edição. Se houver pausa, a harmonização dos itens restantes não é iniciada (ou interrompe a etapa em curso). Resultados anteriores e edições manuais não são sobrescritos pela harmonização.
- Controles disponíveis na tela de carregamento, Configurações > Meu Estilo e atalho de perfil no Studio/Grade. As escolhas são persistidas localmente. A origem real da análise continua visível por foto.

## Validação

- `npm run build`: passou; aviso preexistente de bundle maior que 500 kB.
- `npm test`: 55 testes aprovados (16 novos). Inclui cena branca de produto, LEDs, baixa luz, correção neutra, intensidade, clipping, pele, perfis de API, reanálise e harmonização; também preserva os testes da Fase 1.
- `npm run lint`: sem erros; avisos de código preexistente.

## Roteiro de aceitação no preview

1. Antes de carregar, escolha Natural e ajuste intensidade para 85%. Selecione 3 fotos de uma mesma cena e uma foto de outro ambiente. Inicie o lote, aceitando motor local somente se desejado.
2. Confirme que o teste Gemini continua anterior à análise, que o motor efetivo aparece por foto e que a harmonização só altera parâmetros de fotos semelhantes. Compare os parâmetros, miniaturas e exportações.
3. Faça um lote do culto com luz LED colorida e use Cultos & palco. Verifique se os LEDs continuam com cor intencional, se os rostos e roupas retêm detalhe e se a atmosfera não fica artificialmente clara. Compare com Natural e Noturna & baixa luz.
4. Faça um lote de produto com fundo branco e use Produto & e-commerce. Compare brancos e cor do produto. Experimente Retrato e Paisagem com suas próprias fotos.
5. Repita um lote com intensidade 0, 50 e 100. Verifique a diferença de força. Desligue Harmonizar fotos semelhantes se desejar máxima independência.
6. Compare as fotos com a exportação individual e ZIP; confirme que os originais não foram alterados.

## Limitações

As medições não são segmentação de pessoas, detecção de ISO, RAW, calibração de monitor, recuperação de informação estourada ou reconhecimento semântico no modo local. A harmonização aproxima parâmetros, não realiza correspondência cromática perceptual calibrada nem identifica o evento real. Por isso, lotes mistos podem conter cenas parecidas numericamente e o ajuste é limitado e desativável. Não há garantia de resultado estético ideal para cada foto; avaliação visual com fotos reais e Gemini autenticado ainda necessária. Não houve teste com a chave real do usuário nem validação visual do preview neste ambiente.
