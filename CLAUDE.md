# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

# TerraVia Ops — guia para sessões futuras

Este arquivo é lido automaticamente no início de qualquer sessão do Claude
Code aberta nesta pasta (neste computador ou em outro). Serve pra uma sessão
nova (sem a memória acumulada desta máquina) entender rápido o que é este
projeto e como o usuário (Thiago) gosta de trabalhar.

## O que é este projeto

**TerraVia Ops** é um SaaS de monitoramento e agendamento de manutenção/
limpeza industrial, hoje usado pela Sodexo em contratos com a Vale (sites
como Mutuca, Fábrica/Viga Materiais, S11D, Sala de Controle de Correias).
Substitui planilha Excel + WhatsApp como fonte de verdade pra saber o status
de cada equipamento/área, agendar/encerrar OMs (ordens de manutenção), e
gerar o "Book de Aderência" (relatório de evidência fotográfica) pra Vale.

Usuários reais: Encarregados (fecham OM pelo celular, com fotos), Gerentes/
PCM/PCO/Admin Master (desktop, gerenciam agenda e relatórios), e alguns
perfis mobile dedicados (Inspeção de Ativo Vale, Liberação de Portaria pra
equipamento pesado, Técnico de Manutenção/Operação da Sala de Controle).

## Arquitetura

- **Frontend** (app principal; o módulo Armazém é um app à parte em
  `docs/armazem/`, ver seção própria abaixo): um único arquivo
  `docs/index.html` — HTML + CSS + JS vanilla,
  sem framework, sem build. `dashboard.html` na raiz é uma **cópia idêntica**
  (byte a byte) do mesmo arquivo — os dois **sempre têm que ficar iguais**.
- **Backend**: Supabase (Postgres + Auth + Storage + RLS). O usuário roda o
  SQL manualmente no SQL Editor do Supabase — não há acesso automatizado ao
  banco nesta sessão. `supabase/schema.sql` é o script idempotente
  (`create table if not exists`, `add column if not exists`) que o usuário
  cola inteiro sempre que precisa aplicar uma mudança de schema.
- **Hospedagem**: GitHub Pages (publica a partir de `docs/`) **e** Netlify
  (configurado via `netlify.toml`, publica a mesma pasta `docs/`) rodando em
  paralelo por enquanto — ainda não foi decidido aposentar o GitHub Pages.
- **PWA**: `docs/sw.js` (Service Worker, estratégia stale-while-revalidate,
  só cacheia o "shell" do app). Isso significa que toda atualização de
  código só aparece pra quem já tinha o app aberto depois de **dois reloads
  seguidos** (ou fechar/reabrir duas vezes) — é normal, não é bug.
- **Sem build step nenhum** — editar o HTML já é o deploy (depois do commit/
  push). Não existe suíte de testes nem linter; a verificação é o fluxo
  abaixo (`node --check` + preview com mock).
- **`sw.js` também tem cópia na raiz** (idêntica a `docs/sw.js`, como o
  `dashboard.html`) — se mexer num, copiar pro outro e dar `diff`.
- **Edge Functions** em `supabase/functions/` (`admin-manage-user`,
  `whatsapp-alerts-worker`): o usuário publica colando o código no painel do
  Supabase, igual ao SQL. O worker de WhatsApp ainda não tem provedor
  configurado — só marca a fila como `failed`, nunca finge que enviou.
- **Legado, ignorar**: `app.py`, `database.py`, `style.py`, `.streamlit/`,
  `requirements.txt`, `data/` e o `README.md` são o MVP original em Streamlit
  (SQLite local, calendário PCM/PCO). Não é o produto atual — o app de
  verdade é o `docs/index.html`. A config `calendario-app` do
  `.claude/launch.json` sobe esse legado; usar sempre `dashboard-static`.

## Fluxo de trabalho obrigatório pra qualquer mudança de código

1. Editar `docs/index.html`.
2. `cp docs/index.html dashboard.html` e `diff` pra confirmar que ficaram
   idênticos.
3. Extrair o `<script>` inline pra um arquivo temporário e rodar
   `node --check` nele, pra pegar erro de sintaxe antes de qualquer outra
   coisa.
