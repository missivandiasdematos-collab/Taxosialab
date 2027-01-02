import { useRef, useState } from "react";
import { BarChart3, CheckCircle2, FlaskConical, TriangleAlert, X } from "lucide-react";
import { DURACOES, DURACAO_LABEL, type DuracaoOp } from "../lib/engine";
import type { PlanoMedido } from "../lib/plano";
import { fmt1 } from "../lib/format";
import {
  parseCandlesCsv,
  runRealBacktest,
  type ParsedCsv,
  type RealBacktest as Resultado,
} from "../lib/realtest";

/** calibração medida em dados reais do usuário (persistida no navegador) */
export interface CalibracaoReal {
  /** nome do arquivo usado */
  nome: string;
  /** acerto medido por duração, em % (ex.: 46.2) */
  acerto: Record<DuracaoOp, number>;
  /** plano medido no mercado real por duração (substitui o plano de fábrica) */
  plano?: Partial<Record<DuracaoOp, PlanoMedido>>;
  /** sinais avaliados */
  sinais: number;
  /** quando foi medida (ms) */
  quando: number;
}

interface Props {
  calib: CalibracaoReal | null;
  onCalibrar: (c: CalibracaoReal | null) => void;
  onToast: (msg: string, tone: "success" | "error" | "info") => void;
}

const pct = (v: number) => `${(v * 100).toFixed(1).replace(".", ",")}%`;
const data = (t: number) => new Date(t).toLocaleDateString("pt-BR");

