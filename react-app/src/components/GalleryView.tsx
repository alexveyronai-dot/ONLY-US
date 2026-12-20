import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase";
type MediaItem = { id: string; kind: "image" | "video" | "audio"; url: string; title: string; date: string };
type Props = { spaceId: string };

export default function GalleryView({ spaceId }: Props) {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [status, setStatus] = useState("Собираем вашу галерею…");
  useEffect(() => {
    let active = true;
    async function load() {
      const [messages, moments] = await Promise.all([
        supabase.from("messages").select("id,created_at,attachment_path,attachment_type,attachment_name").eq("space_id", spaceId).not("attachment_path", "is", null).order("created_at", { ascending: false }).limit(200),
        supabase.from("moments").select("id,created_at,attachment_path,attachment_name,title").eq("space_id", spaceId).not("attachment_path", "is", null).order("created_at", { ascending: false }).limit(100)
      ]);
      if (messages.error) throw messages.error;
      if (moments.error) throw moments.error;
      const raw: Array<{ id: string; created_at: string; attachment_path: string | null; attachment_type?: string | null; attachment_name: string | null; title?: string }> = [
        ...(messages.data ?? []), ...(moments.data ?? []).map(item => ({ ...item, attachment_type: "image" }))
      ];
      const resolved = await Promise.all(raw.filter(item => item.attachment_path).map(async item => {
        const { data, error } = await supabase.storage.from("only-us-media").createSignedUrl(item.attachment_path!, 3600);
        if (error || !data?.signedUrl) return null;
        const kind = item.attachment_type === "video" ? "video" : item.attachment_type === "audio" ? "audio" : "image";
        return { id: item.id, kind, url: data.signedUrl, title: item.title || item.attachment_name || "Вложение", date: new Date(item.created_at).toLocaleDateString("ru-RU") } as MediaItem;
      }));
      if (!active) return;
      const clean = resolved.filter((item): item is MediaItem => Boolean(item));
      setItems(clean); setStatus(clean.length ? "" : "Здесь будут фотографии, видеокружки и другие общие файлы.");
    }
    load().catch(error => { if (active) setStatus(error instanceof Error ? error.message : "Не удалось загрузить галерею."); });
    const refreshOnVisible = () => { if (document.visibilityState === "visible") void load().catch(error => { if (active) setStatus(error instanceof Error ? error.message : "Не удалось обновить галерею."); }); };
    document.addEventListener("visibilitychange", refreshOnVisible);
    const channel = supabase.channel("react-gallery-" + spaceId)
      .on("postgres_changes", { event: "*", schema: "public", table: "messages", filter: "space_id=eq." + spaceId }, () => {
        void load().catch(error => { if (active) setStatus(error instanceof Error ? error.message : "Не удалось обновить галерею."); });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "moments", filter: "space_id=eq." + spaceId }, () => {
        void load().catch(error => { if (active) setStatus(error instanceof Error ? error.message : "Не удалось обновить галерею."); });
      })
      .subscribe();
    return () => { active = false; document.removeEventListener("visibilitychange", refreshOnVisible); void supabase.removeChannel(channel); };
  }, [spaceId]);
  return <section className="content-view">
    <header className="section-heading"><p className="eyebrow">ONLY US · ОБЩИЕ ВОСПОМИНАНИЯ</p><h2>Галерея</h2><p className="muted">Все фото и видео из вашей переписки и моментов.</p></header>
    {status && <p className="status-message">{status}</p>}
    <div className="gallery-grid">{items.map(item => <article className="gallery-item" key={item.id}>
      {item.kind === "image" && <a href={item.url} target="_blank" rel="noreferrer"><img src={item.url} alt={item.title} loading="lazy" /></a>}
      {item.kind === "video" && <video src={item.url} controls playsInline preload="metadata" />}
      {item.kind === "audio" && <div className="gallery-audio"><span>♫</span><audio src={item.url} controls preload="metadata" /></div>}
      <div><strong>{item.title}</strong><time>{item.date}</time></div>
    </article>)}</div>
  </section>;
}
