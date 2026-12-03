import React, { useEffect, useRef, useState } from "react";

const paths = {
  agent: "M8 4h8v3h3v13H5V7h3V4ZM9 12h.01M15 12h.01M9 16h6M12 1v3",
  book: "M3 4h7l2 2 2-2h7v15h-7l-2 2-2-2H3V4ZM12 6v15",
  link: "m9 15 6-6M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0m2 10a4 4 0 0 0 6 0l4-4a4 4 0 0 0-6-6l-1 1",
  branch: "M6 3v12a4 4 0 0 0 4 4h8M6 8h8a4 4 0 0 0 4-4V3m-3 13 3 3-3 3m0-16 3-3 3 3",
  back: "M20 12H4m6-6-6 6 6 6", undo: "M9 4 3 10l6 6M3 10h11a6 6 0 0 1 0 12", redo: "m15 4 6 6-6 6M21 10H10a6 6 0 0 0 0 12",
  layout: "M3 3h7v6H3V3Zm11 0h7v6h-7V3ZM9 15h7v6H9v-6ZM6 9v3h12V9m-6 3v3",
  fit: "M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6", play: "m8 4 12 8-12 8V4Z",
  fullscreen: "M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5M3 3l5 5m13-5-5 5M3 21l5-5m13 5-5-5",
  restore: "M3 8h5V3m13 5h-5V3M3 16h5v5m13-5h-5v5M3 3l5 5m13-5-5 5M3 21l5-5m13 5-5-5",
  plus: "M12 5v14M5 12h14", minus: "M5 12h14", close: "m6 6 12 12M6 18 18 6",
  menu: "M4 6h16M4 12h16M4 18h16", search: "M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 6 6",
  more: "M5 12h.01M12 12h.01M19 12h.01", trash: "M3 6h18M8 6V3h8v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  check: "m4 12 5 5L20 6", copy: "M9 9h12v12H9V9ZM15 9V3H3v12h6", settings: "M4 7h16M4 17h16M8 4v6m8 4v6",
};
export function Icon({ name, size = 18 }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name] || paths.agent} /></svg>;
}
export function IconButton({ icon, label, ...props }) {
  return <button type="button" className="ide-icon-button" title={label} aria-label={label} {...props}><Icon name={icon} /></button>;
}
export function FullscreenButton({ targetRef, onError }) {
  const [active, setActive] = useState(false);
  const [pending, setPending] = useState(false);
  const mounted = useRef(false);
  const changing = useRef(false);
  useEffect(() => {
    mounted.current = true;
    const document = targetRef.current.ownerDocument;
    const update = () => setActive(document.fullscreenElement === targetRef.current);
    update();
    document.addEventListener("fullscreenchange", update);
    return () => {
      mounted.current = false;
      document.removeEventListener("fullscreenchange", update);
    };
  }, [targetRef]);

  async function toggle() {
    const target = targetRef.current;
    if (!target || changing.current) return;
    const document = target.ownerDocument;
    changing.current = true;
    setPending(true);
    const entering = document.fullscreenElement !== target;
    try {
      if (!entering) await document.exitFullscreen();
      else if (target.requestFullscreen && document.fullscreenEnabled) await target.requestFullscreen();
      else throw new Error("Fullscreen API unavailable");
    } catch (error) {
      if (mounted.current) onError(entering
        ? "浏览器未允许进入全屏，编辑布局保持不变。可尝试按 F11 进入浏览器全屏。"
        : `无法退出全屏：${error.message}`);
    } finally {
      changing.current = false;
      if (mounted.current) setPending(false);
    }
  }
  return <IconButton icon={active ? "restore" : "fullscreen"} label={active ? "退出全屏" : "全屏编辑"} aria-pressed={active} disabled={pending} onClick={toggle} />;
}
export function ConfirmDialog({ title, message, confirmLabel = "确认", onConfirm, onCancel }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog className="ide-dialog" ref={ref} onCancel={(event) => { event.preventDefault(); onCancel(); }}><h2>{title}</h2><p>{message}</p><footer><button autoFocus onClick={onCancel}>取消</button><button className="ide-primary" onClick={onConfirm}>{confirmLabel}</button></footer></dialog>;
}
