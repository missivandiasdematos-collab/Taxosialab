# Backlog de melhorias — Taxosia Lab

## ✅ RODADA 24 (auditoria técnica) — erros encontrados e corrigidos

Nenhuma regra nova, nenhum filtro novo, nenhuma mudança de estratégia. Só defeito real.

| # | problema real (medido) | correção |
|---|---|---|
| 1 | **Pipeline visual mentia**: 7 etapas animadas por `setTimeout(360ms)` e o trabalho só começava **depois** da última → 7×360 = **2.520 ms** de espera artificial antes de carregar a imagem | etapas agora **são** as operações: carregar → extrair → conferir (portão) → analisar (motor) → registrar. O progresso só avança quando a etapa termina, e cada etapa mostra o **tempo real medido** |
| 2 | Etapa "Detectando timeframe" **não existia no código** (o site nunca leu timeframe de print) | etapa removida; a lista tem 5 etapas, todas executadas de verdade |
| 3 | Análise **bloqueava a interface** sem pintar nada antes | entre etapas o app cede um quadro (`requestAnimationFrame`, com timeout de 60 ms para aba oculta não travar) |
| 4 | `localStorage` **sem proteção**: navegador bloqueado (Safari privado/iframe) lançava exceção no boot e derrubava a tela; cota cheia lançava dentro do `useEffect` | `src/lib/storage.ts`: leitura/gravação que nunca lançam, espelho em memória, JSON validado item a item e gravação em degraus (tira miniatura → corta antigos → memória) |
| 5 | Histórico e diário salvos **sem validação**: um registro corrompido podia quebrar a renderização | validadores (`pareceRegistroHistorico`, `pareceEntradaDiario`, `pareceRegra`) descartam só o item inválido — o resto dos dados antigos continua valendo (sem migração) |
| 6 | Marcar WIN/LOSS na tela e no PIP gerava **duas entradas** para o mesmo resultado (ids diferentes) | id único `j-<registro>` nos dois caminhos; `feedbackDone` agora é derivado do diário salvo (antes, depois do F5, o mesmo sinal podia ser marcado de novo) |
| 7 | **Calibração da rodada 23 estava medida errado**: o horizonte é contado em candles (3/5/10), mas o treino usava **H1, D1 e mensal** — "5 min" era, na prática, 5 horas / 5 dias / 5 meses | `train-calib` recusa arquivo com candle > 1 min (imprime o motivo), aceita CSV próprio (`npm run train:calib -- arquivo.csv`) e grava `CALIB_MODEL` **vazio** quando nada passa. O índice saiu da tela: os 56,5% de "5 min" não eram de 5 minutos |
| 8 | Backtest real aceitava CSV de qualquer timeframe **sem avisar** que 3/5/10 candles ≠ 30 s/1 min/5 min | `parseCandlesCsv` detecta o intervalo (M1/H1/D1) e a tela avisa quando o arquivo é mais grosso que a operação |
| 9 | Relógio de 1 s no `App` re-renderizava **a árvore inteira** (veredito, histórico, diário) 60× por minuto | relógio passou para dentro do `Sidebar`; o `App` só re-renderiza quando algo muda |
| 10 | PIP redesenhava a janela flutuante **a cada render** (inclusive a cada segundo) | efeito com dependências reais + comparação só do que o painel mostra |

### Ganho medido (não estimado)
| item | antes | depois |
|---|---|---|
| espera antes da análise começar | 2.520 ms de timers | **0 ms** |
| trabalho real por análise (900×560) | 352 ms extração + 4 ms motor | igual (não mexi no que funciona) |
| tempo total até o veredito | ~2.900 ms | **~356 ms** (≈8× mais rápido) |
| re-render do app por minuto | 60 (relógio) | 0 fora de mudanças reais |

### O que NÃO foi mudado (de propósito)
- pesos, notas, clareza, plano, regras de COMPRA/VENDA/AGUARDE e limite de confiança;
- constantes medidas (`HORIZONTE_REAL`, `PLANO_MEDIDO`, `ENTRADA_CONFIRMADA`, acertos por duração);
- identidade visual e navegação (só acrescentei o tempo real de cada etapa e o aviso de timeframe).

