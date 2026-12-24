# Fase 3 — Interface profissional e produtividade em lote

Base: Fase 2 (inteligência editorial). A branch é separada; o motor fotográfico, os 12 perfis, a harmonização e o teste prévio do Gemini permanecem.

## Fluxo
- Novo lote: importação simplificada, preparação do perfil/intensidade, modo automático ou diagnóstico e demonstração.
- Studio: prévia grande não destrutiva, modos original/editada/divisão antes-depois, zoom, histórico RGB da prévia (sombras/realces extremos), painel Luz/Cor/Detalhe/Giro/IA, miniaturas, atalhos e controles numéricos.
- Grade: buscar pelo nome, filtrar status e marcas, ordenar, comparar miniaturas, selecionar visíveis, aprovar/revisar em grupo. A seleção continua ao mudar de visualização.
- Análise e exportação: quando há seleção, a ação é restrita a ela; caso contrário, ao lote. Uma foto manualmente ajustada pode ser exportada sem chamar o Gemini. O download individual mantém o formato configurado; ZIP permite ajustar formato, qualidade e sufixo. Falhas de ZIP permitem repetir somente a exportação dos itens com falha.
- Sincronização: escolha fotos selecionadas ou todas as outras; copie luz, cor, detalhe e/ou rotação. A opção inicial é somente cor; diagnósticos e grupos não escolhidos são preservados. A análise automática de uma foto manual solicita confirmação.
- Desfazer/refazer: transações da sessão atual (até 45), incluindo sincronização. A análise automática em lote reinicia o histórico de ajustes manuais. Sessões salvas não persistem a pilha de desfazer/refazer.
- Histórico: salvar sessão no menu de ações, ou continuar após uma análise. Original e metadados são gravados no IndexedDB local. A prévia é regenerada quando a sessão é aberta; sessões antigas que não têm original verificável ficam indisponíveis em vez de usar uma possível prévia editada como original. Não apaga os arquivos do computador.

## Verificação
- Testes unitários: escopo explícito, filtros/seleção, exportabilidade manual, cópia seletiva, desfazer/refazer, agrupamento de slider e distribuição do histograma.
- O histograma é aproximado, calculado a partir dos pixels da prévia; comparação dividida desabilitada com rotação/recorte, original e editada continuam acessíveis.
- Validar fotos reais do usuário, conexão Gemini com credencial válida, exportações de grande volume e fidelidade de saída é a Fase 4. Sem suporte RAW novo nesta fase.
