# Alatus Photo — Fase 1: motor fotográfico

## Escopo

O novo núcleo de tratamento é reutilizado pelo estúdio, pelas miniaturas e pela exportação. Mantém os controles, formatos, configurações, arquivos originais e a análise Gemini existentes. Não adiciona dependências nem serviços pagos.

- Exposição em luz linear sRGB (EV), com compressão gradual de altas luzes.
- Temperatura corrigida nos dois sentidos, matiz verde/magenta e curvas separadas de sombras, realces, brancos, pretos e contraste.
- Vibrância seletiva com atenuação para cores quentes semelhantes à pele; não é segmentação facial. A saturação manual permanece disponível.
- Compressão de crominância para manter as cores na gama sRGB, sem corte independente e abrupto dos canais.
- Redução de ruído sensível às bordas e nitidez de luminância limitada para reduzir halos e franjas cromáticas.
- Caminho neutro sem leitura e regravação dos pixels; prévias aguardam a decodificação da imagem e atualizam apenas se os ajustes ainda forem atuais.
- Exportação individual e ZIP usam os mesmos ajustes, na resolução original antes de transformações geométricas. Nomes repetidos no ZIP recebem sufixo para evitar sobrescritas.

## Validação

```sh
npm ci
npm run build
npm test
npm run lint
```

Testes automatizados incluem gradações tonais, neutralidade, temperatura, saturação, vibrância, nitidez, ruído, transparência, dimensões de prévia e exportação consistente. Os testes de integração de exportação simulam a fronteira do navegador; não substituem o ensaio visual com fotos reais. O ZIP é criado e lido de verdade no teste.

## Roteiro para validar antes do merge

1. Abra um lote com retratos, cultos com LEDs, produtos com fundo branco, interiores e fotos externas.
2. Compare antes/depois com ajustes neutros e depois com análise automática. Inspecione as regiões claras, escuras, texturas e tons de pele em zoom alto.
3. Ajuste temperatura para frio/quente e exposição nos dois sentidos. Alterne de imagem e verifique se a miniatura e a imagem ativa acompanham os ajustes aplicados.
4. Escolha o modo Somente Analisar, faça uma edição manual e exporte individualmente e em ZIP. Verifique que a edição aparece nas duas saídas e que todos os arquivos estão presentes, inclusive nomes iguais.
5. Confirme as dimensões dos arquivos baixados e experimente JPEG, PNG e WebP.

## Limitações e decisões

- O navegador trabalha com pixels sRGB de 8 bits. Não recupera detalhes ausentes de uma foto já estourada, nem substitui revelação RAW ou redução de ruído por IA.
- Valores antigos de ajustes continuam sendo lidos, mas podem produzir resultado visual diferente devido às novas curvas. Os originais permanecem inalterados.
- Nitidez e redução de ruído são espaciais: a prévia reduzida pode diferir levemente do arquivo em resolução total. A exportação é a referência final.
- O processamento continua no Canvas do navegador. Lotes muito grandes podem consumir memória; a migração para Workers/processamento em blocos é uma evolução futura.
- O ZIP usa armazenamento sem recompressão para favorecer velocidade; pode ser um pouco maior.
- O foco da fase é o motor, não a escolha estética de perfis/estilos, a calibração das recomendações Gemini ou consistência de cor entre fotografias de um evento (próxima fase).

## Gemini: teste automático e autorização do motor local

Antes de cada lote, tentativa de item com erro ou reanálise individual, o aplicativo envia uma pequena imagem sintética de teste pela mesma rota de análise fotográfica. Não envia uma foto do usuário no teste. A resposta deve conter ajustes fotográficos numéricos válidos; uma resposta HTTP 200 vazia ou incompleta não passa.

- Se o teste passar, as análises seguem automaticamente com Gemini.
- Se falhar, um diálogo explica o motivo (chave ausente/inválida, cota, limitação de requisições, indisponibilidade, timeout, rede ou resposta inválida). Somente depois de autorização explícita o motor heurístico pode ser utilizado.
- Se uma requisição falhar durante o lote, os trabalhos pendentes aguardam uma única decisão compartilhada. Não são iniciadas novas análises remotas até a decisão. Resultados concluídos são preservados. Ao pausar, requisições em andamento são canceladas no cliente.
- A autorização vale somente para o lote ou reanálise atual. Na tentativa seguinte o Gemini será testado novamente. Cada foto mantém a identificação da origem da análise.
- O teste manual de Configurações usa a mesma verificação e aceita chave do servidor quando o campo estiver vazio. A chave definida no navegador tem prioridade sobre a do servidor.
- O teste é uma requisição adicional de análise por operação, com possível consumo de cota/custo; a estimativa de uso por foto não contabiliza esse teste. O timeout do cliente é de 60 segundos. O teste não garante que as chamadas seguintes terão cota disponível.

Os testes automatizados simulam a API e cobrem respostas inválidas, sucesso, falha, consentimento, cancelamento, concorrência e reanálise. Para validar com a chave real, abra o preview, clique em Configurações > Testar conexão e inicie um lote pequeno. A chave real não é necessária para os testes automatizados.
