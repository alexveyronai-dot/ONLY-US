import { useCallback, useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { ThinkingOrb } from "thinking-orbs";
import AuthScreen from "./components/AuthScreen";
import ChatView from "./components/ChatView";
import SpaceGate from "./components/SpaceGate";
import { supabase } from "./lib/supabase";
import type { SpaceSummary } from "./lib/space";

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [space, setSpace] = useState<SpaceSummary | null>(null);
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
  const handleSpaceReady = useCallback((nextSpace: SpaceSummary) => setSpace(nextSpace), []);
  const handleAuthenticated = useCallback(() => { void supabase.auth.getSession().then(({ data }) => setSession(data.session)); }, []);
  if (checking) return <main className="loading-screen"><ThinkingOrb state="connecting" size={64} theme="dark" /><span>Подключаем ONLY US</span></main>;
  if (recovery) return <AuthScreen onAuthenticated={() => { setRecovery(false); window.history.replaceState(null, "", window.location.pathname); handleAuthenticated(); }} />;
  if (!session) return <AuthScreen onAuthenticated={handleAuthenticated} />;
  if (!space) return <SpaceGate onReady={handleSpaceReady} />;
  return <main className="workspace-screen">
    <header className="workspace-header"><div className="brand-mark small">◒</div><span>ONLY US</span><span className="workspace-members">{space.member_count}/2</span><button className="quiet-button" onClick={() => void supabase.auth.signOut()} type="button">Выйти</button></header>
    <ChatView spaceId={space.space_id} memberCount={space.member_count} user={session.user} />
  </main>;
}