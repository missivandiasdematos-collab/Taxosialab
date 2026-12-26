import { Menu, PictureInPicture2, Settings2, X } from "lucide-react";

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
          <img
            src="/dragon-sm.webp"
            alt=""
            className="brand-dragon"
            width={44}
            height={44}
            decoding="async"
            aria-hidden="true"
          />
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
