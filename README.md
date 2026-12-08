# Taxosia Lab

**Laboratório de pré-análise visual de prints de gráficos financeiros** — tema **roxo neon** (Neon Purple Edition).

O Taxosia Lab valida a captura de um gráfico (print ou captura de tela via Modo Vision), mede a
qualidade da imagem e roda uma pré-análise completa — **sem fabricar sinais de compra ou venda**.

## O que ele faz

- **Upload por arrastar-e-soltar** de prints (PNG, JPG ou WEBP, até 15 MB) com validação real de
  tipo, peso, resolução, proporção, nitidez e contraste.
- **Modo Vision**: captura de tela via `getDisplayMedia` com captura de quadro.
- **Modo PIP (Picture-in-Picture)**: janela flutuante sempre visível sobre as outras janelas, com
  a captura ao vivo (ou o print), status, qualidade e botão de captura — via Document PiP
  (Chrome/Edge) com fallback para PiP nativo de vídeo.
- **Pipeline de pré-análise**: validação → identificação do gráfico → timeframe → padrões →
  suportes → confluências → decisão.
- **Motor de sinais — método Jarvis adaptado**: extrai os candles dos pixels do print e analisa
  de verdade — leitura de estrutura (HH/HL · LH/LL), **fluxo** (distância, velocidade, recuperação,
  controle), **aceleração**, **exaustão** (que não é reversão), price action e indicadores
  (RSI/EMA estimados dos closes). Nota ponderada: estrutura 20 · fluxo 25 · aceleração 20 ·
  contexto 15 · price action 10 · indicadores 10.
- **Decisão COMPRA / VENDA / SEM ENTRADA** com portões rigorosos (mercado neutro, compressão,
  conflito estrutura×fluxo, explosão já concluída, imagem ruim, nota < 60) e **formato operacional**
  completo: ativo, sinal, nota, horário, estrutura, fluxo, aceleração, desaceleração, topos e
  fundos, contexto, price action, indicadores, o que aumenta/reduz a nota, aprendizados e veredito.
- **Bibliotecas de WIN e LOSS** (recuperação ≠ continuação, desaceleração ≠ reversão, comprar depois
  da expansão, entrada no meio do movimento…) que ajustam a nota com justificativa.
- **Cap. 0 — o que ignorar**: saldo, valor da operação, payout, resultado anterior, emoções,
  corretora e cores da interface têm 0 impacto na análise.
- **Diário de evolução (Cap. 8)**: registre WIN/LOSS após cada operação e transforme aprendizados
  em regras que o motor aplica nas próximas análises.
- **Veredito honesto** com qualidade/confiança e checklist da captura — a pré-análise valida a
  imagem e o gráfico; gestão de risco continua sua.
- **Histórico local** (localStorage, nada sai do navegador), relógio com fuso horário (Belém,
  Brasília, Manaus…) e alternância 24h/12h.
- **Tema roxo neon**: paleta neon purple com glow, glassmorphism, aurora de fundo e opção de
  desativar os efeitos de brilho nas configurações.

## Stack

- React 18 + TypeScript + Vite 5
- lucide-react (ícones)
- CSS puro (`src/styles.css`) com design tokens do tema roxo neon
- Fontes Space Grotesk + Inter (empacotadas via @fontsource)

## Rodando localmente

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # typecheck + build em dist/
```

## Deploy

**Produção (Vercel): https://taxosialab.vercel.app** · projeto `taxosialab` (framework Vite,
deploy automático via Git a partir deste repositório). Para atualizar, faça `git push` — ou
conecte a branch `main` no Vercel como branch de produção.

## Motor de análise (método Jarvis adaptado)

O Taxosia Lab não copia o Jarvis — adapta o método ao melhor dos 2 mundos:

1. **Validação real da captura** (resolução, nitidez, contraste, proporção) — herança do lab.
2. **Extração dos candles pelos pixels** do print (`src/lib/chart.ts`).
3. **Métricas do método** (`src/lib/engine.ts`): estrutura, fluxo, aceleração, exaustão, contexto,
   price action e indicadores, com pesos 20/25/20/15/10/10.
4. **Bibliotecas WIN/LOSS + regras evolutivas** do diário → nota final 0–100.
5. **Portões de SEM ENTRADA** (Cap. 9) antes de emitir COMPRA/VENDA.
6. **Formato operacional** (Cap. 10) completo no veredito.

---

Pré-análise local de capturas · não constitui recomendação de investimento.
