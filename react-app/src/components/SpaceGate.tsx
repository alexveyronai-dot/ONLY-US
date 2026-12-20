import { useEffect, useState } from "react";
import { createSpace, getMySpace, joinSpace, type SpaceSummary } from "../lib/space";
import { supabase } from "../lib/supabase";
type Props = { onReady: (space: SpaceSummary) => void };

export default function SpaceGate({ onReady }: Props) {
  const [inviteCode, setInviteCode] = useState("");
  const [status, setStatus] = useState("Проверяем твоё пространство…");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    getMySpace().then(space => { if (!active) return; if (space) onReady(space); else setStatus("Создай наше пространство или присоединись по коду."); })
      .catch(error => { if (active) setStatus(error instanceof Error ? error.message : "Не удалось проверить пространство."); });
    return () => { active = false; };
  }, [onReady]);
  async function run(action: "create" | "join") {
    setBusy(true); setStatus(action === "create" ? "Создаём пространство…" : "Подключаемся…");
    try {
      if (action === "create") await createSpace(); else await joinSpace(inviteCode);
      const space = await getMySpace(); if (!space) throw new Error("Не удалось загрузить созданное пространство."); onReady(space);
    } catch (error) { setStatus(error instanceof Error ? error.message : "Не удалось выполнить действие."); }
    finally { setBusy(false); }
  }
  async function signOut() { await supabase.auth.signOut(); window.location.reload(); }
  return <main className="auth-screen"><section className="auth-card space-card">
    <div className="brand-mark">◒</div><p className="eyebrow">ONLY US · ВАШЕ ОБЩЕЕ МЕСТО</p><h1>Сначала — мы.</h1>
    <p className="muted">Пространство рассчитано на двух участников. Один создаёт, второй входит по приглашению.</p>
    <button className="primary-button" disabled={busy} onClick={() => void run("create")} type="button">Создать пространство</button>
    <div className="or-divider"><span>ИЛИ ВВЕДИ КОД</span></div>
    <form onSubmit={e => { e.preventDefault(); void run("join"); }}>
      <label className="field"><span>Код приглашения</span><input value={inviteCode} onChange={e => setInviteCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20))} maxLength={20} required placeholder="КОД ПРИГЛАШЕНИЯ" /></label>
      <button className="secondary-button" disabled={busy || inviteCode.trim().length < 6} type="submit">Присоединиться</button>
    </form>
    <p className="status-message" role="status">{status}</p><button className="quiet-button" onClick={() => void signOut()} type="button">Выйти из аккаунта</button>
  </section></main>;
}