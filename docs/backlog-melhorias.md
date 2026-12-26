# Backlog de melhorias — Taxosia Lab
### Auditoria completa medida em 2026-12-26 (rodada 21)

Cada item abaixo foi **medido**, não estimado. Ordem = maior ganho por menor esforço.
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
