import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { X, Zap } from "lucide-react";
import { Header } from "./components/Header";
import { Sidebar } from "./components/Sidebar";
import { Workspace, type ImageInfo, type Stage } from "./components/Workspace";
import { VerdictCard } from "./components/VerdictCard";
import { RealBacktest, type CalibracaoReal } from "./components/RealBacktest";
import { HistoryPanel, EvolutionPanel } from "./components/HistoryPanel";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { ToastHost, type Toast } from "./components/ToastHost";
import { PipPanel, type PipSnapshot } from "./components/PipPanel";
import { getDocumentPip, openPipWindow, openVideoPip, supportsVideoPip } from "./lib/pip";
import {
  analyzePrint,
  DURACOES,
  type DuracaoOp,
  type JournalEntry,
  type LearningRule,
  type Sinal,
} from "./lib/engine";
import { profilesFromJournal } from "./lib/simulator";
import { mergeAutoRules } from "./lib/learning";
import { formatClock } from "./lib/time";
import { speak } from "./lib/speech";
import {
  ASSETS,
  PIPELINE_STEPS,
  inspectImage,
  makeRecord,
  validateFile,
  type AnalysisRecord,
  type Metrics,
} from "./lib/analysis";

interface ImageData {
  name: string;
  url: string;
  metrics: Metrics;
  thumbnail: string;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Falha ao carregar a imagem."));
    img.src = url;
  });
}

const HISTORY_KEY = "taxosia:history";

function loadHistory(): AnalysisRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as AnalysisRecord[];
    return Array.isArray(parsed) ? parsed.slice(0, 12) : [];
  } catch {
    return [];
  }
}

