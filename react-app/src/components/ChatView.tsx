import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
type Message = { id: string; content: string; created_at: string; user_id: string };
type Props = { spaceId: string; memberCount: number; user: User };

export default function ChatView({ spaceId, memberCount, user }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Загружаем переписку…");
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("messages").select("id,content,created_at,user_id").eq("space_id", spaceId).order("created_at", { ascending: true }).limit(300);
    if (error) { setStatus("Не удалось загрузить чат: " + error.message); return; }
    setMessages(data ?? []); setStatus(data?.length ? "" : "Здесь начнётся ваша переписка.");
  }, [spaceId]);
  useEffect(() => {
    void load();
    const channel = supabase.channel("react-chat-" + spaceId).on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: "space_id=eq." + spaceId }, () => { void load(); }).subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [load, spaceId]);
  async function send(event: FormEvent) {
    event.preventDefault(); const text = draft.trim(); if (!text || busy) return;
    setBusy(true); setDraft("");
    const { error } = await supabase.from("messages").insert({ space_id: spaceId, user_id: user.id, content: text });
    if (error) { setDraft(text); setStatus("Не удалось отправить сообщение: " + error.message); }
    else setStatus("");
    setBusy(false);
  }
  return <section className="chat-view">
    <header className="chat-top"><div><p className="eyebrow">ONLY US · ЛИЧНЫЙ ЧАТ</p><h2>Наш диалог</h2><span>{memberCount < 2 ? "Ждём второго участника" : "Приватный диалог · 2 участника"}</span></div><span className="chat-online-dot" /></header>
    <div className="chat-messages" aria-live="polite">
      {messages.map(message => <article key={message.id} className={"chat-message " + (message.user_id === user.id ? "mine" : "theirs")}>
        <p>{message.content}</p><time>{new Date(message.created_at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</time>
      </article>)}
      {!messages.length && <p className="chat-empty">{status || "Здесь начнётся ваша переписка."}</p>}
    </div>
    {status && messages.length > 0 && <p className="chat-status" role="status">{status}</p>}
    <form className="chat-composer" onSubmit={send}><input value={draft} onChange={e => setDraft(e.target.value)} maxLength={2000} placeholder="Сообщение…" aria-label="Сообщение" /><button disabled={busy || !draft.trim()} type="submit">{busy ? "…" : "Отправить"}</button></form>
  </section>;
}