4. Testar de verdade: `preview_start` (nome `dashboard-static` no
   `.claude/launch.json`) + `javascript_tool`, mockando `sb.from`/
   `sb.storage`/`state` (não há banco real acessível). **Importante**: `sb`
   é uma constante léxica no `<script>` da página, **não** é
   `window.sb` — sobrescrever `window.sb.from = ...` não faz nada; tem que
   referenciar `sb` puro dentro do `javascript_exec`. E cuidado com testes em
   várias chamadas separadas: o polling de 20s do desktop
   (`backgroundRefreshTick`) roda de verdade em background mesmo no preview
   e pode sobrescrever `state` entre uma chamada de teste e outra se `sb.from`
   não estiver mockado corretamente.
5. Só depois de testar: **perguntar "posso commitar e enviar (push)?" e
   esperar um "sim" explícito** antes de rodar `git commit`/`git push`. Isso
   vale mesmo que o usuário pareça claramente querer — ele prefere confirmar
   cada vez.
6. Commit com heredoc, mensagem explicando o *porquê* (não o *o quê* —
   isso já dá pra ver no diff), terminando com a linha
   `Co-Authored-By:` que o harness da sessão indicar (o modelo muda; não
   fixar um nome aqui).
7. Um aviso de `error: failed to delete '.git/worktrees/...': Permission
   denied` aparece em praticamente todo commit — é inofensivo (artefato de
   worktrees de sessões antigas do Claude Code), o commit/push funciona
   normalmente mesmo assim. Não tentar "corrigir" isso.
8. Se a mudança envolver `supabase/schema.sql`, sempre entregar pro usuário
   o trecho SQL novo pronto pra colar no SQL Editor do Supabase (ele não
   tem como rodar isso sozinho a partir do código).

## Padrões importantes do código

- **Tipo de Site** (`SITE_TYPE_OPTIONS`, `siteTypeFlags`/`siteTypeFromFlags`):
  3 sistemáticas mutuamente exclusivas — Industrial (tags = equipamento de
  verdade, ex: Mutuca), Predial (workflow de aprovação do cliente, ex: S11D,
  usa `isClientApprovalSite()`), Contrato de Materiais (tags = sub-áreas de
  armazém, ex: Fábrica/Viga Materiais, usa `isMaterialsContractSite()`).
  "Sala de Controle" (`correiasPanel`/`isCorreiasSite()`) é um **checkbox
  independente**, não faz parte dessa exclusividade — pode ligar em cima de
  qualquer um dos 3 tipos acima, porque é só um painel adicional lendo os
  mesmos dados, não uma sistemática nova.
- **Perfis mobile** (Encarregado, Inspeção, os 3 de Portaria, Técnico de
  Manutenção/Operação): nunca veem o shell desktop, cada um tem sua própria
  tela cheia (`#mobile-XXX-screen`, precisa da própria regra CSS
  `display:none; flex-direction:column; height:100vh;`) e ficam de fora do
  polling de 20s do desktop (lista `MOBILE_ONLY_ROLES`) — não têm nenhuma
  atualização automática de dados, só um botão manual de atualizar no
  cabeçalho (`MOBILE_REFRESH_ROLES`), sem gatilho automático nenhum (já
  tentamos um gatilho por `visibilitychange` e foi revertido — tirar foto
  pela câmera já dispara esse evento sozinho, e isso causava um bug real de
  corrida de dados no meio de um encerramento).
- **`reconcileBookings(rows)`**: sempre que `state.bookings` for atualizado a
  partir de uma busca no servidor (poll, refresh manual, `loadPersisted`),
  usar essa função — ela faz merge nos objetos **existentes** em vez de
  trocar a referência do array. Sem isso, qualquer operação em andamento que
  segura uma referência a um booking (ex: `confirmCloseBooking`, durante o
  upload de foto) fica órfã e a mudança dela nunca aparece na tela.
- **`mobileWriteInFlight`**: contador incrementado durante uma escrita em
  andamento no mobile (hoje só em `confirmCloseBooking`) — o botão de
  atualizar do mobile se recusa a rodar enquanto isso for `> 0`, pra nunca
  sobrescrever um encerramento no meio do envio.
- Terminologia (Equipamento/Sub-área/Área, Limpeza/Atividade) muda por tipo
  de site — sempre em `applyEquipTerminology()` e funções irmãs
  (`bookingTypeDisplayLabel`, etc.), nunca hardcoded na tela.

