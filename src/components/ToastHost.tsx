import { Check, Info, X, AlertTriangle } from "lucide-react";

export interface Toast {
  id: number;
  message: string;
  tone: "success" | "error" | "info";
}

export function ToastHost({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: number) => void }) {
  return (
    <div className="toasts" role="status" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.tone}`}>
          <span className="toast-icon">
            {toast.tone === "success" ? <Check size={15} /> : toast.tone === "error" ? <AlertTriangle size={15} /> : <Info size={15} />}
          </span>
          <span className="toast-msg">{toast.message}</span>
          <button className="toast-close" onClick={() => onDismiss(toast.id)} aria-label="Fechar aviso">
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
