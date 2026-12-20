import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { motion } from "motion/react";
import { ImagePlus } from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import CallPanel from "./CallPanel";
import FileUpload from "./kokonutui/file-upload";
import { uploadResumable } from "../lib/uploads";

type Reaction = { id: string; message_id: string; user_id: string; emoji: string };
type MessageRow = {
  id: string; content: string; created_at: string; user_id: string;
  attachment_path: string | null; attachment_type: string | null;
  attachment_name: string | null; attachment_size: number | null;
  edited_at?: string | null; reply_to_id?: string | null; pinned_at?: string | null; deleted_at?: string | null;
};
type Receipt = { message_id: string; user_id: string; delivered_at: string | null; read_at: string | null };
type Message = MessageRow & { mediaUrl: string; reactions: Reaction[]; receipts: Receipt[] };
type Partner = { display_name: string; status: string; avatarUrl: string };
type Props = { spaceId: string; memberCount: number; user: User; onOpenPartner?: () => void };
const EMOJI = ["❤️", "😂", "🥺", "🔥"];
const MAX_FILE = 50 * 1024 * 1024;

export default function ChatView({ spaceId, memberCount, user, onOpenPartner }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [partner, setPartner] = useState<Partner | null>(null);
  const [draft, setDraft] = useState("");
  const [recordMode, setRecordMode] = useState<"audio" | "video">("audio");
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Загружаем переписку…");
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [editingMessage, setEditingMessage] = useState<Message | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const nearBottomRef = useRef(true);
  const db = supabase as any;
  const [selectedPhotos, setSelectedPhotos] = useState<File[]>([]);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingTimeoutRef = useRef<number | null>(null);
  const recordingUploadAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(false);
  const discardRecordingRef = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const uploadPathsRef = useRef(new WeakMap<File, string>());

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("messages")
      .select("*")
      .eq("space_id", spaceId).order("created_at", { ascending: false }).limit(300);
    if (error) { setStatus("Не удалось загрузить чат: " + error.message); return; }
    setHasMore((data ?? []).length === 300);
    const hiddenResult = await db.from("message_hidden_for").select("message_id").eq("space_id", spaceId).eq("user_id", user.id);
    const hidden = new Set((hiddenResult.data ?? []).map((item: {message_id:string}) => item.message_id));
    const rows = ((data ?? []) as MessageRow[]).filter(row => !hidden.has(row.id)).reverse();
    const [partnerResult] = await Promise.all([supabase.from("space_profiles").select("display_name,status,avatar_path").eq("space_id", spaceId).neq("user_id", user.id).maybeSingle()]);
    if (partnerResult.data) {
      let avatarUrl = "";
      if (partnerResult.data.avatar_path) { const { data: signed } = await supabase.storage.from("only-us-media").createSignedUrl(partnerResult.data.avatar_path, 3600); avatarUrl = signed?.signedUrl ?? ""; }
      setPartner({ display_name: partnerResult.data.display_name, status: partnerResult.data.status, avatarUrl });
    } else setPartner(null);
    const ids = rows.map(row => row.id);
    const [reactionResult, receiptResult] = await Promise.all([
      ids.length ? supabase.from("message_reactions").select("id,message_id,user_id,emoji").in("message_id", ids) : Promise.resolve({ data: [] as Reaction[] }),
      ids.length ? db.from("message_receipts").select("message_id,user_id,delivered_at,read_at").in("message_id", ids) : Promise.resolve({ data: [] as Receipt[] })
    ]);
    const reactionRows = reactionResult.data;
    const receiptRows = receiptResult.data ?? [];
    const mapped = await Promise.all(rows.map(async row => {
      let mediaUrl = "";
      if (row.attachment_path) {
        const { data: signed } = await supabase.storage.from("only-us-media").createSignedUrl(row.attachment_path, 3600);
        mediaUrl = signed?.signedUrl ?? "";
      }
      return { ...row, mediaUrl, reactions: (reactionRows ?? []).filter(item => item.message_id === row.id),
        receipts: receiptRows.filter((item: Receipt) => item.message_id === row.id) } as Message;
    }));
    setMessages(current => {
      const merged = new Map<string, Message>(current.filter(message => !hidden.has(message.id)).map(message => [message.id, message] as const));
      mapped.forEach(message => merged.set(message.id, message));
      return [...merged.values()].sort((a, b) => a.created_at.localeCompare(b.created_at));
    });
    const incoming = mapped.filter(row => row.user_id !== user.id && !row.deleted_at);
    const pendingReceipts = incoming.filter(row => !receiptRows.some((receipt: Receipt) => receipt.message_id === row.id && receipt.read_at));
    if (pendingReceipts.length) {
      const now = new Date().toISOString();
      await db.from("message_receipts").upsert(pendingReceipts.map(row => ({ message_id: row.id, space_id: spaceId, user_id: user.id, delivered_at: now, read_at: now })), { onConflict: "message_id,user_id" });
    }
    setStatus(mapped.length ? "" : "Здесь начнётся ваша переписка.");
  }, [spaceId, user.id]);

  useEffect(() => {
    mountedRef.current = true;
    discardRecordingRef.current = false;
    void load();
    const refreshOnVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", refreshOnVisible);
    const channel = supabase.channel("react-chat-" + spaceId)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: "space_id=eq." + spaceId }, () => { void load(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "message_reactions", filter: "space_id=eq." + spaceId }, () => { void load(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "message_receipts", filter: "space_id=eq." + spaceId }, () => { void load(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "message_hidden_for", filter: "space_id=eq." + spaceId }, () => { void load(); })
      .on("postgres_changes", { event: "*", schema: "public", table: "space_profiles", filter: "space_id=eq." + spaceId }, () => { void load(); })
      .subscribe();
    return () => {
      mountedRef.current = false;
      discardRecordingRef.current = true;
      document.removeEventListener("visibilitychange", refreshOnVisible);
      void supabase.removeChannel(channel);
      if (recordingTimeoutRef.current !== null) {
        window.clearTimeout(recordingTimeoutRef.current);
        recordingTimeoutRef.current = null;
      }
      recordingUploadAbortRef.current?.abort();
      recordingUploadAbortRef.current = null;
      const recorder = recorderRef.current;
      recorderRef.current = null;
      if (recorder) {
        recorder.ondataavailable = null;
        recorder.onstop = null;
        if (recorder.state !== "inactive") recorder.stop();
      }
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    };
  }, [load, spaceId]);

  useEffect(() => {
    if (listRef.current && nearBottomRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [messages.length]);

  async function uploadAndSend(content: string, attachment: File | null, options: { signal?: AbortSignal; onProgress?: (percent: number) => void } = {}) {
    let path: string | null = null;
    let type: "image" | "video" | "audio" | null = null;
    if (attachment) {
      if (attachment.size > MAX_FILE) throw new Error("Файл больше 50 МБ.");
      if (attachment.type.startsWith("image/")) type = "image";
      else if (attachment.type.startsWith("video/")) type = "video";
      else if (attachment.type.startsWith("audio/")) type = "audio";
      else throw new Error("Этот формат файла не поддерживается.");
      const ext = (attachment.name.split(".").pop() || "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 8) || "bin";
      path = uploadPathsRef.current.get(attachment) ?? (spaceId + "/" + user.id + "/" + crypto.randomUUID() + "." + ext);
      uploadPathsRef.current.set(attachment, path);
      try {
        await uploadResumable(attachment, path, options);
        if (options.signal?.aborted) throw new DOMException("Upload cancelled", "AbortError");
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          await supabase.storage.from("only-us-media").remove([path]);
        }
        throw error;
      }
    }
    const { error } = await db.from("messages").insert({
      space_id: spaceId, user_id: user.id, content: content || attachment?.name || "Вложение",
      attachment_path: path, attachment_type: type, attachment_name: attachment?.name ?? null,
      attachment_size: attachment?.size ?? null,
      reply_to_id: replyTo?.id ?? null
    });
    if (error) {
      if (path) await supabase.storage.from("only-us-media").remove([path]);
      throw error;
    }
    if (attachment) uploadPathsRef.current.delete(attachment);
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    const text = draft.trim();
    if ((!text && !selectedPhotos.length) || busy) return;
    setBusy(true); setStatus("Отправляем…");
    try {
      if (editingMessage) {
        const { error } = await db.rpc("edit_message", { p_message_id: editingMessage.id, p_content: text });
        if (error) throw error;
        setEditingMessage(null);
      } else {
        if (text) {
          await uploadAndSend(text, null);
          setDraft("");
        }
        for (const photo of selectedPhotos) {
          await uploadAndSend("", photo);
          setSelectedPhotos(current => current.filter(item => item !== photo));
        }
      }
      setSelectedPhotos([]);
      setReplyTo(null);
      setDraft("");
      setStatus("");
      await load();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Не удалось отправить сообщение.");
    } finally { setBusy(false); }
  }

  async function loadOlder() {
    if (loadingOlder || !hasMore || !messages.length) return;
    setLoadingOlder(true);
    const scroller = listRef.current;
    const oldHeight = scroller?.scrollHeight ?? 0;
    const oldScrollTop = scroller?.scrollTop ?? 0;
    nearBottomRef.current = false;
    try {
      const first = messages[0];
      const { data, error } = await db.from("messages").select("*").eq("space_id", spaceId)
        .lt("created_at", first.created_at).order("created_at", { ascending: false }).limit(50);
      if (error) throw error;
      setHasMore((data ?? []).length === 50);
      const rows = ((data ?? []) as MessageRow[]).reverse();
      const ids = rows.map(row => row.id);
      const [hiddenResult, reactionResult, receiptResult] = await Promise.all([
        db.from("message_hidden_for").select("message_id").eq("space_id", spaceId).eq("user_id", user.id),
        ids.length ? db.from("message_reactions").select("id,message_id,user_id,emoji").in("message_id", ids) : Promise.resolve({ data: [] }),
        ids.length ? db.from("message_receipts").select("message_id,user_id,delivered_at,read_at").in("message_id", ids) : Promise.resolve({ data: [] })
      ]);
      const hidden = new Set((hiddenResult.data ?? []).map((item: {message_id:string}) => item.message_id));
      const mapped = await Promise.all(rows.filter(row => !hidden.has(row.id)).map(async row => {
        let mediaUrl = "";
        if (row.attachment_path && !row.deleted_at) {
          const { data: signed } = await supabase.storage.from("only-us-media").createSignedUrl(row.attachment_path, 3600);
          mediaUrl = signed?.signedUrl ?? "";
        }
        return { ...row, mediaUrl,
          reactions: (reactionResult.data ?? []).filter((item: Reaction) => item.message_id === row.id),
          receipts: (receiptResult.data ?? []).filter((item: Receipt) => item.message_id === row.id)
        } as Message;
      }));
      setMessages(current => [...mapped, ...current]);
      requestAnimationFrame(() => {
        if (scroller) scroller.scrollTop = oldScrollTop + (scroller.scrollHeight - oldHeight);
      });
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Не удалось загрузить историю.");
    } finally { setLoadingOlder(false); }
  }

  async function deleteForMe(message: Message) {
    const { error } = await db.from("message_hidden_for").insert({ message_id: message.id, space_id: spaceId, user_id: user.id });
    if (error) { setStatus("Не удалось удалить сообщение: " + error.message); return; }
    setMessages(current => current.filter(item => item.id !== message.id));
  }

  async function deleteForEveryone(message: Message) {
    if (!window.confirm("Удалить сообщение у обоих участников?")) return;
    const { error } = await db.rpc("delete_message_for_everyone", { p_message_id: message.id });
    if (error) { setStatus("Не удалось удалить сообщение: " + error.message); return; }
    if (message.attachment_path && message.user_id === user.id) await supabase.storage.from("only-us-media").remove([message.attachment_path]);
    await load();
  }

  async function togglePin(message: Message) {
    const { error } = await db.rpc("toggle_pin_message", { p_message_id: message.id });
    if (error) { setStatus("Не удалось изменить закрепление: " + error.message); return; }
    await load();
  }

  async function toggleReaction(message: Message, emoji: string) {
    const own = message.reactions.find(item => item.user_id === user.id && item.emoji === emoji);
    const result = own
      ? await supabase.from("message_reactions").delete().eq("id", own.id)
      : await supabase.from("message_reactions").insert({ message_id: message.id, space_id: spaceId, user_id: user.id, emoji });
    if (result.error) setStatus("Не удалось поставить реакцию: " + result.error.message);
    else await load();
  }

  async function startRecording() {
    const mode = recordMode;
    discardRecordingRef.current = false;
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error("Запись не поддерживается этим браузером.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: mode === "video" ? { facingMode: "user", width: { ideal: 480 }, height: { ideal: 480 } } : false });
      if (!mountedRef.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      streamRef.current = stream;
      chunksRef.current = [];
      const mime = mode === "video"
        ? (["video/webm;codecs=vp8,opus", "video/webm"].find(type => MediaRecorder.isTypeSupported(type)) || "")
        : (["audio/webm;codecs=opus", "audio/webm"].find(type => MediaRecorder.isTypeSupported(type)) || "");
      const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      recorderRef.current = recorder;
      recorder.ondataavailable = event => { if (event.data.size) chunksRef.current.push(event.data); };
      recorder.onstop = async () => {
        if (recordingTimeoutRef.current !== null) {
          window.clearTimeout(recordingTimeoutRef.current);
          recordingTimeoutRef.current = null;
        }
        if (recorderRef.current === recorder) recorderRef.current = null;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || (mode === "video" ? "video/webm" : "audio/webm") });
        chunksRef.current = [];
        stream.getTracks().forEach(track => track.stop());
        if (streamRef.current === stream) streamRef.current = null;
        if (discardRecordingRef.current || !mountedRef.current) return;
        setRecording(false);
        if (!blob.size) return;
        const recorded = new File([blob], (mode === "video" ? "video-circle-" : "voice-") + Date.now() + ".webm", { type: blob.type });
        const controller = new AbortController();
        recordingUploadAbortRef.current = controller;
        setBusy(true);
        setStatus("Сохраняем запись…");
        try {
          await uploadAndSend("", recorded, { signal: controller.signal });
          if (mountedRef.current) {
            setStatus("");
            await load();
          }
        } catch (error) {
          if (mountedRef.current && !(error instanceof DOMException && error.name === "AbortError")) {
            setStatus(error instanceof Error ? error.message : "Не удалось сохранить запись.");
          }
        } finally {
          if (recordingUploadAbortRef.current === controller) recordingUploadAbortRef.current = null;
          if (mountedRef.current) setBusy(false);
        }
      };
      recorder.start(250);
      setRecording(true);
      setStatus(mode === "video" ? "Запись видеокружка идёт. Нажми ещё раз, чтобы отправить." : "Записываем голосовое. Нажми ещё раз, чтобы отправить.");
      recordingTimeoutRef.current = window.setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, mode === "video" ? 60000 : 120000);
    } catch (error) {
      streamRef.current?.getTracks().forEach(track => track.stop());
      streamRef.current = null;
      if (mountedRef.current) setStatus(error instanceof Error ? error.message : "Не удалось включить запись.");
    }
  }

  return <section className="chat-view">
    <header className="chat-top">
      <div className="chat-person"><button className="chat-partner-avatar" type="button" onClick={onOpenPartner} disabled={!partner} aria-label="Открыть профиль собеседника">{partner?.avatarUrl ? <img src={partner.avatarUrl} alt="" /> : "♡"}</button><div><p className="eyebrow">ONLY US · ЛИЧНЫЙ ЧАТ</p><h2>{partner?.display_name || "Наш диалог"}</h2><span>{memberCount < 2 ? "Ждём второго участника" : partner?.status || "Приватный диалог · 2 участника"}</span></div></div>
      <div className="chat-top-actions"><button className="chat-tool-button" type="button" onClick={() => setSearchOpen(value => !value)} aria-label="Поиск">⌕</button><span className="chat-online-dot" /><CallPanel spaceId={spaceId} user={user} /></div>
    </header>
    {searchOpen && <div className="chat-search"><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Найти в переписке…" /><button type="button" onClick={() => { setSearch(""); setSearchOpen(false); }} aria-label="Закрыть поиск">×</button></div>}
    {messages.some(message => message.pinned_at && !message.deleted_at) && <button className="chat-pinned-bar" type="button" onClick={() => { const pinned = messages.find(message => message.pinned_at && !message.deleted_at); if (pinned) document.getElementById("message-" + pinned.id)?.scrollIntoView({ behavior: "smooth", block: "center" }); }}>⌖ Закреплённое сообщение</button>}
    <div className="chat-messages" aria-live="polite" ref={listRef} onScroll={event => { const el = event.currentTarget; nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 100; if (el.scrollTop < 28 && hasMore && !loadingOlder) void loadOlder(); }}>
      {hasMore && messages.length >= 300 && <button className="load-older-button" type="button" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder ? "Загружаем…" : "Загрузить предыдущие сообщения"}</button>}
      {messages.filter(message => !search || message.content.toLocaleLowerCase().includes(search.toLocaleLowerCase())).map(message => <motion.article id={"message-" + message.id} key={message.id} className={"chat-message " + (message.user_id === user.id ? "mine" : "theirs")} initial={{ opacity: 0, y: 9, scale: 0.99 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
        {message.reply_to_id && <button className="message-reply-quote" type="button" onClick={() => document.getElementById("message-" + message.reply_to_id)?.scrollIntoView({ behavior: "smooth", block: "center" })}>↳ {messages.find(item => item.id === message.reply_to_id)?.content || "Ответ на сообщение"}</button>}
        {message.deleted_at ? <p className="message-deleted">Сообщение удалено</p> : <>
        {message.attachment_type === "image" && message.mediaUrl && <a href={message.mediaUrl} target="_blank" rel="noreferrer"><img className="message-attachment-image" src={message.mediaUrl} alt={message.attachment_name || "Фото"} loading="lazy" /></a>}
        {message.attachment_type === "video" && message.mediaUrl && <video className={message.attachment_name?.startsWith("video-circle-") ? "message-attachment-video circle" : "message-attachment-video"} src={message.mediaUrl} controls playsInline preload="metadata" />}
        {message.attachment_type === "audio" && message.mediaUrl && <audio className="message-attachment-audio" src={message.mediaUrl} controls preload="metadata" />}
        {message.content && message.content !== message.attachment_name && <p>{message.content}</p>}
        </>}
        <div className="message-meta"><time>{new Date(message.created_at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</time>{message.edited_at && <small>изменено</small>}{message.user_id === user.id && !message.deleted_at && <small>{message.receipts.some(item => item.read_at) ? "Прочитано" : message.receipts.some(item => item.delivered_at) ? "Доставлено" : "Отправлено"}</small>}</div>
        <div className="message-actions">
          <button type="button" onClick={() => { setReplyTo(message); setEditingMessage(null); }} aria-label="Ответить">↩</button>
          {message.user_id === user.id && !message.deleted_at && <button type="button" onClick={() => { setEditingMessage(message); setReplyTo(null); setDraft(message.content); }} aria-label="Редактировать">✎</button>}
          <button type="button" onClick={() => void togglePin(message)} aria-label="Закрепить">⌖</button>
          <button type="button" onClick={() => void deleteForMe(message)} aria-label="Удалить у себя">⌫</button>
          {message.user_id === user.id && !message.deleted_at && <button type="button" onClick={() => void deleteForEveryone(message)} aria-label="Удалить у всех">×</button>}
        </div>
        <div className="message-reactions">
          {EMOJI.map(emoji => {
            const count = message.reactions.filter(item => item.emoji === emoji).length;
            const selected = message.reactions.some(item => item.user_id === user.id && item.emoji === emoji);
            return <motion.button key={emoji} className={selected ? "reaction selected" : "reaction"} onClick={() => void toggleReaction(message, emoji)} type="button" aria-label={"Реакция " + emoji} whileTap={{ scale: 0.84 }}>{emoji}{count > 0 && <small>{count}</small>}</motion.button>;
          })}
        </div>
      </motion.article>)}
      {!messages.length && <p className="chat-empty">{status || "Здесь начнётся ваша переписка."}</p>}
    </div>
    {status && messages.length > 0 && <p className="chat-status" role="status">{status}</p>}
    {(replyTo || editingMessage) && <div className="composer-context"><span>{editingMessage ? "Редактирование" : "Ответ на сообщение"}: {(editingMessage || replyTo)?.content || "Вложение"}</span><button type="button" onClick={() => { setReplyTo(null); setEditingMessage(null); setDraft(""); }}>×</button></div>}
    {selectedPhotos.length > 0 && <div className="photo-preview-row">{selectedPhotos.map((photo,index) => <span className="photo-preview-name" key={photo.name+index}>{photo.name}<button type="button" onClick={() => setSelectedPhotos(current => current.filter((_,i)=>i!==index))} aria-label="Убрать фото">×</button></span>)}</div>}
    <form className="chat-composer" onSubmit={send}>
      <input ref={photoInputRef} type="file" accept="image/*" multiple hidden onChange={event => { const files = Array.from(event.target.files ?? []).filter(file => file.type.startsWith("image/") && file.size <= MAX_FILE); setSelectedPhotos(current => [...current, ...files].slice(0, 10)); event.target.value = ""; }} />
      <button className="photo-attach-button" type="button" onClick={() => photoInputRef.current?.click()} aria-label="Добавить фотографии"><ImagePlus size={19} /></button>
      <input value={draft} onChange={e => setDraft(e.target.value)} maxLength={2000} placeholder="Сообщение…" aria-label="Сообщение" />
      <button className="composer-icon" type="button" onClick={() => setRecordMode(mode => mode === "audio" ? "video" : "audio")} aria-label="Переключить голос или видеокружок">{recordMode === "audio" ? "◖" : "◉"}</button>
      <button className={recording ? "record-button recording" : "record-button"} type="button" disabled={busy} onClick={() => recording ? recorderRef.current?.stop() : void startRecording()} aria-label={recording ? "Остановить запись" : "Начать запись"}>{recording ? "■" : "●"}</button>
      <button className="send-button" disabled={busy || (!draft.trim() && !selectedPhotos.length)} type="submit">{busy ? "…" : "➤"}</button>
    </form>
    <div className="chat-upload-panel dark"><FileUpload
      acceptedFileTypes={["image/jpeg","image/png","image/webp","image/gif","video/mp4","video/webm","audio/mpeg","audio/ogg","audio/webm","audio/mp4","audio/wav","audio/aac"]}
      maxFileSize={MAX_FILE}
      maxFiles={5}
      multiple
      onUpload={async (uploadFile, helpers) => {
        setStatus("Загружаем " + uploadFile.name + "…");
        try { await uploadAndSend("", uploadFile, { signal: helpers.signal, onProgress: helpers.onProgress }); setStatus(""); await load(); }
        catch (error) { setStatus(error instanceof Error ? error.message : "Не удалось загрузить файл."); throw error; }
      }}
      onComplete={() => setStatus("")}
      onUploadSuccess={() => setStatus("")}
      onFileRemove={uploadFile => { uploadPathsRef.current.delete(uploadFile); }}
    /></div>
  </section>;
}
