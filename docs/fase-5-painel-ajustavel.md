# Ajuste de espaço de trabalho (complemento da fase 5)

No Estúdio:
- Arraste a divisória vertical para a esquerda para ampliar o painel de ajustes; para a direita para reduzi-lo. A prévia sempre mantém espaço próprio.
- Arraste a divisória horizontal acima das miniaturas para baixo para ganhar altura. Recolha as miniaturas para usar ainda mais altura.
- O botão de ampliação no cabeçalho da Revelação recolhe miniaturas e histograma. O botão de restauração ao lado recupera o layout padrão (não altera a foto).
- Clique em Histograma RGB para expandir/recolher. Em janelas estreitas, Ajustes abre um painel inferior redimensionável acima das miniaturas.
- Ajustes globais e locais têm sliders mais altos; em um painel largo, são dispostos em duas colunas. A geometria da máscara fica recolhível sem esconder o botão de posicionamento.
- Os tamanhos e estados de exibição são guardados no próprio navegador. Duplo clique nas divisórias restaura o tamanho; setas, Shift+setas, Home e End também ajustam.
- A prévia editada acompanha os controles pela renderização local. Ela tem resolução reduzida para agilizar a interação; exportação mantém as regras da fase anterior. A edição em lote, Gemini e seu procedimento de teste/fallback não foram modificados.

## Verificação
Testes unitários da geometria, limites, teclado e armazenamento em `tests/studio-layout.test.mjs`.
