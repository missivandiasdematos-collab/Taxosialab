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
- **Veredito honesto**: qualidade/confiança da captura, checklist e sinal `NÃO FAZER NADA` —
  a pré-análise valida a captura, não o mercado.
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

---

Pré-análise local de capturas · não constitui recomendação de investimento.
