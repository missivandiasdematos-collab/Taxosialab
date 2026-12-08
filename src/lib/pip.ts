export interface DocumentPipApi {
  requestWindow(options?: { width?: number; height?: number }): Promise<Window>;
  readonly window: Window | null;
}

export function getDocumentPip(): DocumentPipApi | null {
  const w = window as unknown as { documentPictureInPicture?: DocumentPipApi };
  return w.documentPictureInPicture ?? null;
}

export interface PipHandle {
  win: Window;
  container: HTMLElement;
}

/** Abre a janela Document PiP e copia os estilos (dev e produção) para ela. */
export async function openPipWindow(width: number, height: number): Promise<PipHandle> {
  const api = getDocumentPip();
  if (!api) throw new Error("Document Picture-in-Picture indisponivel.");
  const win = await api.requestWindow({ width, height });

  for (const node of Array.from(
    document.head.querySelectorAll('style, link[rel="stylesheet"]'),
  )) {
    win.document.head.appendChild(node.cloneNode(true));
  }

  win.document.title = "Taxosia Lab · PIP";
  win.document.body.style.margin = "0";

  const container = win.document.createElement("div");
  container.className = "pip-root";
  win.document.body.appendChild(container);
  return { win, container };
}

type VideoWithPip = HTMLVideoElement & {
  webkitRequestPictureInPicture?: () => Promise<unknown>;
};

export function supportsVideoPip(video: HTMLVideoElement | null): boolean {
  if (!video) return false;
  const v = video as VideoWithPip;
  return (
    typeof v.requestPictureInPicture === "function" ||
    typeof v.webkitRequestPictureInPicture === "function"
  );
}

/** Fallback: PiP nativo do elemento de video (Safari/Firefox). */
export async function openVideoPip(video: HTMLVideoElement): Promise<void> {
  const v = video as VideoWithPip;
  if (typeof v.requestPictureInPicture === "function") {
    await v.requestPictureInPicture();
  } else if (typeof v.webkitRequestPictureInPicture === "function") {
    await v.webkitRequestPictureInPicture();
  } else {
    throw new Error("Picture-in-Picture de video indisponivel.");
  }
}