---

### Auditoria completa medida em 2026-12-26 (rodada 21)

---

## ✅ RODADA 23 (2026-12-30) — ler o print de verdade, em vez de adivinhar

Três tecnologias gratuitas, todas rodando no navegador (nenhuma API, nenhum servidor).

### 1. Volume relativo lido no painel do print — **FEITO**
`readVolumePanel` acha a linha de base do painel (pés das barras, tolerância de 2 px de
ruído), mede a altura de cada coluna (±2 px) e devolve volume relativo por vela.

| teste | resultado |
|---|---|
| render com painel, ruído de compressão 0 / 0,2 / 0,35 / 0,6 | painel **detectado nos 4 níveis**, pico **no candle certo**, confiança 0,86–1,00 |
| render **sem** painel | `painel:false`, 0 barras — nada inventado |
| 25 prints reais | painel encontrado em **7** (11–132 barras; confiança 0,64–1,00), **0 falsos positivos** (foto de macaco, pizza e paisagem corretamente descartadas) |

Como a leitura ficou robusta: a base do painel não é mais escolhida por "contagem de pés"
(frágil com ruído) — o código testa bases candidatas e fica com a que explica barras mais
altas para o maior número de velas; e passou a exigir **fundo entre barras vizinhas**
(≥20%), o que separa coluna de volume de textura de foto.

**Bug real encontrado junto**: a regra de PARTICIPAÇÃO do motor comparava a *largura* das
velas e nunca podia disparar (`w` nunca era preenchido). Agora usa `vol` do painel
(`c.vol ?? c.w`). Sem painel, comportamento antigo — não muda nota de quem não tem volume.

### 1b. Leitura do eixo de preço por OCR — **TENTADO E DESCARTADO**
Moldes gerados de 12×16 px, componentes conexos + casamento por mínimos quadrados
(R² ≥ 0,9995). Resultado em **0 de 12** escalas sintéticas corretas: a fonte de 5 px é
anti-aliased, o "4" sai truncado e rótulos têm clarão/gradiente. Como preço errado é
invenção, o código foi **apagado** (`axis.ts`, `digits.ts`, `make-digits.mjs`).
Caminho oficial para preço continua sendo o CSV importado.

### 2. Portão "isto é um gráfico de candles?" — **FEITO**
17 features de imagem (fundo de tela, grade, eixo, uniformidade das colunas, corpo/pavio,
sombras, bordas verticais, faixas chapadas, tinta) → probabilidade logística.

| teste | resultado |
|---|---|
| 8 gráficos sintéticos (4 temas × vazado/cheio) | **8/8 aceitos** |
| 15 não-gráficos sintéticos (fotos, texto, ruído, livro de ofertas, código) | **15/15 recusados** |
| 25 imagens reais | gráficos aceitos **7/9** · não-gráficos recusados **8/16** |
| bateria total `npm run test:vision` | **31/31** |

**Caso do print de macaco**: imagem sem velas → veredito
*"SEM ENTRADA — não reconheci um gráfico de candles nesta imagem"*, sem plano e sem
percentual. É a regra "não inventar" virando comportamento testado.

### 3. Probabilidade calibrada — **MEDIDA; só 5 min publicada** ⚠️ revertido na rodada 24

> **Correção da rodada 24:** este treino usou arquivos H1/D1/mensal com horizonte
> contado em candles — o rótulo "5 min" media 5 horas/5 dias. A rodada 24 recusa
> timeframe incompatível e gravou o modelo **vazio**: o índice sai da tela até
> existir CSV de M1. Números abaixo ficam como registro do que foi medido.
Logística L2 + temperatura/Platt treinada em **2.533 sinais reais** (EURUSD H1, AAPL D1,
BTCUSD mensal), teste sempre no **fim de cada série** (fora da amostra).

