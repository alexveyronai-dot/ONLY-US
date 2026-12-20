import { useCallback, useEffect, useRef, useState } from "react";
import { animate } from "animejs";
import { AnimatePresence, motion } from "motion/react";
import type { Session } from "@supabase/supabase-js";
import { ThinkingOrb } from "thinking-orbs";
import { MessageCircle, Heart, Images, UserRound, SlidersHorizontal } from "lucide-react";
import AuthScreen from "./components/AuthScreen";
import ChatView from "./components/ChatView";
import MomentsView from "./components/MomentsView";
import GalleryView from "./components/GalleryView";
import LabView from "./components/LabView";
import ProfileView from "./components/ProfileView";
import SpaceGate from "./components/SpaceGate";
import SettingsView from "./components/SettingsView";
import { supabase } from "./lib/supabase";
import { getMySpace, type SpaceSummary } from "./lib/space";
type Tab = "chat" | "moments" | "gallery" | "profile" | "settings" | "lab";

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [space, setSpace] = useState<SpaceSummary | null>(null);
  const [tab, setTab] = useState<Tab>("chat");
  const [inviteCopied, setInviteCopied] = useState(false);
  const brandRef = useRef<HTMLDivElement>(null);
  const [recovery, setRecovery] = useState(window.location.hash.includes("type=recovery"));
  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data }) => { if (active) { setSession(data.session); setChecking(false); } });
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === "SIGNED_OUT" || event === "SIGNED_IN" || event === "PASSWORD_RECOVERY") setSpace(null);
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      setChecking(false);
    });
    const onHash = () => setRecovery(window.location.hash.includes("type=recovery"));
    window.addEventListener("hashchange", onHash);
    return () => { active = false; listener.subscription.unsubscribe(); window.removeEventListener("hashchange", onHash); };
  }, []);
  useEffect(() => {
    const node = brandRef.current;
    if (!node || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const animation = animate(node, { rotate: [-7, 0], scale: [0.92, 1], duration: 420, ease: "outBack" });
    return () => { animation.cancel(); };
  }, [tab]);
  useEffect(() => {
    if (!space?.space_id) return;
    const channel = supabase.channel("react-space-members-" + space.space_id)
      .on("postgres_changes", { event: "*", schema: "public", table: "space_members", filter: "space_id=eq." + space.space_id }, () => {
        void getMySpace().then(nextSpace => setSpace(nextSpace)).catch(error => {
          console.error("Failed to refresh space membership", error);
        });
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [space?.space_id]);
  const handleSpaceReady = useCallback((nextSpace: SpaceSummary) => setSpace(nextSpace), []);
  const handleAuthenticated = useCallback(() => { void supabase.auth.getSession().then(({ data }) => setSession(data.session)); }, []);
  if (checking) return <main className="loading-screen"><ThinkingOrb state="connecting" size={64} theme="dark" /><span>Подключаем ONLY US</span></main>;
  if (recovery) return <AuthScreen onAuthenticated={() => { setRecovery(false); window.history.replaceState(null, "", window.location.pathname); handleAuthenticated(); }} />;
  if (!session) return <AuthScreen onAuthenticated={handleAuthenticated} />;
  if (!space) return <SpaceGate onReady={handleSpaceReady} />;
  return <main className="workspace-screen">
    <header className="workspace-header"><div ref={brandRef} className="brand-mark small"><img src="./cat.svg" alt="" /></div><span>ONLY US</span>{space.member_count < 2 && <button className="invite-code-button" type="button" onClick={() => { void navigator.clipboard.writeText(space.invite_code).then(() => setInviteCopied(true)).catch(() => setInviteCopied(false)); }}>{inviteCopied ? "Код скопирован" : "Код · " + space.invite_code}</button>}<span className="workspace-members">{space.member_count}/2</span><button className="quiet-button" onClick={() => void supabase.auth.signOut()} type="button">Выйти</button></header>
    <div className="workspace-content"><AnimatePresence mode="wait"><motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }} transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}>
      {tab === "chat" && <ChatView spaceId={space.space_id} memberCount={space.member_count} user={session.user} /> }
      {tab === "moments" && <MomentsView spaceId={space.space_id} user={session.user} /> }
      {tab === "gallery" && <GalleryView spaceId={space.space_id} /> }
      {tab === "profile" && <ProfileView spaceId={space.space_id} user={session.user} /> }
      {tab === "settings" && <SettingsView onOpenLab={() => setTab("lab")} onSignOut={() => { void supabase.auth.signOut(); }} /> }
      {tab === "lab" && <LabView user={session.user} spaceId={space.space_id} /> }
    </motion.div></AnimatePresence></div>
    <nav className="bottom-nav" aria-label="Разделы ONLY US">
      <button aria-current={tab === "chat" ? "page" : undefined} className={tab === "chat" ? "active" : ""} onClick={() => setTab("chat")} type="button">{tab === "chat" && <motion.span className="nav-active-glass" layoutId="nav-active-glass" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}<MessageCircle aria-hidden="true" /><span>Чат</span></button>
      <button aria-current={tab === "moments" ? "page" : undefined} className={tab === "moments" ? "active" : ""} onClick={() => setTab("moments")} type="button">{tab === "moments" && <motion.span className="nav-active-glass" layoutId="nav-active-glass" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}<Heart aria-hidden="true" /><span>Моменты</span></button>
      <button aria-current={tab === "gallery" ? "page" : undefined} className={tab === "gallery" ? "active" : ""} onClick={() => setTab("gallery")} type="button">{tab === "gallery" && <motion.span className="nav-active-glass" layoutId="nav-active-glass" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}<Images aria-hidden="true" /><span>Галерея</span></button>
      <button aria-current={tab === "profile" ? "page" : undefined} className={tab === "profile" ? "active" : ""} onClick={() => setTab("profile")} type="button">{tab === "profile" && <motion.span className="nav-active-glass" layoutId="nav-active-glass" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}<UserRound aria-hidden="true" /><span>Профиль</span></button>
      <button aria-current={tab === "settings" ? "page" : undefined} className={tab === "settings" ? "active" : ""} onClick={() => setTab("settings")} type="button">{tab === "settings" && <motion.span className="nav-active-glass" layoutId="nav-active-glass" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}<SlidersHorizontal aria-hidden="true" /><span>Настройки</span></button>
    </nav>
  </main>;
}