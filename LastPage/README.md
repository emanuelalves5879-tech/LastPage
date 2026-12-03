# LastPage — captura, organização, configurações e preparação para distribuição

Este repositório reúne a extensão Chrome LastPage em Manifest V3, incluindo os recursos implementados nas etapas anteriores, a suíte automatizada e os primeiros itens de preparação para distribuição. A publicação na Chrome Web Store ainda não foi feita.

Nas etapas 5 a 8, foram implementadas a captura local de URLs nos hosts e caminhos autorizados, registros independentes por aba, recuperação em nova aba, categorias e configurações locais. Cada registro tem ID próprio; abas diferentes não são agrupadas automaticamente.

## Arquivos principais
- `manifest.json`: inclui o service worker, `scripting`, `alarms` e hosts apenas opcionais (`http://*/*`, `https://*/*`); não inclui `webNavigation` nem `history`.
- `background.js`: sincroniza scripts com permissões e regras atuais, valida mensagens, grava URLs em `chrome.storage.local`, marca sessões fechadas e aplica retenção local agendada.
- `content.js`: script isolado e dinamicamente registrado só nos hosts autorizados; confere localmente a regra host/caminho e envia apenas a URL correspondente. Não acessa DOM, texto, formulários, cookies ou conteúdo da página.
- `app.js`, `i18n.js`, `popup.html`, `dashboard.html`, `styles.css`: apresentam a interface em português brasileiro ou inglês, tema claro/escuro, retenção, privacidade e gerenciamento de hosts opcionais.
- `icons/`: vetor-fonte da marca e PNGs em 16, 32, 48 e 128 px referenciados pelo manifesto.
- `tests/background.test.cjs`: testes automatizados do service worker executáveis com `node --test`.

## Atualizar mantendo seus dados
1. Faça uma cópia da pasta de extensão atualmente carregada.
2. Copie os arquivos desta pasta `LastPage-etapa-4` por cima da **mesma pasta carregada no Chrome**, sem mudar sua localização.
3. Acesse `chrome://extensions` e clique em **Recarregar** no LastPage. O Chrome pode pedir confirmação caso alguma permissão nova apareça.
4. Abra o painel. Se a autorização do host já foi concedida, as regras compatíveis começam a capturar automaticamente. Se estiver pendente, clique em **Regras** e autorize o host. O Chrome pode exibir uma confirmação por permissões alteradas.
5. Navegue para uma nova página dentro do caminho permitido ou atualize a página. Os registros antigos da Etapa 4 não existem; os novos começam a aparecer a partir desta etapa.

## Testes de aceitação no Chrome
1. Cadastre uma regra em `https://example.com/estudos`, escopo **Somente este caminho e seus subcaminhos**, e conceda a permissão do domínio.
2. Abra duas abas no mesmo endereço permitido e atualize ambas. Devem aparecer dois registros independentes com IDs/sessões de aba diferentes.
3. Na primeira aba, abra uma rota descendente, por exemplo `/estudos/aula`. Deve aparecer outro registro na lista.
4. Se possível, teste numa aplicação SPA: um `pushState`, `replaceState` ou navegação voltar/avançar que altere o URL deve atualizar o registro. O script usa o evento `Navigation.currententrychange` e os sinais `popstate`/`hashchange` como fallback.
5. Abra `/estudos-antigos` e um host não autorizado, como `evil-example.com`. Não devem ser adicionados registros.
6. Clique em **Abrir em nova aba** num registro. A aba atual deve permanecer aberta; o registro não deve desaparecer.
7. Feche uma aba monitorada. Os registros dessa sessão passam a indicar que a aba foi fechada, mas continuam armazenados.
8. Em **Regras**, remova o host autorizado ou a regra. A extensão deve parar de enviar e registrar novas URLs desse escopo. Registros já salvos permanecem.
9. Reinicie o Chrome e confirme que os registros continuam no painel.

## Como funciona a detecção de SPA
`webNavigation` consegue reportar `onHistoryStateUpdated`, mas o Chrome associa essa permissão ao aviso “Read your browsing history”. Para evitar esse acesso amplo, esta implementação não a declara. Em vez disso, um content script isolado e dinamicamente registrado observa apenas o host autorizado. Ele escuta `Navigation.currententrychange`, que cobre entradas de navegação atualizadas pela History API em navegadores compatíveis, além de `popstate` e `hashchange`. Páginas que alterem a barra de endereço por mecanismos não cobertos ou por código não padrão podem exigir uma estratégia complementar em teste futuro.

## Dados e privacidade
Cada registro contém ID aleatório, ID interno da sessão da aba, ID/nome do site, hostname, URL completa, horário de visita e horário de fechamento da aba. Sites, regras, categorias e preferências também ficam no perfil local do Chrome. Não armazenamos título ou conteúdo da página. O painel mostra todos os registros; o popup mostra até quatro.

