import { useCallback, useEffect, useRef, useState } from "react";
import { Zap } from "lucide-react";
import { Header, BrandMark } from "./components/Header";
import { Sidebar } from "./components/Sidebar";
import { Workspace, type ImageInfo, type Stage } from "./components/Workspace";
import { VerdictCard } from "./components/VerdictCard";
import { HistoryPanel } from "./components/HistoryPanel";
import { SettingsDrawer } from "./components/SettingsDrawer";
import { ToastHost, type Toast } from "./components/ToastHost";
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

  const [sidebarOpen, setSidebarOpen] = useState(false);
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

  /* persistence */
  useEffect(() => localStorage.setItem("taxosia:tz", timeZone), [timeZone]);
  useEffect(() => localStorage.setItem("taxosia:24h", String(use24h)), [use24h]);
  useEffect(() => localStorage.setItem("taxosia:fx", String(neonFx)), [neonFx]);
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

  const acceptBlob = useCallback(
    async (blob: File | Blob, name: string) => {
      const invalid = validateFile(blob);
      if (invalid) {
        setError(invalid);
        pushToast(invalid, "error");
        return;
      }
      setError(null);
      try {
        const { metrics, thumbnail } = await inspectImage(blob);
        const url = URL.createObjectURL(blob);
        setImageData((prev) => {
          if (prev) URL.revokeObjectURL(prev.url);
          return { name, url, metrics, thumbnail };
        });
        setResult(null);
        setStage("ready");
      } catch {
        const msg = "Não foi possível ler essa imagem. Tente outro print.";
        setError(msg);
        pushToast(msg, "error");
      }
    },
    [pushToast],
  );

  const handleFile = useCallback(
    (file: File) => {
      void acceptBlob(file, file.name);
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
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        void videoRef.current.play().catch(() => undefined);
      }
      stream.getVideoTracks()[0]?.addEventListener("ended", () => stopVision());
      setVisionActive(true);
      pushToast("Modo Vision ativo. Compartilhe a tela da corretora.", "info");
    } catch {
      pushToast("Modo Vision indisponível ou negado pelo navegador.", "error");
    }
  }, [visionActive, stopVision, pushToast]);

  const captureFrame = useCallback(() => {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) {
      pushToast("Nenhum quadro disponível para captura.", "error");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    canvas.toBlob((blob) => {
      if (blob) void acceptBlob(blob, "captura-vision.png");
    }, "image/png");
  }, [acceptBlob, pushToast]);

  const runAnalysis = useCallback(() => {
    if (!imageData || stage !== "ready") return;
    setStage("analyzing");
    setPipelineIndex(0);
    let step = 0;
    const tick = () => {
      step += 1;
      if (step < PIPELINE_STEPS.length) {
        setPipelineIndex(step);
        timerRef.current = window.setTimeout(tick, 430);
      } else {
        const record = makeRecord({
          asset: activeAsset,
          fileName: imageData.name,
          metrics: imageData.metrics,
          thumbnail: imageData.thumbnail,
        });
        setResult(record);
        setStage("done");
        setHistory((prev) => [record, ...prev].slice(0, 12));
        pushToast(
          record.approved
            ? "Captura aprovada na pré-análise."
            : "Captura reprovada — confira as ressalvas.",
          record.approved ? "success" : "info",
        );
      }
    };
    timerRef.current = window.setTimeout(tick, 430);
  }, [imageData, stage, activeAsset, pushToast]);

  const resetStage = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    setImageData((prev) => {
      if (prev) URL.revokeObjectURL(prev.url);
      return null;
    });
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
    <div className={neonFx ? "app" : "app no-glow"}>
      <div className="bg-decor" aria-hidden="true">
        <div className="bg-grid" />
        <div className="orb orb-a" />
        <div className="orb orb-b" />
        <div className="orb orb-c" />
      </div>

      <Header
        busy={stage === "analyzing"}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleSidebar={() => setSidebarOpen((v) => !v)}
      />

      <div className={sidebarOpen ? "layout sidebar-open" : "layout"}>
        <div className="sidebar-backdrop" onClick={() => setSidebarOpen(false)} aria-hidden="true" />

        <Sidebar
          activeAssetId={activeAssetId}
          onSelectAsset={(id) => {
            setActiveAssetId(id);
            setSidebarOpen(false);
          }}
          timeZone={timeZone}
          setTimeZone={setTimeZone}
          use24h={use24h}
          setUse24h={setUse24h}
          now={now}
        />

        <main className="workspace">
          <section className="hero">
            <span className="kicker">TAXOSIA LAB · LABORATÓRIO DE PRÉ-ANÁLISE</span>
            <h1 className="hero-title">
              Seu print de gráfico,
              <br />
              <span className="grad">validado em segundos.</span>
            </h1>
            <p className="hero-sub">
              Envie um print ou use o Modo Vision. O laboratório mede a qualidade da captura, roda a
              pré-análise completa e devolve o veredito — sem sinais fabricados.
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
            onAnalyze={runAnalysis}
            onReset={resetStage}
            onVisionToggle={() => void toggleVision()}
            onCaptureFrame={captureFrame}
          />

          {stage === "done" && result && <VerdictCard record={result} />}
        </main>

        <aside className="rightbar">
          <HistoryPanel items={history} timeZone={timeZone} onClear={clearHistory} />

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
                <strong>Pré-análise local</strong>
                <span>resolução, nitidez, contraste, proporção e estrutura.</span>
              </li>
              <li>
                <strong>Veredito honesto</strong>
                <span>captura aprovada ou reprovada, sem inventar sinal de mercado.</span>
              </li>
            </ol>
          </section>
        </aside>
      </div>

      <footer className="footer">
        <div className="footer-inner">
          <div className="footer-brand">
            <BrandMark size={22} />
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
          <BrandMark size={54} />
          <span className="splash-name">
            TAXOSIA<span className="brand-accent">LAB</span>
          </span>
          <span className="splash-line" />
        </div>
      </div>
    </div>
  );
}
