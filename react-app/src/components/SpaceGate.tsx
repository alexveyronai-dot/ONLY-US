import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "motion/react";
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
  const tap = { scale: 0.975, transition: { duration: 0.12 } };
  return <motion.main className="auth-screen" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.32 }}>
    <motion.section className="auth-card space-card" initial={{ opacity: 0, y: 18, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}>
      <motion.div className="brand-mark" initial={{ scale: 0.86, rotate: -8 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 260, damping: 18 }}>◒</motion.div>
      <p className="eyebrow">ONLY US · ВАШЕ ОБЩЕЕ МЕСТО</p><h1>Сначала — мы.</h1>
      <p className="muted">Пространство рассчитано на двух участников. Один создаёт, второй входит по приглашению.</p>
      <motion.button className="primary-button" disabled={busy} onClick={() => void run("create")} type="button" whileTap={!busy ? tap : undefined}>Создать пространство</motion.button>
      <div className="or-divider"><span>ИЛИ ВВЕДИ КОД</span></div>
      <form onSubmit={e => { e.preventDefault(); void run("join"); }}>
        <label className="field"><span>Код приглашения</span><input value={inviteCode} onChange={e => setInviteCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20))} maxLength={20} required placeholder="КОД ПРИГЛАШЕНИЯ" /></label>
        <motion.button className="secondary-button" disabled={busy || inviteCode.trim().length < 6} type="submit" whileTap={!busy && inviteCode.trim().length >= 6 ? tap : undefined}>Присоединиться</motion.button>
      </form>
      <AnimatePresence mode="wait"><motion.p key={status} className="status-message" role="status" initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}>{status}</motion.p></AnimatePresence>
      <motion.button className="quiet-button" onClick={() => void signOut()} type="button" whileTap={tap}>Выйти из аккаунта</motion.button>
    </motion.section>
  </motion.main>;
}