## Etapa 8 — configurações, privacidade e idiomas

Em **Configurações**, a retenção aceita 7, 30, 90, 180 ou 365 dias, ou **Nunca excluir automaticamente**. A idade é calculada a partir do momento em que a aba foi fechada; registros de sessões ainda abertas não expiram. Ao salvar uma opção que removerá registros já vencidos, o painel mostra a quantidade prevista e pede confirmação. O service worker revalida essa quantidade antes de excluir qualquer dado. A permissão `alarms` agenda uma verificação diária, sem consultas contínuas; a mesma limpeza também ocorre ao fechar uma aba, iniciar o Chrome ou salvar a retenção.

O idioma (Português brasileiro ou English) e o tema claro/escuro são preferências locais no armazenamento da página da extensão (`localStorage`). O seletor de idioma fica no painel; a escolha também se aplica ao popup. A lista **Permissões de sites** mostra apenas hosts presentes em regras configuradas. A concessão usa permissões opcionais e é iniciada por um clique do usuário. Revogar um host interrompe a captura correspondente, mas mantém a regra e os registros existentes; as regras podem ser autorizadas novamente no painel.

### Teste de aceitação no Chrome (Etapa 8)
1. Atualize os arquivos na mesma pasta da extensão e clique em **Recarregar** em `chrome://extensions`. Abra o painel; confirme que os sites, categorias e registros da Etapa 7 continuam presentes.
2. Em **Idioma**, escolha **English**. Confirme que o painel, os diálogos, o popup e os rótulos dinâmicos ficam em inglês. Feche e abra o painel e popup e confirme que a opção permanece. Depois volte a **Português (Brasil)**.
3. Em **Tema**, selecione **Escuro** e confirme que popup e painel mudam para o tema escuro. Alterne para **Claro** e confirme a persistência ao reabrir as interfaces.
4. Em **Retenção**, selecione **Nunca excluir automaticamente** e salve; em seguida selecione 7 dias e salve. Confirme que a preferência aparece selecionada depois de reabrir o painel. Registros de abas abertas devem continuar presentes.
5. Se existirem registros de abas fechadas mais antigos que a opção escolhida, tente salvar a opção e confirme que o aviso informa a quantidade. Cancele primeiro e verifique que nada foi removido; repita e confirme somente se estiver de acordo. Registros de abas abertas e registros fechados ainda dentro do prazo devem permanecer.
6. Em **Permissões de sites**, confira os hosts das regras configuradas. Revogue um host de teste e confirme a mensagem de parada da captura, a preservação da regra e dos registros existentes e o estado **Acesso não concedido**. Navegue no host: novas URLs não devem ser gravadas.
7. Conceda novamente o mesmo host pelo botão correspondente e aceite a solicitação nativa do Chrome. Confirme que o estado volta a **Acesso concedido** e que a captura retorna apenas dentro da regra existente.
8. Confira as informações de privacidade: os dados permanecem locais; não há envio para serviços externos, coleta de conteúdo de páginas, senhas ou formulários; o manifesto não solicita `history` nem acesso obrigatório a todos os sites.

O usuário confirmou que os testes da Etapa 8 foram concluídos e aprovados no Chrome. As verificações estáticas não substituem esses testes reais.

Conceder host permission não restaura o estado interno do site (formulários, rolagem ou vídeos). Reabrir significa somente navegar para o endereço salvo.

