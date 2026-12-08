import React, { useEffect, useId, useRef, useState } from "react";

export function createApi(agentId) {
  return async (path, options = {}) => {
    const url = new URL(`/api/admin/iam${path}`, location.origin);
    url.searchParams.set("agent_id", agentId);
    const response = await fetch(url, { cache: "no-store", ...options, headers: { "Content-Type": "application/json", ...options.headers } });
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401) { location.assign("/admin/login"); throw new Error("登录已失效"); }
    if (!response.ok) {
      const error = new Error(typeof payload.detail === "string" ? payload.detail : `请求失败 (${response.status})，请检查输入或重试`);
      error.status = response.status; throw error;
    }
    return payload;
  };
}
export const query = (values) => new URLSearchParams(Object.entries(values).filter(([, value]) => value !== undefined && value !== null)).toString();
export const date = (value) => value ? new Date(value).toLocaleString("zh-CN", { hour12: false }) : "—";
export function sameIds(left, right) {
  const other = new Set(right);
  return left.length === right.length && left.every((value) => other.has(value));
}
export function toggleIds(ids, values, checked) {
  const changes = new Set(values);
  return checked ? [...new Set([...ids, ...values])] : ids.filter((id) => !changes.has(id));
}

export function useDebounce(value) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const timer = setTimeout(() => setDebounced(value), 220); return () => clearTimeout(timer); }, [value]);
  return debounced;
}
export function useRemote(api, path, refresh = 0, body = null) {
  const key = JSON.stringify(body);
  const [state, setState] = useState({ loading: true, data: null, error: "" });
  const [retry, setRetry] = useState(0);
  const identity = JSON.stringify([path, refresh, key, retry]);
  useEffect(() => {
    if (!path) { setState({ identity, loading: false, data: null, error: "" }); return; }
    const controller = new AbortController();
    setState({ identity, loading: true, data: null, error: "" });
    api(path, { signal: controller.signal, ...(body ? { method: "POST", body: key } : {}) })
      .then((data) => { if (!controller.signal.aborted) setState({ identity, loading: false, data, error: "" }); })
      .catch((error) => { if (!controller.signal.aborted) setState({ identity, loading: false, data: null, error: error.message }); });
    return () => controller.abort();
  }, [api, path, refresh, key, retry]);
  // Hide the preceding response immediately on a new query, before effects run.
  const current = state.identity === identity ? state : { loading: true, data: null, error: "" };
  return { ...current, reload: () => setRetry((value) => value + 1) };
}
export function Search({ value, onChange, label = "搜索", placeholder = label }) {
  return <label className="iam-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6" /><path d="m15 15 5 5" /></svg><input type="search" maxLength={100} aria-label={label} placeholder={placeholder} value={value} onChange={(event) => onChange(event.target.value)} /></label>;
}
export function Checkbox({ checked, mixed = false, ...props }) {
  const ref = useRef(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = mixed; }, [mixed]);
  return <input ref={ref} type="checkbox" checked={checked} aria-checked={mixed ? "mixed" : checked} {...props} />;
}
export function Pagination({ data, change, disabled = false }) {
  if (!data) return null;
  return <footer className="iam-pagination"><span>共 {data.total} 项</span><button disabled={disabled || data.page <= 1} onClick={() => change(data.page - 1)}>上一页</button><span>{data.page} / {data.pages}</span><button disabled={disabled || data.page >= data.pages} onClick={() => change(data.page + 1)}>下一页</button></footer>;
}
export function RemoteState({ remote, empty = "暂无数据", children }) {
  if (remote.loading) return <div className="iam-empty" role="status">正在加载…</div>;
  if (remote.error) return <div className="iam-empty iam-error" role="alert">{remote.error}<button onClick={remote.reload}>重新加载</button></div>;
  if (!remote.data?.items.length) return <div className="iam-empty">{empty}</div>;
  return children;
}
export function Modal({ title, children, footer, close, drawer = false, busy = false }) {
  const ref = useRef(null), id = useId();
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog ref={ref} aria-labelledby={id} className={drawer ? "iam-drawer" : "iam-dialog"} onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}><header><h2 id={id}>{title}</h2><button className="iam-icon" aria-label="关闭窗口" disabled={busy} onClick={close}>×</button></header><div className="iam-modal-body">{children}</div>{footer && <footer>{footer}</footer>}</dialog>;
}
export function InlineError({ error }) { return error ? <p className="iam-error" role="alert">{error}</p> : null; }