| duração | base | acerto fora da amostra | Brier | decisão |
|---|---|---|---|---|
| 30 s | 43,8% | 56,1% (= maioria 56,2%) | 0,2485 vs 0,2461 | ❌ não publica |
| 1 min | 49,9% | 50,0% | 0,2584 vs 0,2500 | ❌ não publica |
| 5 min | 49,9% | **56,5%** | **0,2445 vs 0,2500** | ✅ publica |

O que aparece na tela é a **posição do sinal na distribuição medida** (0 = mais fraco,
100 = mais forte entre os 2.533 sinais de treino), com a fonte escrita ao lado — escala
por posto, que não satura. Critério travado: **Brier melhor que a base com folga de 0,002**. Acerto não serve —
com base abaixo de 50%, "nunca acerta" já dá mais acerto que a base (foi exatamente o
trapaço do 30 s). O que a tela mostra é um **índice de 0 a 100** com a fonte escrita
("medido em 802 sinais fora da amostra: 56,5% × 50,1% da base"), nunca uma promessa.

### Custo medido
| etapa | tempo (900×560) |
|---|---|
| extração | 287 ms (gráfico) · 437 ms (foto, sem velas) |
| portão sozinho | 25 ms |

---

Cada item abaixo foiCada item abaixo foi **medido**, não estimado. Ordem = maior ganho por menor esforço.
Legenda de esforço: 🟢 baixo (1 rodada) · 🟡 médio (2–3 rodadas) · 🔴 alto (projeto)

---

## ✅ 1. Entrada confirmada — FEITO NESTA RODADA
**Problema**: o motor dizia a direção, mas entrar "na hora" pega muito ruído de 1 vela.

**Medição** (640 sinais, 8 regimes, 2 seeds) — entrar no fechamento da vela seguinte,
descartando o sinal quando ela fecha contra:

| operação | entrando na hora | entrando confirmado | ganho | sinais mantidos |
|---|---|---|---|---|
| 30 s | 67,8% | **73,7%** | +5,9 pts | 61% |
| 1 min | 74,8% | **83,7%** | +8,9 pts | 61% |
| 5 min | 81,4% | **91,3%** | +9,9 pts | 61% |

Os sinais descartados teriam acertado só 37,5% / 50,8% / 62,5% — ou seja, o filtro
corta justamente a parte ruim. **Já está no site** (card do plano, PIP e texto copiado).

---

## 2. Reduzir prints grandes antes de extrair 🟢
**Problema**: a extração roda na thread principal e o tempo cresce com a resolução.

**Medido** (mesmo gráfico, 80 velas):

| resolução | tempo | velas lidas | recall |
|---|---|---|---|
| 2560×1440 direto | **1.142 ms** | 73 | 100% |
| reduzido para 1600×900 | **447 ms** | 73 | **100%** |
| reduzido para 1280×720 | **260 ms** | 73 | **100%** |

**Ganho**: análise 2,6× a 4,4× mais rápida, **sem perder nenhuma vela**.
**Como**: desenhar o print num canvas com largura máxima de 1600px antes de extrair.
**Risco**: baixo (o teste acima já cobre o pior caso).

---

## 3. Recalibrar a nota → clareza 🟡
**Problema**: a nota não separa sinais médios. Calibração medida no backtest:

| faixa de nota | acerto real |
|---|---|
| 55–64 | 72% |
| 65–74 | 72% |
| 75–84 | 76% |
| 85–100 | 92% |

A faixa **55–74 é plana**: dois sinais com notas 58 e 72 têm o mesmo acerto real.
**Ganho**: clareza honesta (menos inflação no meio da tabela) e ranking melhor.
**Como**: mapeamento isotônico medido + recompilar as constantes por duração.

---

## 4. Reforçar a rejeição em armadilha e lateral 🟡
**Problema**: onde o motor mais erra (medido no backtest de 1.000 cenários):

| regime | sinais | acerto |
|---|---|---|
| armadilha (trap) | 80 | **0%** |
| reversão em V | 10 | **0%** |
| lateral/range | 17 | 35% |