## Módulo Armazém (inventário VGR) — app separado em `docs/armazem/`

Segundo app, **independente** do `docs/index.html` (não herda o "dois arquivos
idênticos"): inventário/contagem cega de almoxarifado da Vale (site
`VGR_ARMAZEM`; `VGR_TESTE` = "VGR - Armazém (TESTE)" pra treino). Mesmo
Supabase e mesma sessão; `loginAs` do app principal redireciona os papéis
`ARM_*` (`ARM_OPERADOR`, `ARM_SUPERVISOR`, `ARM_GESTOR_VALE`, + `ADMIN`) pra
`armazem/`.

- **Telas**: `index.html` (login/roteamento por papel), `gestao.html/js`
  (notebook: endereços, itens, campanhas, equipes, divergências, etiquetas PDF),
  `campo.html/js` (celular do operador). `comum.js` expõe o namespace `TV`
  (supabase client, store, fila offline, beep, fotos). Vanilla, sem build.
- **Service worker próprio** (`docs/armazem/sw.js`, rede-primeiro, escopo
  `/armazem/`) — não tem o "dois reloads" do app principal. Ao testar no
  preview o SW antigo pode servir `comum.js` velho: desregistrar SW e limpar
  `caches` antes de concluir que "a mudança não pegou". O servidor
  `dashboard-static` serve a **raiz do repo**, então a URL é
  `/docs/armazem/index.html`.
- **SQL**: `supabase/armazem.sql` (idempotente, o usuário cola inteiro) é a
  fonte de verdade; scripts avulsos pra rodar rápido (`armazem_foto_item.sql`,
  `teste_criar_site.sql`, `teste_limpar_site.sql`) repetem trechos dele —
  mudou um, atualizar o outro. A lista de papéis também está em
  `supabase/schema.sql` e tem que bater.
- **Testes do SQL** (PGlite, Postgres em WASM, sem Supabase real):
  `cd supabase/testes && npm install && npm test` (um teste só:
  `node --test --test-name-pattern="16\." armazem.test.mjs`). Rodar sempre que
  mexer em `armazem.sql`; ele já pegou furo de RLS de verdade. Nada é testado
  contra o Supabase real — pedir ao usuário a mensagem de erro exata.
- **Regras que moldam o código**: contagem cega garantida no banco (operador só
  lê os próprios eventos; sem policy em `wh_expected_stock`/`wh_item_costs`);
  tabelas de evidência (`wh_count_events`, closures, decisions, audit_log,
  cost_history) são imutáveis por trigger + cadeia de hash SHA-256 por site —
  correção é um evento novo com `supersedes_id`, nunca UPDATE/DELETE. Toda
  policy confere site **e** papel; ADMIN administra mas não registra contagem;
  Gestor Vale nunca escreve.
- **Fila offline do campo**: eventos vão pra `localStorage` com UUID gerado no
  cliente e `upsert(..., {onConflict:'id', ignoreDuplicates:true})` (reenvio é
  idempotente); o encerramento de um endereço só passa se todas as linhas
  declaradas já chegaram.
- **Leitura por câmera** (só Android/Chrome, `BarcodeDetector` nativo; sem
  biblioteca): etiquetas de endereço têm payload `TVA1|L|<qr_token>`; eventos
  gravam `source` (`CAMERA`/`LEITOR`/`MANUAL`) e `scanned_code`. iPhone: botão
  desabilitado, o operador digita.
- **Fotos do catálogo**: bucket privado `warehouse-photos`, pasta
  `<site>/catalogo/`, coluna `wh_items.photo_path`; baixadas com a sessão e
  cacheadas no aparelho (`TV.itemPhotoUrl`, cache `tv-arm-fotos`, que o SW
  preserva). `loadItems`/`loadPack` tentam sem `photo_path` se o SQL ainda não
  foi rodado — manter esse fallback.
- Não commitar arquivos temporários de teste (`_t/`, `_design_ref/`) nem os
  `.pptx/.zip/.xlsx` soltos na raiz.

## Rotina semanal: planilhas de importação em massa (Sodexo)

