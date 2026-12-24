import { Menu, PictureInPicture2, Settings2, X } from "lucide-react";

export function BrandMark({ size = 34 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="brand-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c084fc" />
          <stop offset="1" stopColor="#7c3aed" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="56" height="56" rx="15" fill="rgba(18,7,31,0.9)" stroke="url(#brand-g)" strokeWidth="3" />
      <path d="M20 43V29M32 47V17M44 39V25" stroke="url(#brand-g)" strokeWidth="5" strokeLinecap="round" />
      <circle cx="32" cy="17" r="3.4" fill="#e879f9" />
    </svg>
  );
}

interface HeaderProps {
  busy: boolean;
  menuOpen: boolean;
  onOpenSettings: () => void;
  onToggleSidebar: () => void;
  onOpenPip: () => void;
}

export function Header({ busy, menuOpen, onOpenSettings, onToggleSidebar, onOpenPip }: HeaderProps) {
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <button
          className={menuOpen ? "icon-btn menu-btn active" : "icon-btn menu-btn"}
          onClick={onToggleSidebar}
          aria-label={menuOpen ? "Fechar menu" : "Abrir menu"}
          aria-expanded={menuOpen}
        >
          {menuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>

        <div className="brand">
          <img src="/dragon.png" alt="" className="brand-dragon" aria-hidden="true" />
          <div className="brand-text">
            <span className="brand-name">
              TAXOSIA<span className="brand-accent">LAB</span>
            </span>
            <span className="brand-tag">pré-análise visual de gráficos</span>
          </div>
        </div>

        <div className="topbar-actions">
          <span className={busy ? "pill pill-busy" : "pill pill-live"}>
            <span className="pill-dot" />
            {busy ? "ANALISANDO" : "SISTEMA PRONTO"}
          </span>
          <button className="icon-btn" onClick={onOpenPip} aria-label="Modo PIP (janela flutuante)">
            <PictureInPicture2 size={20} />
          </button>
          <button className="icon-btn" onClick={onOpenSettings} aria-label="Configurações">
            <Settings2 size={20} />
          </button>
        </div>
      </div>
    </header>
  );
}
