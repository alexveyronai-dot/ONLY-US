import { useCallback, useEffect, useState, type FormEvent } from "react";
import { motion, AnimatePresence } from "motion/react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { uploadResumable } from "../lib/uploads";
type Moment = { id: string; title: string; note: string; created_at: string; attachment_path: string | null; attachment_name: string | null };
type MomentCard = Moment & { imageUrl: string };
type Props = { spaceId: string; user: User };
const MAX_IMAGE_SIZE = 50 * 1024 * 1024;
const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];
const DEFAULT_TITLE = "Без названия";

export default function MomentsView({ spaceId, user }: Props) {
  const [items, setItems] = useState<MomentCard[]>([]);
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("Загружаем моменты…");
  const load = useCallback(async () => {
    const { data, error } = await supabase.from("moments").select("id,title,note,created_at,attachment_path,attachment_name").eq("space_id", spaceId).order("created_at", { ascending: false }).limit(100);
    if (error) { setStatus("Не удалось загрузить моменты: " + error.message); return; }
    const cards = await Promise.all((data ?? []).map(async item => {
      let imageUrl = "";
      if (item.attachment_path) { const { data: signed } = await supabase.storage.from("only-us-media").createSignedUrl(item.attachment_path, 3600); imageUrl = signed?.signedUrl ?? ""; }
      return { ...item, imageUrl };
    }));
    setItems(cards); setStatus(cards.length ? "" : "Пока нет сохранённых моментов.");
  }, [spaceId]);
  useEffect(() => {
    void load();
    const refreshOnVisible = () => { if (document.visibilityState === "visible") void load(); };
    document.addEventListener("visibilitychange", refreshOnVisible);
    const channel = supabase.channel("react-moments-" + spaceId).on("postgres_changes", { event: "INSERT", schema: "public", table: "moments", filter: "space_id=eq." + spaceId }, () => { void load(); }).subscribe();
    return () => { document.removeEventListener("visibilitychange", refreshOnVisible); void supabase.removeChannel(channel); };
  }, [load, spaceId]);
  function chooseFile(next: File | null) {
    if (!next) { setFile(null); return; }
    if (!IMAGE_TYPES.includes(next.type)) { setStatus("Поддерживаются JPG, PNG, WEBP и GIF."); return; }
    if (next.size > MAX_IMAGE_SIZE) { setStatus("Фотография больше 50 МБ."); return; }
    setFile(next); setStatus("");
  }

  async function save(event: FormEvent) {
    event.preventDefault(); if ((!title.trim() && !note.trim() && !file) || busy) return;
    setBusy(true); setStatus("Сохраняем момент…");
    let attachmentPath: string | null = null;
    try {
      if (file) {
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        attachmentPath = spaceId + "/" + user.id + "/" + crypto.randomUUID() + "-" + safeName;
        await uploadResumable(file, attachmentPath);
      }
      const safeTitle = title.trim() || DEFAULT_TITLE;
      const { error } = await supabase.from("moments").insert({ space_id: spaceId, user_id: user.id, title: safeTitle, note: note.trim(), attachment_path: attachmentPath, attachment_name: file?.name ?? null });
      if (error) throw error;
      setTitle(""); setNote(""); setFile(null);
      const input = document.getElementById("moment-image") as HTMLInputElement | null; if (input) input.value = "";
      setStatus(""); await load();
    } catch (error) {
      if (attachmentPath) await supabase.storage.from("only-us-media").remove([attachmentPath]);
      setStatus(error instanceof Error ? error.message : "Не удалось сохранить момент.");
    }
    finally { setBusy(false); }
  }
  const tap = { scale: 0.975, transition: { duration: 0.12 } };
  return <section className="content-view">
    <motion.header className="section-heading" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35 }}>
      <p className="eyebrow">ONLY US · НАША ИСТОРИЯ</p><h2>Моменты</h2><p className="muted">Сохраняйте то, к чему захочется вернуться.</p>
    </motion.header>
    <motion.form className="moment-form" onSubmit={save} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.42, delay: 0.06 }}>
      <input value={title} onChange={e => setTitle(e.target.value)} maxLength={100} placeholder="Название момента (необязательно)" aria-label="Название момента, необязательно" />
      <textarea value={note} onChange={e => setNote(e.target.value)} maxLength={1000} rows={3} placeholder="Небольшая заметка…" aria-label="Заметка к моменту" />
      <label className="file-picker" htmlFor="moment-image">＋ {file ? file.name : "Добавить фотографию"}</label>
      <input id="moment-image" className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={e => chooseFile(e.target.files?.[0] ?? null)} />
      <motion.button className="primary-button" disabled={busy || (!title.trim() && !note.trim() && !file)} type="submit" whileTap={!busy ? tap : undefined}>{busy ? "Сохраняем…" : "Сохранить момент"}</motion.button>
    </motion.form>
    <AnimatePresence mode="wait">{status && <motion.p key={status} className="status-message" role="status" initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.18 }}>{status}</motion.p>}</AnimatePresence>
    <div className="moments-grid">{items.map((item, index) => <motion.article className="moment-card" key={item.id} initial={{ opacity: 0, y: 14, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.32, delay: Math.min(index * 0.035, 0.28), ease: [0.22, 1, 0.36, 1] }} whileHover={{ y: -3, transition: { duration: 0.18 } }}>
      {item.imageUrl && <img src={item.imageUrl} alt={item.attachment_name || item.title} loading="lazy" /> }
      <div className="moment-card-body"><h3>{item.title}</h3>{item.note && <p>{item.note}</p>}<time>{new Date(item.created_at).toLocaleDateString("ru-RU")}</time></div>
    </motion.article>)}</div>
  </section>;
}
