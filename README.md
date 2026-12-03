<img width="32" height="32" alt="pasted_file_ztVEoa_image" src="https://github.com/user-attachments/assets/9da26a25-2ef6-481c-8178-4142f3d9d9a5" />

## LastPage

**Capture, organize e recupere as páginas que você deseja guardar.**

LastPage é uma extensão para o navegador Chrome que salva os URLs visitados em sites e caminhos explicitamente autorizados pelo usuário. Ela mantém as visitas de diferentes abas como registros independentes e permite reabrir os endereços salvos.

> **Status do projeto:** versão `0.6.0` — implementação para Chrome e testes manuais concluídos pelo usuário; testes automatizados aprovados. A preparação para distribuição está em andamento. **O LastPage ainda não foi publicado na Chrome Web Store.**

---

## Sumário

- [Visão geral](#visão-geral)
- [Funcionalidades](#funcionalidades)
- [Privacidade e armazenamento de dados](#privacidade-e-armazenamento-de-dados)
- [Como a captura funciona](#como-a-captura-funciona)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Requisitos](#requisitos)
- [Instalação no Chrome](#instalação-no-chrome)
- [Execução dos testes automatizados](#execução-dos-testes-automatizados)
- [Status da validação](#status-da-validação)
- [Limitações conhecidas](#limitações-conhecidas)
- [Plano de distribuição](#plano-de-distribuição)
- [Referências técnicas](#referências-técnicas)

## Visão geral

O LastPage é desenvolvido com **Chrome Extensions Manifest V3**. Ele utiliza permissões opcionais de acesso a hosts, permitindo que o usuário escolha quais sites a extensão poderá monitorar.

A extensão foi projetada para preservar o endereço de uma página visitada, e não o estado completo da página. Ao reabrir um registro, ela navega até o URL salvo; não restaura o conteúdo de formulários, a posição de rolagem, a reprodução de vídeos ou outros estados da página.

## Funcionalidades

- **Captura seletiva:** monitora somente os hosts e caminhos configurados e autorizados pelo usuário.
- **URLs completos:** salva o endereço completo, incluindo o caminho e os componentes do URL.
- **Visitas independentes:** mantém registros separados e identificadores de sessão de aba para visitas em abas diferentes, mesmo quando o URL é o mesmo.
- **Recuperação de páginas:** abre um URL salvo individualmente em uma nova aba, sem fechar a aba atual.
- **Categorias:** permite criar, renomear e excluir categorias, além de atribuí-las a sites e registros individuais.
- **Preferências locais:** permite configurar retenção, idioma e tema claro ou escuro.
- **Interface bilíngue:** português brasileiro e inglês, compartilhada pelo painel e pelo popup.
- **Controles de retenção:** permite escolher 7, 30, 90, 180 ou 365 dias, ou desativar a exclusão automática.
- **Gerenciamento de permissões:** permite revisar os hosts configurados, conceder ou revogar o acesso opcional e manter as regras e os registros existentes quando o acesso é revogado.

## Privacidade e armazenamento de dados

A privacidade é um dos princípios centrais do projeto.

### O que é armazenado

O LastPage armazena suas informações localmente no perfil do Chrome:

- URL e nome do host salvos.
- Identificador aleatório do registro.
- Identificador interno da sessão da aba.
- Identificador e nome do site.
- Data e hora da visita e, quando aplicável, data e hora do fechamento da aba.
- Associação com uma categoria.
- Regras dos sites e preferências da extensão.

As regras dos sites, categorias e registros são armazenados usando `chrome.storage.local`. As preferências de idioma e tema são armazenadas no `localStorage` da página da extensão.

### O que não é coletado

A extensão não coleta nem armazena:

- Texto ou conteúdo das páginas.
- Senhas ou valores de formulários.
- Cookies.
- Atividade de navegação em sites que não tenham sido configurados e autorizados.
- Dados enviados para serviços externos.

O script de conteúdo não inspeciona o DOM da página nem lê textos, formulários, cookies ou outros conteúdos. Ele verifica localmente a regra configurada para o host e o caminho e envia à extensão somente o URL correspondente.

O manifesto não solicita a permissão `history` nem acesso obrigatório a todos os sites. O acesso aos sites é solicitado por meio de permissões opcionais de host e iniciado por uma ação do usuário.

## Como a captura funciona

1. O usuário cria uma regra de site no painel.
2. O LastPage solicita a permissão opcional para o host correspondente.
3. Quando o acesso é concedido, a extensão registra dinamicamente um script de conteúdo isolado para o host autorizado.
4. O script de conteúdo verifica se o URL atual corresponde à regra configurada para o host e o caminho.
5. Um URL correspondente é enviado ao service worker em segundo plano e salvo localmente.
6. Cada registro recebe seu próprio identificador e é associado a uma sessão interna da aba.

### Aplicações de página única (SPA)

Para detectar alterações de URL em aplicações de página única compatíveis, o script de conteúdo utiliza o evento `currententrychange` da Navigation API, com `popstate` e `hashchange` como sinais alternativos.

Essa abordagem evita declarar a permissão `webNavigation`, que geraria um aviso de permissão mais abrangente relacionado ao histórico de navegação. Alterações de URL realizadas por mecanismos não contemplados por esses eventos poderão exigir uma estratégia complementar em uma versão futura.

### Retenção

A idade de um registro é calculada a partir do momento em que sua aba foi fechada. Registros associados a abas que ainda estão abertas não expiram automaticamente.

Um alarme diário agenda a verificação de limpeza. A limpeza também é acionada quando uma aba é fechada, quando o Chrome é iniciado ou quando a configuração de retenção é salva. Antes que uma alteração na retenção remova registros expirados, o painel exibe quantos registros seriam excluídos e solicita confirmação.

## Estrutura do projeto

Os principais arquivos e diretórios são:

```text
LastPage/
├── manifest.json
├── background.js
├── content.js
├── app.js
├── i18n.js
├── popup.html
├── dashboard.html
├── styles.css
├── icons/
│   ├── lastpage-source.png
│   ├── icon16.png
│   ├── icon32.png
│   ├── icon48.png
│   └── icon128.png
└── tests/
    └── background.test.cjs
```

| Arquivo ou diretório | Responsabilidade |
|---|---|
| `manifest.json` | Configuração do Manifest V3, service worker, permissões, páginas da extensão e ícones. |
| `background.js` | Coordena permissões e scripts registrados, valida mensagens, salva URLs, acompanha sessões de abas fechadas e executa a limpeza por retenção. |
| `content.js` | É executado somente em hosts autorizados, verifica as regras de host e caminho e envia os URLs correspondentes. |
| `app.js` | Implementa as interações do painel e do popup, incluindo regras de sites, categorias, registros e preferências. |
| `i18n.js` | Fornece os textos da interface em português (Brasil) e inglês. |
| `popup.html` | Janela compacta da extensão. |
| `dashboard.html` | Interface completa de gerenciamento. |
| `styles.css` | Estilos compartilhados da interface e temas. |
| `icons/` | Arte de origem e ícones PNG utilizados pela extensão. |
| `tests/background.test.cjs` | Testes automatizados do comportamento do arquivo `background.js`, usando APIs simuladas do Chrome. |

## Requisitos

Para instalar e trabalhar com a versão atual do projeto, você precisa de:

- Google Chrome.
- Arquivos do projeto LastPage.
- Node.js 18 ou superior para executar os testes automatizados.
- Visual Studio Code ou outro editor de código (recomendado).

A implementação atual tem como alvo o Chrome. A compatibilidade com Edge, Brave, Opera e Firefox ainda não foi validada e não deve ser presumida.

## Instalação no Chrome

Atualmente, o LastPage é instalado manualmente pelo modo de desenvolvedor.

1. Baixe ou clone este repositório.
2. Extraia os arquivos do projeto, caso tenha baixado um arquivo ZIP.
3. Abra o Google Chrome e acesse `chrome://extensions`.
4. Ative o **Modo do desenvolvedor**.
5. Clique em **Carregar sem compactação** (*Load unpacked*).
6. Selecione a pasta do projeto que contém o arquivo `manifest.json`.
7. Abra o painel do LastPage.
8. Adicione uma regra de site e conceda a permissão opcional de host quando o Chrome solicitar.
9. Visite um URL que corresponda à regra configurada. O URL correspondente deverá aparecer nos registros.

### Atualizar uma instalação existente sem substituir intencionalmente os dados

1. Faça uma cópia de segurança da pasta atualmente carregada no Chrome.
2. Copie os arquivos atualizados do projeto para essa mesma pasta; não altere sua localização.
3. Abra `chrome://extensions` e clique em **Recarregar** no LastPage.
4. Se o Chrome exibir uma confirmação de permissão, revise-a e aprove somente se estiver de acordo.
5. Abra o painel e verifique se os sites, as categorias, as preferências e os registros existentes continuam presentes.

Evite remover e reinstalar a extensão quando quiser preservar os dados armazenados localmente.

## Execução dos testes automatizados

A suíte de testes utiliza o executor de testes integrado ao Node.js e não exige a instalação de pacotes adicionais.

Na pasta raiz do projeto, execute:

```bash
node --test tests/background.test.cjs
```

Para verificar a sintaxe do JavaScript, a validação do projeto também utiliza `node --check` nos scripts.

## Status da validação

### Validação automatizada

A execução mais recente registrada apresentou:

- **7 testes automatizados aprovados.**
- Verificações estáticas aprovadas para a sintaxe do JavaScript, o JSON do Manifest V3, os arquivos locais referenciados, os IDs HTML exclusivos e a ausência da permissão `history` e do acesso obrigatório a todos os sites.

Os testes automatizados abrangem:

- Correspondência de host e caminho, incluindo limites de segmentos do caminho.
- Verificação de protocolo e host exato.
- Correspondência de subdomínios explicitamente habilitada.
- Captura de URLs válidos e rejeição de URLs não correspondentes ou de quadros secundários.
- Sessões independentes para abas diferentes e prevenção de capturas duplicadas consecutivas na mesma aba.
- Tratamento de falhas na gravação do armazenamento.
- Confirmação antes da limpeza destrutiva por retenção.
- Preservação de registros de abas abertas e exclusão direcionada de registros.

### Validação manual no Chrome

As anotações do projeto registram que o usuário concluiu os testes funcionais manuais no Chrome e confirmou que a extensão funcionou conforme esperado. Esses testes incluíram:

- Captura somente de URLs dentro das regras autorizadas.
- Manutenção de visitas independentes em abas diferentes.
- Detecção de alterações de URL em SPAs compatíveis.
- Reabertura de um registro em uma nova aba.
- Preservação dos registros após fechar abas e reiniciar o Chrome.
- Criação, edição e exclusão de categorias.
- Alteração das preferências de idioma, tema e retenção.
- Revogação e concessão de permissões opcionais de host.

### O que a validação não garante

Os testes automatizados utilizam APIs simuladas do Chrome. Eles não substituem os testes no navegador real.

Ainda não foi realizado nenhum benchmark quantitativo de uso de memória, tempo de resposta ou consumo de recursos do service worker. A avaliação atual de desempenho é estrutural e qualitativa, não uma medição laboratorial.

## Limitações conhecidas

- O Chrome é o navegador atualmente compatível e testado manualmente.
- Outros navegadores baseados em Chromium e o Firefox ainda precisam de testes de compatibilidade.
- A reabertura de uma página restaura somente seu URL, não o estado interno anterior da página.
- As alterações de URL em SPAs são detectadas somente pelos eventos da Navigation API e pelos eventos alternativos descritos anteriormente.
- A suíte automatizada simula as APIs do Chrome; o comportamento no navegador real ainda precisa continuar sendo verificado manualmente.
- O desempenho ainda não foi medido por meio de benchmarks quantitativos.

## Plano de distribuição

O projeto está na etapa de preparação para uma possível distribuição.

- [x] Base do Manifest V3 e implementação para Chrome.
- [x] Permissões seletivas para sites.
- [x] Captura local de URLs e sessões independentes de abas.
- [x] Recuperação de páginas em uma nova aba.
- [x] Gerenciamento de categorias.
- [x] Configurações de idioma, tema e retenção.
- [x] Suíte de testes automatizados.
- [x] Revisão estática inicial do manifesto e dos arquivos de execução.
- [x] Pacote inicial de distribuição preparado com arquivos de execução e ícones PNG.
- [ ] Confirmar a aparência do ícone na barra de ferramentas do Chrome.
- [ ] Revisar os materiais de apresentação da Chrome Web Store e os requisitos aplicáveis à publicação.
- [ ] Publicar na Chrome Web Store.
- [ ] Validar a compatibilidade com navegadores adicionais.

**A extensão ainda não foi enviada para análise nem publicada na Chrome Web Store.** Preparar um pacote de distribuição não significa que a loja tenha aprovado ou disponibilizado a extensão.

## Referências técnicas

- [Chrome Extensions — API Scripting](https://developer.chrome.com/docs/extensions/reference/api/scripting)
- [Chrome Extensions — Scripts de conteúdo](https://developer.chrome.com/docs/extensions/develop/concepts/content-scripts)
- [Chrome — Navigation API](https://developer.chrome.com/docs/web-platform/navigation-api)
- [MDN — Evento `currententrychange`](https://developer.mozilla.org/en-US/docs/Web/API/Navigation/currententrychange_event)
- [Chrome Extensions — Permissão `webNavigation`](https://developer.chrome.com/docs/extensions/reference/api/webNavigation)
- [Chrome Extensions — Avisos de permissões](https://developer.chrome.com/docs/extensions/reference/permissions-list)

---

O LastPage é um projeto independente e não possui vínculo com o Google ou com a equipe do Chrome.
Este projeto foi feito e produzido por Inteligência Artificial com de acordo com a Lei Geral de Proteção de Dados Pessoais (LGPD) do Brasil.
