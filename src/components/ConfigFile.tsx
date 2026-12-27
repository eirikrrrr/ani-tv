// Settings → the settings file: where it is, open it, and what to do when
// it was edited outside the app.

import { FileCog, FolderSearch, TriangleAlert } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { applyConfig, configPath, openConfig, resetConfigFile, useConfigStatus } from "../config";
import { reveal } from "../folders";
import { t } from "../i18n";

export function ConfigFile(props: { notify: (text: string) => void }) {
  const [path, setPath] = useState<string | null>(null);
  const status = useConfigStatus();
  useEffect(() => {
    configPath().then(setPath, () => {});
  }, []);
  const run = (p: Promise<unknown>) => p.catch((e) => props.notify(e instanceof Error ? e.message : String(e)));
  return (
    <>
      <p className="rounded-2xl bg-panel-2 px-4 py-3 text-[14px] break-all select-text">{path ?? t("Solo disponible en la app de escritorio.")}</p>
      {status.state !== "ok" && (
        <div role="status" className="mt-3 flex flex-wrap items-center gap-3 rounded-2xl bg-amber-500/10 p-4 text-[14px]">
          <TriangleAlert size={18} className="shrink-0 text-amber-500" />
          <span className="min-w-0 flex-1 basis-60">{status.state === "edited" ? t("Has cambiado el archivo. ¿Usar esos ajustes? La app se recarga: si hay algo reproduciéndose, se para.") : `${status.error} ${t("Corrígelo y pulsa «Usar el archivo»; mientras, la app sigue con tus ajustes anteriores.")}`}</span>
          <button onClick={() => run(applyConfig())} className="h-10 rounded-full bg-accent px-4 font-medium text-white">
            {t("Usar el archivo")}
          </button>
          <button onClick={() => run(resetConfigFile())} className="h-10 rounded-full bg-panel-2 px-4">
            {t("Descartar los cambios")}
          </button>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Btn icon={<FolderSearch size={16} />} disabled={!path} onClick={() => run(reveal(path!))}>
          {t("Mostrar en la carpeta")}
        </Btn>
        <Btn icon={<FileCog size={16} />} disabled={!path} onClick={() => run(openConfig())}>
          {t("Abrir el archivo")}
        </Btn>
      </div>
      <p className="mt-3 text-[13.5px] text-muted">{t("Incluye las direcciones y claves de tus fuentes: no lo compartas tal cual.")}</p>
    </>
  );
}

function Btn(props: { icon: ReactNode; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button onClick={props.onClick} disabled={props.disabled} className="flex h-11 items-center gap-2 rounded-full bg-panel-2 px-5 text-[14.5px] hover:text-accent disabled:opacity-40">
      {props.icon} {props.children}
    </button>
  );
}