export function RealBacktest({ calib, onCalibrar, onToast }: Props) {
  const [aberto, setAberto] = useState(false);
  const [arquivo, setArquivo] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ParsedCsv | null>(null);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const lerArquivo = async (file: File) => {
    setResultado(null);
    setArquivo(file.name);
    try {
      const texto = await file.text();
      const p = parseCandlesCsv(texto);
      setParsed(p);
      if (p.erro) onToast(p.erro, "error");
    } catch {
      setParsed({
        candles: [],
        formato: "—",
        ignoradas: 0,
        colunas: "",
        timeframeSec: 0,
        timeframeLabel: "—",
        erro: "Não consegui ler o arquivo.",
      });
      onToast("Não consegui ler o arquivo.", "error");
    }
  };

  const rodar = () => {
    if (!parsed || parsed.erro || busy) return;
    setBusy(true);
    // deixa a interface respirar antes do cálculo
    window.setTimeout(() => {
      try {
        const r = runRealBacktest(parsed.candles, { janela: 40, maxJanelas: 3000 });
        setResultado(r);
        onToast(
          `Backtest real: ${r.janelas} janelas medidas em ${r.candles} candles.`,
          "success",
        );
      } catch {
        onToast("A medição falhou com este arquivo.", "error");
      } finally {
        setBusy(false);
      }
    }, 40);
  };

  const aplicar = () => {
    if (!resultado) return;
    const plano: Partial<Record<DuracaoOp, PlanoMedido>> = {};
    for (const d of DURACOES) {
      const p = resultado.plano[d];
      if (!p) continue;
      plano[d] = {
        modo: "alvo",
        stopAtr: p.stopAtr,
        alvoAtr: p.alvoAtr,
        rr: p.rr,
        alvoTaxa: p.taxa,
        stopOut: p.stopOut,
        expR: p.expR,
        n: resultado.acerto[d].n,
      };
    }
    onCalibrar({
      nome: arquivo ?? "dados reais",
      acerto: {
        "30s": Number((resultado.acerto["30s"].rate * 100).toFixed(1)),
        "1m": Number((resultado.acerto["1m"].rate * 100).toFixed(1)),
        "5m": Number((resultado.acerto["5m"].rate * 100).toFixed(1)),
      },
      plano,
      sinais: resultado.sinais,
      quando: Date.now(),
    });
    onToast("Calibração real aplicada — a clareza agora usa o que foi medido nos seus dados.", "success");
  };

  return (
    <section className="rp-card">
      <button type="button" className="rp-head" onClick={() => setAberto((v) => !v)} aria-expanded={aberto}>
        <span className="rp-title">
          <BarChart3 size={15} />
          Backtest com dados reais (CSV)
        </span>
        <span className="rp-head-right">
          {calib && (
            <span className="rp-calib-badge" title={`Calibração medida em ${calib.nome}`}>
              <CheckCircle2 size={12} /> calibrado com {calib.nome}
            </span>
          )}
          <span className={`rp-chevron${aberto ? " open" : ""}`} aria-hidden="true">
            ▾
          </span>
        </span>
      </button>

      {aberto && (
        <div className="rp-body">
          <p className="rp-hint">
            Importe um CSV de candles (data, abertura, máxima, mínima, fechamento) do seu broker ou
            da TradingView. O motor roda janela a janela em cima do <strong>seu</strong> mercado e mede
            acerto por duração, recusa e o plano (stop e alvo). Nada é simulado aqui.
          </p>

          <div className="rp-actions">
            <input
              ref={inputRef}
              id="rp-file"
              type="file"
              accept=".csv,.txt,text/csv"
              className="rp-file"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void lerArquivo(f);
                e.target.value = "";
              }}
            />
            <label htmlFor="rp-file" className="rp-btn">
              <FlaskConical size={14} />
              Escolher CSV
            </label>
            <button
              type="button"
              className="rp-btn rp-btn-primary"
              onClick={rodar}
              disabled={!parsed || !!parsed.erro || busy}
            >
              {busy ? "Medindo..." : "Rodar medição"}
            </button>
            {resultado && (
              <button type="button" className="rp-btn" onClick={aplicar}>
                Usar como calibração
              </button>
            )}
          </div>

          {calib && (
            <div className="rp-calib">
              <span>
                Calibração ativa: <strong>{calib.nome}</strong> · {calib.sinais} sinais ·{" "}
                {DURACOES.map((d) => `${d} ${fmt1(calib.acerto[d])}%`).join(" · ")}
                {calib.plano && Object.keys(calib.plano).length > 0
                  ? ` · plano real em ${Object.keys(calib.plano).join("/")}`
                  : ""}
              </span>
              <button type="button" className="rp-link" onClick={() => onCalibrar(null)}>
                <X size={12} /> desativar
              </button>
            </div>
          )}

          {arquivo && parsed && (
            <p className="rp-info">
              <strong>{arquivo}</strong> · {parsed.formato} · {parsed.candles.length} candles
              {parsed.timeframeLabel !== "—" ? ` · ${parsed.timeframeLabel}` : ""}
              {parsed.ignoradas > 0 ? ` · ${parsed.ignoradas} linha(s) ignorada(s)` : ""}
              {parsed.colunas ? ` · colunas: ${parsed.colunas}` : ""}
            </p>
          )}

          {/* timeframe do ARQUIVO ≠ duração da OPERAÇÃO: o horizonte é contado
              em candles, então num CSV de H1/D1 o "5 min" não são 5 minutos */}
          {arquivo && parsed && !parsed.erro && parsed.timeframeSec > 90 && (
            <p className="rp-erro">
              <TriangleAlert size={13} /> Este CSV é {parsed.timeframeLabel} (1 candle ={" "}
              {parsed.timeframeSec >= 3600
                ? `${Math.round(parsed.timeframeSec / 3600)} h`
                : `${parsed.timeframeSec} s`}
              ). O horizonte é medido em candles, então aqui o resultado mostra o acerto em{" "}
              3/5/10 candles — e isso não é 30 s / 1 min / 5 min. Para medir a operação, use
              um CSV de M1.
            </p>
          )}

          {parsed?.erro && (
            <p className="rp-erro">
              <TriangleAlert size={13} /> {parsed.erro}
            </p>
          )}

          {resultado && (
            <div className="rp-results">
              <div className="rp-grid">
                <span className="rp-stat">
                  <small>JANELAS</small>
                  <strong>{resultado.janelas}</strong>
                </span>
                <span className="rp-stat">
                  <small>TAXA DE SINAL</small>
                  <strong>{pct(resultado.taxaSinal)}</strong>
                </span>
                <span className="rp-stat">
                  <small>RECUSA</small>
                  <strong>{resultado.recusa}</strong>
                </span>
                <span className="rp-stat">
                  <small>PERÍODO</small>
                  <strong>
                    {/* sem coluna de data o parser usa a ordem das linhas: não inventar período */}
                    {resultado.inicio > 1e11
                      ? `${data(resultado.inicio)}–${data(resultado.fim)}`
                      : "ordem do arquivo"}
                  </strong>
                </span>
              </div>

              <div className="rp-scroll">
              <table className="rp-table">
                <thead>
                  <tr>
                    <th>Operação</th>
                    <th>Acerto medido</th>
                    <th>Plano medido</th>
                  </tr>
                </thead>
                <tbody>
                  {DURACOES.map((d) => {
                    const a = resultado.acerto[d];
                    const p = resultado.plano[d];
                    return (
                      <tr key={d}>
                        <td>{DURACAO_LABEL[d]}</td>
                        <td>
                          <strong>{a.n ? pct(a.rate) : "—"}</strong>
                          <small> {a.hits}/{a.n}</small>
                        </td>
                        <td>
                          {p ? (
                            <>
                              stop {fmt1(p.stopAtr)}×ATR · alvo {fmt1(p.alvoAtr)}×ATR (1:{p.rr})
                              <small>
                                {" "}
                                · alvo {p.taxa}% · stop {p.stopOut}% ·{" "}
                                {p.expR >= 0 ? "+" : ""}
                                {fmt1(p.expR)}R
                              </small>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              </div>

              {resultado.porFamilia.length > 0 && (
                <p className="rp-fam">
                  <strong>Famílias nos seus dados:</strong>{" "}
                  {resultado.porFamilia
                    .slice(0, 4)
                    .map((f) => `${f.familia} ${pct(f.rate)} (${f.n})`)
                    .join(" · ")}
                </p>
              )}

              <p className="rp-note">
                Medição feita no próprio arquivo: horizonte = 3 / 5 / 10 candles (30 s / 1 min / 5 min)
                com margem de 0,15 ATR. Se os números vierem abaixo da calibração de fábrica, é o
                mercado — e a clareza passa a mostrar isso.
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