**Diagnóstico honesto**: o cenário de armadilha é adversarial (tendência que reverte
logo depois) — não dá para "detectar" sem perder a tendência boa (90% de acerto).
O caminho é **exigir 2 confirmações** (vela + estrutura) nesses contextos e **baixar a
nota** quando o motor reconhece exaustão/armadilha.
**Ganho esperado**: -10 a -12% dos sinais ruins (80 de 640 vêm de armadilha).

---

## 5. Exportar / importar o diário (CSV) 🟢
**Problema**: hoje não há exportação e o diário mostra só os 8 registros mais recentes.
**Ganho**: você leva as operações para o Excel/planilha e o motor pode ser calibrado
com os **seus** dados (não só simulação). Também permite backup.
**Como**: botão "exportar CSV" (data, ativo, sinal, nota, duração, estratégia, WIN/LOSS).

---

## 6. Rodar a extração num Web Worker 🟡
**Problema**: 300 ms a 1,1 s de trabalho **bloqueiam a interface** (o scan animado trava).
**Ganho**: interface fluida, botão de cancelar, e dá para analisar 2 prints em paralelo.
**Como**: mover `extractCandlesFromImageData` para um worker (o motor já leva 0,18 ms).

---

## 7. Aderência ao plano (WIN/LOSS + "seguiu o plano?") 🟡
**Problema**: você marca WIN/LOSS, mas não se **entrou na vela confirmada nem respeitou
o stop**. Sem isso, um prejuízo por execução parece erro do motor.
**Ganho**: separa *erro do motor* de *erro de execução* — e o aprendizado pondera os dois.

---

## 8. Experiência no celular 🟡
**Problema**: o PIP usa Document Picture-in-Picture (só Chrome/Edge no desktop).
No celular não existe janela flutuante e o layout em 390px precisa de revisão.
**Ganho**: analisar print do celular sem apertar; e um "modo compacto" no lugar do PIP.

---

## 9. Confirmação multi-timeframe (ler 2 prints) 🔴
**Problema**: o motor lê **um** gráfico. A literatura de price action aponta +10 a 15 pts
de acerto quando a direção do gráfico maior confirma a do menor.
**Ganho potencial**: grande — mas precisa ser **medido** antes de virar promessa.
**Como**: segundo print opcional (contexto) + regra de confluência entre durações.

---

## 10. Backtest com dados reais de mercado ✅ FEITO (rodada 22)
**Problema**: toda a calibração (clareza 68/75/81%, plano +0,5R/+0,9R) é medida em
**cenários sintéticos** — é honesto, mas não é o mercado real.
**Ganho**: a maior melhoria de credibilidade do site: importar CSV de candles reais
(M1/M5) e recalibrar clareza, plano e stop com dados de verdade.
**Como**: leitor de CSV → mesmo motor → mesmo script de medição.

**FEITO (2026-12-26)**: importador de CSV no site (`src/lib/realtest.ts` +
painel "Backtest com dados reais") e medição em 3 mercados reais (1.396 sinais):
**30 s 42,5% · 1 min 45,8% · 5 min 48,1%** com margem de 0,15 ATR — muito abaixo
dos 65–83% sintéticos. Plano real: +0,007R (EURUSD) a +0,119R (AAPL) por operação.
A clareza passa a usar o acerto real e o plano de execução passa a ser o medido no
CSV do usuário, com a origem ("dados reais" vs "fábrica") visível no veredito.
Detalhes na rodada 22 de `docs/conhecimento-trading.md`.

---

## Ficha técnica do que já está no ar

- Motor: **0,18 ms** por análise · extração: 0,3–1,1 s (item 2 resolve)
- Sinais: **65%** dos gráficos · recusa honesta: 35%
- Clareza por duração: **68% / 75% / 81%** (30 s / 1 min / 5 min)
- Plano: **+0,556R / +0,870R / +1,758R** por operação (medido, 4.000 cenários)
- Entrada confirmada: **+5,9 a +9,9 pts** de acerto
- Fundo preto / vela vazada / tema claro: **100% de leitura** das velas
- Testes: **51/51** · bateria de reconhecimento **95%** · simulação **72%**