Toda semana o usuário joga `Programação_Sodexo_Semana_NN.xlsx` na raiz e pede
"importação em massa de segunda a sexta". O resultado esperado são **N
arquivos `.xlsx` (um por dia útil, `Importacao_<Dia>_SemanaNN.xlsx`)** na raiz,
no formato da tela Importação em Massa com "Só programar" marcado (ver
`validateScheduleOnlyRow` em `docs/index.html`): uma única aba, colunas
`TAG, OM, DATA (dd/mm/aaaa), HORAS, DESCRICAO`. O importador lê só a primeira
aba, por isso um arquivo por dia — nunca um arquivo único com abas.

- Script pronto: `python scripts/importacao_semanal.py
  Programação_Sodexo_Semana_NN.xlsx . NN` (requer `openpyxl`). O layout muda de
  semana pra semana e de aba pra aba (às vezes há uma coluna de prioridade antes
  do LOCAL), por isso ele acha as colunas pelo **cabeçalho**, não pela posição.
  Tabelas laterais à direita **não** fazem parte da programação. HORAS = coluna
  **HH** (não HT). OM escrita como "REPETIR 2026…" ou "om 2026…" é aceita.
- Extração da TAG a partir de `LOCAL` (hierárquico, separado por `-`): se
  algum segmento começa com `MBR_`, a tag é esse segmento sem o prefixo
  (mesmo que haja sufixo depois, ex. `…MBR_27TC16A-17ER` → `27TC16A`); senão,
  o último segmento (se o último for sufixo de correia `NNER`, ex.
  `…-12TC10A-19ER`, vale o anterior). Exceção confirmada: `…BALAN-BALAN_APIA` → `BALAN_APIA`.
- Exclui: linhas sem OM numérica (cabeçalhos de área, avisos tipo "PARADA
  BOMBA 40BA01S", OM `NA`/`N/A`, "FERIADO") e `LOCAL` sem hífen. Sempre listar
  as excluídas ao usuário, em especial as que têm OM real mas tag ilegível
  (ex.: OM escrita como "REPETIR OM 2026…" ou `LOCAL=USINA_UMD` com OM
  numérica) — perguntar em vez de adivinhar.
- Dia sem OMs (feriado) → não gerar arquivo vazio, só avisar.
- Tags sem underscore (`65TC01`, `12TC09A`, `40MG02`…) são normais. Já
  `PREDIO`, `ED_FOSSO`, `PY_DRENA`, `ED_PRINC`, `03ER` nunca foram
  confirmadas como tags existentes no site — sinalizar, não omitir.
- Limite do sistema: 50 lançamentos por dia; HORAS em branco é aceito.
- Não subir nada no sistema: só gerar/entregar os arquivos (`SendUserFile`).
  Os `Importacao_*.xlsx` e a planilha-fonte ficam sem commit (untracked).

## Como o usuário gosta de trabalhar

- Mandar arquivos/scripts completos pra colar, não trechos pra juntar à mão.
- Sempre confirmar antes de commit/push, mesmo em mudanças pequenas.
- Testar de verdade (via preview + mock) antes de dizer que algo está
  pronto — não só ler o código e assumir que funciona.
- Prefere explicações diretas e concretas (números reais, causa raiz clara)
  em vez de genéricas.
- Prefere que eu tome a decisão técnica e explique o porquê, em vez de
  listar várias opções neutras — mas apresento o trade-off principal quando
  a decisão é dele (arquitetura, custo, prioridade).
- **Aviso de PWA em cache**: sempre que uma mudança for entregue, lembrar que
  precisa de dois reloads (ou fechar/reabrir duas vezes) pra aparecer —
  isso já causou confusão várias vezes ("não funcionou" quando na verdade só
  precisava recarregar de novo).

## Contexto de negócio (pode ficar desatualizado — confirmar se relevante)

- Piloto ativo com Vale/Sodexo, plano Supabase Pro e Netlify (free) já
  contratados.
- Usuário planeja eventualmente cobrar por esse sistema como produto — já
  discutimos riscos (repositório público/privado ainda não confirmado,
  versão do Supabase JS não travada, ausência de testes automatizados,
  "fator de ônibus 1" por ser mantido por uma única pessoa).
- Ideia em aberto, ainda não construída: uma "Central de Gestão de
  Contratos Vale" — visão gerencial pra Vale (dono do contrato) cruzar o
  desempenho de vários prestadores (Sodexo e futuros outros) nos mesmos
  sites, separada da tela operacional que a Sodexo já usa.
