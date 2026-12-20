import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { Session } from "@supabase/supabase-js";
import { MessageCircle, Heart, Images, UserRound, SlidersHorizontal, ArrowLeft, LogOut, Copy } from "lucide-react";
import { ThinkingOrb } from "thinking-orbs";
import AuthScreen from "./components/AuthScreen";
import ChatView from "./components/ChatView";
import MomentsView from "./components/MomentsView";
import GalleryView from "./components/GalleryView";
import ProfileView from "./components/ProfileView";
import PartnerProfileView from "./components/PartnerProfileView";
import SpaceGate from "./components/SpaceGate";
import SettingsView from "./components/SettingsView";
import { supabase } from "./lib/supabase";
import { getMySpace, type SpaceSummary } from "./lib/space";

type Space = "home" | "chat" | "moments" | "gallery" | "profile" | "partner" | "settings";
const TITLES: Record<Exclude<Space, "home" | "chat">, string> = {
  moments: "Моменты", gallery: "Галерея", profile: "Мой аккаунт",
  partner: "Профиль", settings: "Настройки"
};

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [space, setSpace] = useState<SpaceSummary | null>(null);
  const [stack, setStack] = useState<Space[]>(["home"]);
  const [visited, setVisited] = useState<Space[]>(["home"]);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [recovery, setRecovery] = useState(window.location.hash.includes("type=recovery"));
  const active = stack[stack.length - 1] ?? "home";

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) { setSession(data.session); setChecking(false); }
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === "SIGNED_OUT" || event === "SIGNED_IN" || event === "PASSWORD_RECOVERY") {
        setSpace(null); setStack(["home"]); setVisited(["home"]);
      }
      if (event === "PASSWORD_RECOVERY") setRecovery(true);
      setChecking(false);
    });
    const onHash = () => setRecovery(window.location.hash.includes("type=recovery"));
    window.addEventListener("hashchange", onHash);
    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
      window.removeEventListener("hashchange", onHash);
    };
  }, []);

  useEffect(() => {
    if (!space?.space_id) return;
    const channel = supabase.channel("react-space-members-" + space.space_id)
      .on("postgres_changes", { event: "*", schema: "public", table: "space_members", filter: "space_id=eq." + space.space_id }, () => {
        void getMySpace().then(setSpace).catch(error => console.error("Failed to refresh space membership", error));
      }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [space?.space_id]);

  useEffect(() => {
    window.history.replaceState({ onlyUsSpace: "home" }, "", window.location.href);
    const onPopState = () => {
      setStack(current => current.length > 1 ? current.slice(0, -1) : ["home"]);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const navigate = useCallback((next: Space) => {
    if (next === active) return;
    window.history.pushState({ onlyUsSpace: next }, "", window.location.href);
    setStack(current => [...current, next]);
    setVisited(current => current.includes(next) ? current : [...current, next]);
  }, [active]);

  const goBack = useCallback(() => {
    if (stack.length > 1) window.history.back();
  }, [stack.length]);

  const handleSpaceReady = useCallback((nextSpace: SpaceSummary) => setSpace(nextSpace), []);
  const handleAuthenticated = useCallback(() => {
    void supabase.auth.getSession().then(({ data }) => setSession(data.session));
  }, []);

  if (checking) return <main className="loading-screen"><ThinkingOrb state="connecting" size={64} theme="dark" /><span>Подключаем ONLY US</span></main>;
  if (recovery) return <AuthScreen onAuthenticated={() => { setRecovery(false); window.history.replaceState(null, "", window.location.pathname); handleAuthenticated(); }} />;
  if (!session) return <AuthScreen onAuthenticated={handleAuthenticated} />;
  if (!space) return <SpaceGate onReady={handleSpaceReady} />;

  const renderSpace = (route: Space) => {
    if (route === "home") return <section className="home-space">
      <header className="home-space-header">
        <div className="brand-mark small"><img src="./cat.svg" alt="" /></div>
        <span>ONLY US</span>
        {space.member_count < 2 && <button className="home-invite" type="button" onClick={() => {
          void navigator.clipboard.writeText(space.invite_code).then(() => setInviteCopied(true)).catch(() => setInviteCopied(false));
        }}><Copy size={15} />{inviteCopied ? "Скопировано" : "Пригласить"}</button>}
      </header>
      <div className="home-space-intro"><p className="eyebrow">ВАШЕ ОБЩЕЕ ПРОСТРАНСТВО</p><h1>Только ваше.</h1><p>Выберите, куда отправиться.</p></div>
      <div className="space-launcher">
        <button className="space-launch-card chat-launch" onClick={() => navigate("chat")} type="button"><span className="space-launch-icon"><MessageCircle /></span><strong>Чат</strong><small>Ваш личный диалог</small></button>
        <button className="space-launch-card moments-launch" onClick={() => navigate("moments")} type="button"><span className="space-launch-icon"><Heart /></span><strong>Моменты</strong><small>То, что хочется сохранить</small></button>
        <button className="space-launch-card gallery-launch" onClick={() => navigate("gallery")} type="button"><span className="space-launch-icon"><Images /></span><strong>Галерея</strong><small>Общие воспоминания</small></button>
        <button className="space-launch-card profile-launch" onClick={() => navigate("profile")} type="button"><span className="space-launch-icon"><UserRound /></span><strong>Мой аккаунт</strong><small>Твоя личная вселенная</small></button>
        <button className="space-launch-card settings-launch" onClick={() => navigate("settings")} type="button"><span className="space-launch-icon"><SlidersHorizontal /></span><strong>Настройки</strong><small>Внешний вид и поведение</small></button>
      </div>
      <footer className="home-space-footer"><span>{space.member_count}/2 участника</span><button type="button" onClick={() => void supabase.auth.signOut()}><LogOut size={14}/>Выйти</button></footer>
    </section>;
    if (route === "chat") return <ChatView spaceId={space.space_id} memberCount={space.member_count} user={session.user} onOpenPartner={() => navigate("partner")} />;
    if (route === "moments") return <MomentsView spaceId={space.space_id} user={session.user} />;
    if (route === "gallery") return <GalleryView spaceId={space.space_id} />;
    if (route === "profile") return <ProfileView spaceId={space.space_id} user={session.user} />;
    if (route === "partner") return <PartnerProfileView spaceId={space.space_id} user={session.user} />;
    if (route === "settings") return <SettingsView onOpenLab={() => undefined} onSignOut={() => void supabase.auth.signOut()} />;
    return null;
  };

  return <main className="spatial-app">
    <AnimatePresence initial={false}>
      {visited.map(route => {
        const isActive = route === active;
        return <motion.div key={route} className={"space-layer" + (isActive ? " is-active" : "")}
          initial={{ opacity: 0, x: 34, scale: 0.985 }}
          animate={{ opacity: isActive ? 1 : 0, x: isActive ? 0 : -18, scale: isActive ? 1 : 0.985 }}
          transition={{ type: "spring", stiffness: 300, damping: 32, mass: 0.8 }}
          style={{ display: isActive ? "block" : "none", pointerEvents: isActive ? "auto" : "none" }}
          aria-hidden={!isActive} inert={!isActive}>
          {route !== "home" && route !== "chat" && <header className="space-header">
            <button className="space-back" type="button" onClick={goBack} aria-label="Назад"><ArrowLeft /></button>
            <h1>{TITLES[route]}</h1>
            <span className="space-header-spacer" />
          </header>}
          {renderSpace(route)}
        </motion.div>;
      })}
    </AnimatePresence>
  </main>;
}