## Fontes técnicas
- Chrome — [Scripting API](https://developer.chrome.com/docs/extensions/reference/api/scripting)
- Chrome — [Content scripts](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)
- Chrome — [Navigation API](https://developer.chrome.com/docs/web-platform/navigation-api)
- MDN — [Navigation currententrychange](https://developer.mozilla.org/en-US/docs/Web/API/Navigation/currententrychange_event)
- Chrome — [webNavigation permission](https://developer.chrome.com/docs/extensions/reference/api/webNavigation)
- Chrome — [Permission warnings](https://developer.chrome.com/docs/extensions/reference/permissions-list)


## Etapa 6 — persistência e recuperação

A base de persistência já utiliza `chrome.storage.local`; sites, registros e sessões ficam no perfil local do Chrome. Cada registro e cada sessão usa um identificador aleatório próprio, sem depender do ID temporário da aba como identificador permanente. As gravações de captura, fechamento e substituição de abas agora são serializadas no service worker para reduzir condições de corrida entre atualizações.

Na inicialização do navegador, o LastPage confere as sessões salvas com as abas atualmente abertas. Uma sessão só é mantida se a aba correspondente ainda existir e estiver no mesmo endereço salvo. Se não for possível confirmá-la, os registros permanecem armazenados e são marcados como pertencentes a uma aba fechada; uma navegação posterior cria uma nova sessão.

### Teste de aceitação no Chrome (Etapa 6)
1. Com uma regra já autorizada, visite uma página correspondente e aguarde o registro aparecer no popup ou painel.
2. Feche o Chrome completamente e abra-o novamente. Não remova nem reinstale a extensão.
3. Abra o painel. O registro e o endereço devem continuar presentes. Se a aba monitorada não tiver sido restaurada exatamente no mesmo endereço, o registro pode aparecer como de aba fechada, mas não deve desaparecer.
4. Se o Chrome restaurar a aba no mesmo endereço salvo, ela pode continuar identificada como aberta. Navegue para outro endereço dentro da regra e confirme que um novo registro é criado.
5. Feche uma aba monitorada e confirme que seus registros continuam presentes e passam a indicar aba fechada.

As verificações automatizadas desta etapa eram estáticas; o usuário posteriormente confirmou que testou a persistência e que os dados foram mantidos após reiniciar o Chrome.


## Etapa 7 — recuperação e organização

A recuperação individual já abria o endereço em uma nova aba e permanece igual. Agora o painel também permite criar, renomear e excluir categorias; atribuir uma categoria ao cadastrar ou editar um site; consultar essa categoria junto aos sites e registros; editar a categoria de um registro individual sem alterar seu endereço ou data; e excluir um registro específico.

As categorias ficam em `chrome.storage.local` como objetos `{ id, name, createdAt }`. Sites guardam `categoryId`. Por padrão, registros mostram a categoria atual do site associado; também é possível atribuir uma categoria específica a um registro. A opção **Usar categoria do site** restaura esse vínculo. Registros antigos continuam válidos; se seu site associado não existir mais ou estiver sem categoria, aparecem como **Sem categoria**.

Ao excluir uma categoria, o LastPage pede confirmação e atualiza em uma única gravação os dados de categorias, sites e registros associados. Sites e registros não são apagados; os associados ficam sem categoria. Alterações de categoria e exclusões de registros passam pelo service worker e são serializadas com as capturas para evitar que uma navegação simultânea sobrescreva essas mudanças.

### Teste de aceitação no Chrome (Etapa 7)
1. Atualize a extensão na mesma pasta, recarregue-a em `chrome://extensions` e abra o painel.
2. Em **Categorias**, crie `Estudos`; tente criar outra categoria com o mesmo nome e confirme que o duplicado é recusado.
3. Edite um site e atribua `Estudos`. Confirme que o site mostra a categoria. Navegue no site autorizado e confira a categoria no novo registro, no painel e no popup.
4. Em um registro, clique em **Editar**, escolha outra categoria e salve. Confirme que a URL e a data permanecem iguais. Depois escolha **Usar categoria do site** e confirme que o vínculo foi restaurado.
5. Use **Abrir em nova aba** e confirme que a aba atual permanece aberta e o registro continua na lista.
6. Em um registro, clique em **Excluir** e confirme. Só aquele registro deve sumir; a aba e os demais registros continuam intactos.
7. Exclua a categoria `Estudos` e confirme a ação. O site e os registros devem continuar armazenados, aparecendo como **Sem categoria**.
8. Crie outra categoria, atribua-a a um site e confirme que os dados permanecem depois de recarregar o painel e a extensão.

Não foi feita automação de interface neste ambiente. O usuário confirmou que os testes funcionais da Etapa 7 foram concluídos com sucesso no Chrome.


## Etapa 9 — testes e otimização (validada)

Esta etapa adiciona uma suíte automatizada sem bibliotecas externas em `tests/background.test.cjs`. Ela executa o service worker em um contexto Node.js com APIs do Chrome simuladas, de modo que erros de regra e de mutação de dados possam ser repetidos sem alterar o perfil real do navegador. Para executar no Windows, abra o terminal do VS Code na pasta do projeto e rode `node --test tests/background.test.cjs` (Node.js 18 ou superior; não é necessário instalar pacotes).

### Cobertura automatizada executada

- Correspondência por domínio e caminho: limites de segmento (`/study` não aceita `/study-old`), protocolo, host exato e subdomínio explicitamente permitido.
- Captura: registra a URL válida com identificadores próprios, rejeita frame secundário e URL/origem não correspondente e evita duplicata consecutiva na mesma aba, mantendo abas distintas como sessões distintas.
- Falhas e mutações: simula falha de escrita no armazenamento e confirma que a próxima mutação ainda funciona; testa confirmação exata antes de retenção destrutiva, preservação de registro aberto e exclusão somente do registro indicado.
- Revisão estática adicional: `node --check` nos scripts, JSON do Manifest V3, ausência de permissão `history` e de hosts obrigatórios, IDs HTML únicos e existência dos arquivos referenciados localmente.

Resultado desta execução no ambiente de desenvolvimento: **7 testes automatizados passaram**; verificações estáticas e estruturais também passaram. Os erros de log correspondentes a escrita recusada, confirmação de retenção divergente e ID inexistente são cenários negativos propositais, cobertos com sucesso. Nenhuma correção de código de produto foi necessária a partir desses casos.

### Limites importantes da validação

As APIs simuladas não substituem o Chrome. Não foram exercitados nesta etapa a interface visual real, os diálogos nativos de permissão, a reinicialização real do navegador, a restauração de abas, uma SPA real, o agendamento real do alarme, nem medidos tempo de resposta, memória ou consumo do service worker em hardware do usuário. O teste de falha cobre uma gravação recusada do mock, não todas as falhas possíveis do perfil/armazenamento. A auditoria de desempenho realizada aqui é estrutural, não um benchmark: a extensão evita polling contínuo e a limpeza é agendada diariamente, mas listas muito grandes precisam de observação prática antes de qualquer otimização arquitetural.

### Roteiro de verificação no Chrome

Em 2 de dezembro de 2026, Emanuel informou que a extensão estava funcionando perfeitamente no Chrome após os testes manuais. A lista a seguir fica como roteiro de repetição e diagnóstico; não representa um benchmark quantitativo.

1. Faça uma cópia de segurança da pasta atualmente carregada. Copie os arquivos desta versão para a mesma pasta da extensão (incluindo a pasta `tests`, embora ela não seja necessária para executar a extensão) e recarregue em `chrome://extensions`.
2. Confirme que sites, regras, categorias, preferências e registros continuam presentes; reinicie o Chrome e confira novamente a persistência.
3. Com uma regra de caminho autorizada, visite o caminho permitido e um caminho vizinho fora do prefixo. O permitido deve ser registrado, o vizinho não. Repita em abas diferentes com a mesma URL e confirme registros independentes.
4. Em uma SPA conhecida, teste navegação por `pushState`/`replaceState` e voltar/avançar; confirme que mudanças elegíveis são registradas sem recarregar a página.
5. Feche uma aba monitorada. Confira o estado de aba fechada e teste uma retenção curta com registros de teste antigos e recentes: cancelar a confirmação não deve excluir nada; confirmar deve excluir apenas os fechados vencidos e manter os abertos.
6. Recupere uma página, exclua um registro de teste e edite categorias. Confirme que recuperar abre uma nova aba, que a exclusão não fecha abas e que categorias não apagam sites/registros.
7. Revogue uma permissão opcional e confirme que a captura para naquele host, mas que regra e registros permanecem. Autorize novamente e confirme o retorno da captura dentro das regras.
8. Examine popup e painel nos temas claro/escuro e nos dois idiomas; teste navegação por teclado, foco visível, mensagens de erro, layout estreito e controles de retenção/permissões.
9. Se houver um volume grande de registros, observe a abertura do painel e do popup e relate lentidão perceptível ou consumo anormal. Não apague seus dados reais para realizar esse teste.

**Status:** Etapa 9 validada pelo usuário. A suíte automatizada passou com 7 testes; as verificações estáticas passaram; o usuário testou a extensão no Chrome e relatou que tudo funcionou perfeitamente. Não foi feito benchmark quantitativo de memória, tempo de resposta ou consumo de recursos; a observação de desempenho foi funcional/qualitativa, não uma medição de laboratório.

## Etapa 10 — preparação para distribuição (em andamento)

### Ícones da extensão

O ícone do atalho da extensão no Chrome agora usa a imagem fornecida pelo usuário, armazenada como `icons/lastpage-source.png`. Os PNGs de 16, 32, 48 e 128 px foram redimensionados dessa imagem para o manifesto. Essa troca é somente do ícone da barra/atalho: o logotipo exibido dentro do popup e do painel não foi alterado. A versão permanece `0.6.0`, pois ainda não houve decisão de liberar `1.0.0`.

### Revisão e próximos itens

- Manifesto revisado: Manifest V3, permissões declaradas usadas pelo código e hosts opcionais; não há permissão `history` nem dependência externa executável detectada na revisão estática.
- O pacote limpo de extensão contém somente o manifesto, os arquivos necessários em tempo de execução e os PNGs de ícone. Testes, README e imagem-fonte ficam fora do ZIP de distribuição.
- Confirmar a aparência do ícone na barra do Chrome do usuário.
- Revisar os materiais de listagem e requisitos aplicáveis da Chrome Web Store antes de uma eventual publicação. Esta preparação não publica nem envia o pacote à loja.