export function App() {
  const [now, setNow] = useState(() => new Date());
  const [activeAssetId, setActiveAssetId] = useState("general");
  const [timeZone, setTimeZone] = useState(
    () => localStorage.getItem("taxosia:tz") ?? "America/Sao_Paulo",
  );
  const [use24h, setUse24h] = useState(() => localStorage.getItem("taxosia:24h") !== "false");
  const [neonFx, setNeonFx] = useState(() => localStorage.getItem("taxosia:fx") !== "false");
  /* calibração medida em dados REAIS do usuário (backtest de CSV) */
  const [calibReal, setCalibReal] = useState<CalibracaoReal | null>(() => {
    try {
      const c = JSON.parse(localStorage.getItem("taxosia:calib") ?? "null") as CalibracaoReal | null;
      // só aceita calibração completa — lixo no localStorage não pode virar acerto 0%
      const ok =
        c &&
        typeof c.nome === "string" &&
        c.acerto &&
        DURACOES.every(
          (d) => typeof c.acerto[d] === "number" && c.acerto[d] > 10 && c.acerto[d] < 100,
        );
      if (ok && c.plano) {
        // plano salvo só vale se cada duração tiver números coerentes
        for (const d of DURACOES) {
          const p = c.plano[d];
          if (!p) continue;
          const valido =
            typeof p.stopAtr === "number" &&
            typeof p.alvoAtr === "number" &&
            typeof p.expR === "number" &&
            typeof p.alvoTaxa === "number";
          if (!valido) delete c.plano[d];
        }
      }
      return ok ? c : null;
    } catch {
      return null;
    }
  });
  /* fundo vórtice animado (imagem do usuário) — liga/desliga nas Configurações */
  const [vortexBg, setVortexBg] = useState(() => localStorage.getItem("taxosia:vortex") !== "false");

  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const [stage, setStage] = useState<Stage>("idle");
  const [imageData, setImageData] = useState<ImageData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pipelineIndex, setPipelineIndex] = useState(0);
  const [result, setResult] = useState<AnalysisRecord | null>(null);
  const [history, setHistory] = useState<AnalysisRecord[]>(loadHistory);

  const [visionActive, setVisionActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);

  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastId = useRef(0);
  const [splashGone, setSplashGone] = useState(false);
  const pipRef = useRef<{ win: Window; root: Root } | null>(null);

  const [rules, setRules] = useState<LearningRule[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("taxosia:rules") ?? "[]") as LearningRule[];
    } catch {
      return [];
    }
  });
  const [journal, setJournal] = useState<JournalEntry[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("taxosia:journal") ?? "[]") as JournalEntry[];
    } catch {
      return [];
    }
  });
  const [feedbackDone, setFeedbackDone] = useState<Record<string, boolean>>({});
  const [speechMuted, setSpeechMuted] = useState(() => localStorage.getItem("taxosia:speech") === "off");
  /* duração da OPERAÇÃO (30s/1m/5m): onde o preço estará ao fim dela.
     NÃO é o tempo gráfico! Fica no PIP (Painel PIT) e alimenta o motor. */
  const [duracao, setDuracao] = useState<DuracaoOp>(() => {
    const v = localStorage.getItem("taxosia:duracao");
    return v === "30s" || v === "5m" ? v : "1m";
  });
  const imageDataRef = useRef<ImageData | null>(null);

  const activeAsset = ASSETS.find((a) => a.id === activeAssetId) ?? ASSETS[0];

  const pushToast = useCallback((message: string, tone: Toast["tone"]) => {
    const id = ++toastId.current;
    setToasts((prev) => [...prev, { id, message, tone }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5200);
  }, []);

  /* clock */
  useEffect(() => {
    const interval = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(interval);
  }, []);

  /* splash */
  useEffect(() => {
    const t = window.setTimeout(() => setSplashGone(true), 900);
    return () => window.clearTimeout(t);
  }, []);

  /* fecha menus com Esc */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setSettingsOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* persistence */
  useEffect(() => localStorage.setItem("taxosia:tz", timeZone), [timeZone]);
  useEffect(() => localStorage.setItem("taxosia:24h", String(use24h)), [use24h]);
  useEffect(() => localStorage.setItem("taxosia:fx", String(neonFx)), [neonFx]);
  useEffect(() => localStorage.setItem("taxosia:vortex", String(vortexBg)), [vortexBg]);
  useEffect(() => {
    if (calibReal) localStorage.setItem("taxosia:calib", JSON.stringify(calibReal));
    else localStorage.removeItem("taxosia:calib");
  }, [calibReal]);
  useEffect(() => localStorage.setItem("taxosia:rules", JSON.stringify(rules)), [rules]);
  useEffect(() => localStorage.setItem("taxosia:journal", JSON.stringify(journal.slice(0, 60))), [journal]);
  useEffect(() => localStorage.setItem("taxosia:speech", speechMuted ? "off" : "on"), [speechMuted]);
  useEffect(() => localStorage.setItem("taxosia:duracao", duracao), [duracao]);
  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 12)));
    } catch {
      /* storage cheio — histórico segue apenas em memória */
    }
  }, [history]);

  /* vision cleanup */
  useEffect(
    () => () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      if (timerRef.current) window.clearTimeout(timerRef.current);
    },
    [],
  );

  /* anexa o stream ao <video> DEPOIS de o painel renderizar (bugfix) */
  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (visionActive && video && stream) {
      video.srcObject = stream;
      void video.play().catch(() => undefined);
    }
  }, [visionActive]);

  const acceptBlob = useCallback(
    async (blob: File | Blob, name: string): Promise<ImageData | null> => {
      const invalid = validateFile(blob);
      if (invalid) {
        setError(invalid);
        pushToast(invalid, "error");
        return null;
      }
      setError(null);
      try {
        const { metrics, thumbnail } = await inspectImage(blob);
        const url = URL.createObjectURL(blob);
        const next: ImageData = { name, url, metrics, thumbnail };
        setImageData((prev) => {
          if (prev) URL.revokeObjectURL(prev.url);
          return next;
        });
        imageDataRef.current = next;
        setResult(null);
        setStage("ready");
        return next;
      } catch {
        const msg = "Não foi possível ler essa imagem. Tente outro print.";
        setError(msg);
        pushToast(msg, "error");
        return null;
      }
    },
    [pushToast],
  );

  const handleFile = useCallback(
    (file: File) => {
      // upload já vai direto: lê a imagem e analisa sem confirmação
      void (async () => {
        const data = await acceptBlob(file, file.name);
        if (data) await startAnalysisRef.current();
      })();
    },
    [acceptBlob],
  );

  const stopVision = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setVisionActive(false);
  }, []);

  const toggleVision = useCallback(async () => {
    if (visionActive) {
      stopVision();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      pushToast(
        "Seu navegador não suporta compartilhamento de tela. Use Chrome ou Edge em HTTPS.",
        "error",
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      streamRef.current = stream;
      stream.getVideoTracks()[0]?.addEventListener("ended", () => stopVision());
      setVisionActive(true);
      pushToast("Modo Vision ativo. Compartilhe a tela da corretora.", "info");
    } catch (err) {
      const denied = err instanceof DOMException && err.name === "NotAllowedError";
      pushToast(
        denied
          ? "Compartilhamento de tela cancelado. Tente novamente e escolha uma tela/janela."
          : "Não foi possível iniciar o compartilhamento de tela neste navegador.",
        "error",
      );
    }
  }, [visionActive, stopVision, pushToast]);

  const captureFrameBlob = useCallback((): Promise<Blob | null> => {
    return new Promise((resolve) => {
      const video = videoRef.current;
      if (!video || video.videoWidth === 0) {
        resolve(null);
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(video, 0, 0);
      canvas.toBlob((blob) => resolve(blob), "image/png");
    });
  }, []);

  const captureFrame = useCallback(() => {
    // 2 em 1 (novo): capturar já corta um quadro novo e analisa em seguida
    void startAnalysisRef.current();
  }, []);

  /* ---------- Modo PIP (janela flutuante) ---------- */

  const startAnalysisRef = useRef<() => Promise<void>>(async () => undefined);
  const resultRef = useRef<HTMLDivElement>(null);

  const closePip = useCallback(() => {
    pipRef.current?.win.close();
  }, []);

  /* marcação WIN/LOSS (botões do modo PIP) — grava no diário de evolução e
     recalcula as regras automáticas: "a cada WIN, a cada LOSS, o site melhora" */
  const markOutcome = useCallback(
    (outcome: "WIN" | "LOSS") => {
      const rec = result;
      if (!rec?.report) return;
      const id = `j-${rec.id}`;
      const entry: JournalEntry = {
        id,
        timestamp: Date.now(),
        assetName: rec.assetName,
        sinal: rec.report.sinal,
        nota: rec.report.nota,
        outcome,
        note: "Marcado no modo PIP",
        gatilhos: rec.report.gatilhos ?? [],
        duracao: rec.report.duracao,
      };
      const nextJournal = [entry, ...journal.filter((e) => e.id !== id)].slice(0, 60);
      setJournal(nextJournal);
      setRules((prev) => mergeAutoRules(prev, nextJournal));
      setFeedbackDone((prev) => ({ ...prev, [rec.id]: true }));
      pushToast(
        `${outcome} registrado no diário — regras de evolução recalculadas com seu histórico.`,
        "success",
      );
    },
    [result, journal, pushToast],
  );

  // histórico já marcado (rodadas anteriores) também refina as regras
  useEffect(() => {
    setRules((prev) => mergeAutoRules(prev, journal));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const renderPipContent = useCallback(() => {
    const state = pipRef.current;
    if (!state) return;
    const report = result?.report ?? null;
    const snapshot: PipSnapshot = {
      stream: streamRef.current,
      imageUrl: imageData?.url ?? null,
      assetName: activeAsset.name,
      statusLabel:
        stage === "analyzing"
          ? "ANALISANDO..."
          : stage === "done"
            ? report
              ? `SINAL: ${report.sinal}`
              : "ANÁLISE CONCLUÍDA"
            : stage === "ready"
              ? "PRONTO PARA ANALISAR"
              : "SISTEMA PRONTO",
      quality: imageData?.metrics.quality ?? null,
      approved: result?.approved ?? null,
      sinal: report?.sinal ?? null,
      nota: report?.nota ?? null,
      motivo: report ? report.vereditoFinal : null,
      markedOutcome: result ? journal.find((e) => e.id === `j-${result.id}`)?.outcome ?? null : null,
      markable:
        !!result?.report && (result.report.sinal === "COMPRA" || result.report.sinal === "VENDA"),
      duracao,
      clarezaPorDuracao: report?.clarezaPorDuracao ?? null,
      plano: report?.plano ?? null,
    };
    state.root.render(
      <PipPanel
        snapshot={snapshot}
        muted={speechMuted}
        analyzing={stage === "analyzing"}
        onCaptureAnalyze={() => void startAnalysisRef.current()}
        onToggleMute={() => setSpeechMuted((v) => !v)}
        onSpeak={() => {
          const fmt = (s: Sinal | string | null | undefined) =>
            s === "COMPRA" ? "compra" : s === "VENDA" ? "venda" : "sem entrada";
          if (result?.report) {
            speak(`Sinal: ${fmt(result.report.sinal)}. Nota ${result.report.nota} de 100.`, false);
          } else {
            speak("Ainda não há análise para anunciar.", false);
          }
        }}
        onMark={markOutcome}
        onDuracao={setDuracao}
        onClose={closePip}
      />,
    );
  }, [activeAsset, stage, result, imageData, captureFrame, closePip, speechMuted, markOutcome, journal, duracao]);

  const openPip = useCallback(async () => {
    if (pipRef.current) {
      pipRef.current.win.focus();
      return;
    }

    const api = getDocumentPip();
    if (!api) {
      // Fallback: PiP nativo do vídeo (Safari/Firefox) quando houver transmissão ativa
      const video = videoRef.current;
      if (supportsVideoPip(video) && (video as HTMLVideoElement | null)?.srcObject) {
        try {
          await openVideoPip(video as HTMLVideoElement);
          pushToast("Modo PIP de vídeo ativo — a captura fica flutuando.", "info");
        } catch {
          pushToast("Não foi possível abrir o modo PIP.", "error");
        }
      } else {
        pushToast(
          "Modo PIP não é suportado neste navegador. Use Chrome ou Edge para a janela flutuante.",
          "error",
        );
      }
      return;
    }

    try {
      const { win, container } = await openPipWindow(400, 660);
      const root = createRoot(container);
      pipRef.current = { win, root };
      win.addEventListener("pagehide", () => {
        root.unmount();
        pipRef.current = null;
      });
      renderPipContent();
      pushToast("Modo PIP ativo — a janela fica flutuando sobre as outras.", "info");
    } catch {
      pushToast("Não foi possível abrir o modo PIP.", "error");
    }
  }, [pushToast, renderPipContent]);

  /* mantém o conteúdo do PIP em sincronia com o estado do app */
  useEffect(() => {
    renderPipContent();
  });

  const performAnalysis = useCallback(
    (data: ImageData) => {
      setStage("analyzing");
      setPipelineIndex(0);
      let step = 0;
      const tick = () => {
        step += 1;
        if (step < PIPELINE_STEPS.length) {
          setPipelineIndex(step);
          timerRef.current = window.setTimeout(tick, 360);
        } else {
          void (async () => {
            const horario = formatClock(new Date(), timeZone, use24h);

            // base local (contexto auxiliar — qualidade não pesa mais como portão)
            let report = null;
            let img: HTMLImageElement | null = null;
            try {
              img = await loadImage(data.url);
              const out = analyzePrint({
                image: img,
                assetName: activeAsset.name,
                horario,
                imageQuality: data.metrics.quality,
                rules,
                duracao,
                perfis: profilesFromJournal(journal),
                acertoBase: calibReal ? { ...calibReal.acerto } : undefined,
                planoReal: calibReal?.plano,
              });
              report = out.report;
            } catch {
              report = null;
            }

            const record = makeRecord({
              asset: activeAsset,
              fileName: data.name,
              metrics: data.metrics,
              thumbnail: data.thumbnail,
              report,
            });
            setResult(record);
            setStage("done");
            setHistory((prev) => [record, ...prev].slice(0, 12));

            const geral: Sinal = report?.sinal ?? "SEM ENTRADA";
            pushToast(
              geral === "SEM ENTRADA"
                ? "Análise local: SEM ENTRADA — confira os motivos."
                : `Sinal: ${geral} · nota ${report?.nota ?? 0}/100.`,
              geral === "SEM ENTRADA" ? "info" : "success",
            );

            // anuncia o sinal (modo PIP — sem precisar abrir o site)
            const fmt = (s: Sinal | string | null | undefined) =>
              s === "COMPRA" ? "compra" : s === "VENDA" ? "venda" : "sem entrada";
            if (report) {
              speak(`Análise concluída. Sinal: ${fmt(report.sinal)}. Nota ${report.nota} de 100.`, speechMuted);
            }
          })();
        }
      };
      timerRef.current = window.setTimeout(tick, 360);
    },
    [activeAsset, timeZone, use24h, rules, pushToast, speechMuted, duracao, journal, calibReal],
  );

  const startAnalysis = useCallback(async () => {
    if (stage === "analyzing") return;

    // sempre corta um quadro NOVO quando o Vision está ao vivo
    // (captura = análise automática; nada de reciclar o recorte antigo)
    const live =
      visionActive && videoRef.current && videoRef.current.videoWidth > 0;
    if (live) {
      const blob = await captureFrameBlob();
      if (blob) await acceptBlob(blob, "captura-vision.png");
    }

    const data = imageDataRef.current;
    if (!data) {
      pushToast("Envie um print ou ative o Modo Vision para analisar.", "error");
      return;
    }

    // tudo acontece no Modo PIP, sem confirmação
    void openPip();
    performAnalysis(data);
  }, [stage, visionActive, captureFrameBlob, acceptBlob, performAnalysis, openPip, pushToast]);

  startAnalysisRef.current = startAnalysis;

  // resultado pronto → desce suave até o veredito ("já vai direto")
  useEffect(() => {
    if (stage === "done" && result) {
      resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [stage, result]);

  const showRecord = useCallback((item: AnalysisRecord) => {
    setResult(item);
    setStage("done");
  }, []);

  const handleFeedback = useCallback(
    (f: {
      outcome: "WIN" | "LOSS";
      note: string;
      rule?: { text: string; trigger: "compra" | "venda" | "qualquer"; delta: number };
    }) => {
      if (!result) return;
      const rule: LearningRule | undefined = f.rule
        ? { ...f.rule, id: `r-${Date.now().toString(36)}`, createdAt: Date.now() }
        : undefined;
      const entry: JournalEntry = {
        id: `j-${Date.now().toString(36)}`,
        timestamp: Date.now(),
        assetName: result.assetName,
        sinal: result.report?.sinal ?? "SEM ENTRADA",
        nota: result.report?.nota ?? 0,
        outcome: f.outcome,
        note: f.note,
        ruleText: rule?.text,
        gatilhos: result.report?.gatilhos ?? [],
        duracao: result.report?.duracao ?? duracao,
      };
      const nextJournal = [entry, ...journal].slice(0, 60);
      setJournal(nextJournal);
      setRules((prev) => mergeAutoRules(rule ? [rule, ...prev] : prev, nextJournal));
      setFeedbackDone((prev) => ({ ...prev, [result.id]: true }));
      pushToast(
        rule
          ? "Registrado e regra criada — o motor passa a aplicar nas próximas análises."
          : "Resultado registrado no diário de evolução.",
        "success",
      );
    },
    [result, journal, pushToast],
  );

  const resetStage = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setImageData((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
    imageDataRef.current = null;
    setResult(null);
    setError(null);
    setStage("idle");
  }, []);

  const clearHistory = useCallback(() => {
    setHistory([]);
    pushToast("Histórico local limpo.", "info");
  }, [pushToast]);

  const imageInfo: ImageInfo | null = imageData
    ? {
        name: imageData.name,
        width: imageData.metrics.width,
        height: imageData.metrics.height,
        bytes: imageData.metrics.bytes,
      }
    : null;

  return (
    <div className={`app${neonFx ? "" : " no-glow"}${vortexBg ? " vortex-on" : ""}`}>
      <a className="skip-link" href="#main-content">
        Pular para o conteúdo
      </a>
      <div className="bg-decor" aria-hidden="true">
        <div className="bg-grid" />
        <div className="orb orb-a" />
        <div className="orb orb-b" />
        <div className="orb orb-c" />
      </div>
      {/* fundo vórtice animado — DEPOIS do bg-decor (que é opaco) para
          pintar por cima dele e ainda atrás do conteúdo — chave nas Configurações */}
      <div className="vortex-layer" aria-hidden="true" />

      <Header
        busy={stage === "analyzing"}
        menuOpen={menuOpen}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleSidebar={() => setMenuOpen((v) => !v)}
        onOpenPip={() => void openPip()}
      />

      <div className={menuOpen ? "menu-layer open" : "menu-layer"}>
        <div className="menu-backdrop" onClick={() => setMenuOpen(false)} aria-hidden="true" />
        <aside className="menu-drawer" aria-hidden={!menuOpen}>
          <div className="menu-drawer-head">
            <h2>Menu do laboratório</h2>
            <button className="icon-btn" onClick={() => setMenuOpen(false)} aria-label="Fechar menu">
              <X size={18} />
            </button>
          </div>

          <Sidebar
            activeAssetId={activeAssetId}
            onSelectAsset={(id) => {
              setActiveAssetId(id);
              setMenuOpen(false);
            }}
            timeZone={timeZone}
            setTimeZone={setTimeZone}
            use24h={use24h}
            setUse24h={setUse24h}
            now={now}
          />

          <HistoryPanel items={history} timeZone={timeZone} onClear={clearHistory} onSelect={showRecord} />

          <EvolutionPanel
            entries={journal}
            rules={rules}
            timeZone={timeZone}
            onSimRules={(simRules) => {
              setRules((prev) => [...simRules, ...prev.filter((r) => !r.id.startsWith("sim-"))]);
              pushToast("Treino concluído — regras simuladas aplicadas ao motor.", "success");
            }}
            onClear={() => {
              setJournal([]);
              setRules([]);
              pushToast("Diário e regras evolutivas limpos.", "info");
            }}
          />

          <section className="side-card how-card">
            <div className="side-card-title">
              <Zap size={15} />
              Como funciona
            </div>
            <ol className="how-steps">
              <li>
                <strong>Envie ou capture</strong>
                <span>print do gráfico na corretora, em tela cheia.</span>
              </li>
              <li>
                <strong>Motor Jarvis adaptado</strong>
                <span>candles extraídos, fluxo, aceleração e nota operacional.</span>
              </li>
              <li>
                <strong>Veredito honesto</strong>
                <span>COMPRA, VENDA ou SEM ENTRADA — sempre justificado.</span>
              </li>
            </ol>
          </section>
        </aside>
      </div>

      <main className="layout" id="main-content" tabIndex={-1}>
        <section className="hero">
          <span className="kicker">TAXOSIA LAB · LABORATÓRIO DE PRÉ-ANÁLISE</span>
          <h1 className="hero-title">
            Seu print de gráfico,
            <br />
            <span className="grad">validado em segundos.</span>
          </h1>
          <p className="hero-sub">
            Envie um print ou use o Modo Vision. O motor — método Jarvis adaptado — extrai os
            candles, mede fluxo, aceleração e exaustão, calcula a nota e decide COMPRA, VENDA ou
            SEM ENTRADA com justificativa completa.
          </p>
        </section>

        <Workspace
          stage={stage}
          previewUrl={imageData?.url ?? null}
          imageInfo={imageInfo}
          metricsPreview={
            imageData
              ? { quality: imageData.metrics.quality, confidence: imageData.metrics.confidence }
              : null
          }
          error={error}
          pipelineIndex={pipelineIndex}
          visionActive={visionActive}
          videoRef={videoRef}
          onFile={handleFile}
          onAnalyze={() => void startAnalysis()}
          onReset={resetStage}
          onVisionToggle={() => void toggleVision()}
          onCaptureFrame={captureFrame}
          onOpenPip={() => void openPip()}
        />

        <RealBacktest calib={calibReal} onCalibrar={setCalibReal} onToast={pushToast} />

        {stage === "done" && result && (
          <div ref={resultRef} className="result-anchor">
            <VerdictCard
              record={result}
              feedbackDone={!!feedbackDone[result.id]}
              onFeedback={handleFeedback}
              onDuracao={setDuracao}
              calibFonte={calibReal ? "real" : "fabrica"}
            />
          </div>
        )}
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <div className="footer-brand">
            <img
              src="/dragon-sm.webp"
              alt=""
              width={22}
              height={22}
              className="brand-dragon footer-dragon"
              decoding="async"
              aria-hidden="true"
            />
            <span>Taxosia Lab © 2026</span>
          </div>
          <span className="footer-note">
            pré-análise local de capturas · não constitui recomendação de investimento
          </span>
          <span className="neon-chip">
            <Zap size={12} />
            NEON PURPLE EDITION
          </span>
        </div>
      </footer>

      <SettingsDrawer
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        timeZone={timeZone}
        setTimeZone={setTimeZone}
        use24h={use24h}
        setUse24h={setUse24h}
        neonFx={neonFx}
        vortexBg={vortexBg}
        setVortexBg={setVortexBg}
        setNeonFx={setNeonFx}
        historyCount={history.length}
        onClearHistory={clearHistory}
      />

      <ToastHost
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      <div className={splashGone ? "splash gone" : "splash"} aria-hidden="true">
        <div className="splash-inner">
          <img
            src="/dragon.webp"
            alt=""
            width={72}
            height={72}
            className="splash-dragon"
            decoding="async"
            aria-hidden="true"
          />
          <span className="splash-name">
            TAXOSIA<span className="brand-accent">LAB</span>
          </span>
          <span className="splash-line" />
        </div>
      </div>
    </div>
  );
}
