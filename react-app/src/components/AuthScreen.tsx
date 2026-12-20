import { useState, type FormEvent } from "react";
import { motion, AnimatePresence } from "motion/react";
import { supabase } from "../lib/supabase";
type Props = { onAuthenticated: () => void };

export default function AuthScreen({ onAuthenticated }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [mode, setMode] = useState<"login" | "signup" | "recovery">("login");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const recoveryCallback = window.location.hash.includes("type=recovery");
  const redirectUrl = window.location.origin + window.location.pathname;

  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setStatus("");
    try {
      if (mode === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error; onAuthenticated();
      } else if (mode === "signup") {
        const { data, error } = await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: redirectUrl } });
        if (error) throw error;
        setStatus(data.session ? "Аккаунт создан. Открываем пространство…" : "Аккаунт создан. Подтверди почту по ссылке из письма, затем войди.");
        if (data.session) onAuthenticated();
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirectUrl });
        if (error) throw error;
        setStatus("Если аккаунт существует, ссылка для восстановления отправлена. Проверь почту и папку «Спам».");
      }
    } catch (error) { setStatus(error instanceof Error ? error.message : "Не удалось выполнить запрос."); }
    finally { setBusy(false); }
  }

  async function googleSignIn() {
    setBusy(true); setStatus("");
    try {
      const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: redirectUrl, queryParams: { prompt: "select_account" } } });
      if (error) setStatus(error.message);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Не удалось подключить Google.");
    } finally {
      setBusy(false);
    }
  }

  async function saveNewPassword(event: FormEvent) {
    event.preventDefault(); setStatus("");
    if (password.length < 6) { setStatus("Пароль должен содержать минимум 6 символов."); return; }
    if (password !== confirmPassword) { setStatus("Пароли не совпадают."); return; }
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      window.history.replaceState(null, "", window.location.pathname);
      setPassword("");
      setConfirmPassword("");
      setMode("login");
      setStatus("Пароль обновлён. Теперь войди с новым паролем.");
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Не удалось обновить пароль.");
    } finally {
      setBusy(false);
    }
  }

  const tap = { scale: 0.975, transition: { duration: 0.12 } };

  return <motion.main className="auth-screen" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.32 }}>
    <motion.section className="auth-card" initial={{ opacity: 0, y: 18, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}>
      <motion.div className="brand-mark" initial={{ scale: 0.86, rotate: -8 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 260, damping: 18 }}>◒</motion.div>
      <p className="eyebrow">ЛИЧНОЕ ПРОСТРАНСТВО ДЛЯ ДВОИХ</p>
      <h1>ONLY US</h1>
      <p className="muted">{mode === "login" ? "С возвращением." : mode === "signup" ? "Создай свой аккаунт." : "Вернём доступ."}</p>
      <form onSubmit={recoveryCallback ? saveNewPassword : submit}>
        {!recoveryCallback && <label className="field"><span>Электронная почта</span><input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder="name@example.com" /></label>}
        {(mode !== "recovery" || recoveryCallback) && <label className="field"><span>{recoveryCallback ? "Новый пароль" : "Пароль"}</span><input type="password" minLength={6} autoComplete={mode === "login" ? "current-password" : "new-password"} required value={password} onChange={e => setPassword(e.target.value)} placeholder="Не менее 6 символов" /></label>}
        {recoveryCallback && <label className="field"><span>Повтори новый пароль</span><input type="password" minLength={6} autoComplete="new-password" required value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Повтори пароль" /></label>}
        <motion.button className="primary-button" type="submit" disabled={busy} whileTap={!busy ? tap : undefined}>{busy ? "Подожди…" : recoveryCallback ? "Сохранить пароль" : mode === "login" ? "Войти" : mode === "signup" ? "Создать аккаунт" : "Отправить ссылку"}</motion.button>
      </form>
      {mode === "login" && <motion.button className="secondary-button" disabled={busy} onClick={googleSignIn} type="button" whileTap={!busy ? tap : undefined}>Продолжить с Google</motion.button>}
      <div className="auth-links">{mode !== "login" ? <motion.button whileTap={tap} onClick={() => { setMode("login"); setStatus(""); }} type="button">← Ко входу</motion.button> : <><motion.button whileTap={tap} onClick={() => { setMode("signup"); setStatus(""); }} type="button">Создать аккаунт</motion.button><motion.button whileTap={tap} onClick={() => { setMode("recovery"); setStatus(""); }} type="button">Что, пароля нет?</motion.button></>}</div>
      <AnimatePresence mode="wait">{status && <motion.p key={status} className="status-message" role="status" initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}>{status}</motion.p>}</AnimatePresence>
      <p className="footnote">Твои данные доступны только участникам пространства.</p>
    </motion.section>
  </motion.main>;
}
