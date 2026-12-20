import { useEffect, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
type Profile = { user_id: string; display_name: string; status: string; avatar_path: string | null; profile_background_path: string | null; glass_background_path: string | null; glass_opacity: number; glass_blur: number };
type Props = { spaceId: string; user: User };
type UploadKind = "avatar" | "background" | "glass";
const columns = "user_id,display_name,status,avatar_path,profile_background_path,glass_background_path,glass_opacity,glass_blur";

export default function ProfileView({ spaceId, user }: Props) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [statusText, setStatusText] = useState("");
  const [opacity, setOpacity] = useState(22);
  const [blur, setBlur] = useState(22);
  const [files, setFiles] = useState<Partial<Record<UploadKind, File>>>({});
  const [urls, setUrls] = useState<Partial<Record<UploadKind, string>>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Загружаем профиль…");
  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await supabase.from("space_profiles").select(columns).eq("space_id", spaceId).eq("user_id", user.id).maybeSingle();
      if (error) throw error;
      let row = data;
      if (!row) {
        const { data: created, error: createError } = await supabase.from("space_profiles").insert({ space_id: spaceId, user_id: user.id, display_name: "Я" }).select(columns).single();
        if (createError) throw createError; row = created;
      }
      if (!active) return;
      setProfile(row); setName(row.display_name); setStatusText(row.status); setOpacity(Math.round(Number(row.glass_opacity) * 100)); setBlur(row.glass_blur); setMessage("");
      const nextUrls: Partial<Record<UploadKind, string>> = {};
      const paths: Record<UploadKind, string | null> = { avatar: row.avatar_path, background: row.profile_background_path, glass: row.glass_background_path };
      for (const key of Object.keys(paths) as UploadKind[]) if (paths[key]) { const { data: signed } = await supabase.storage.from("only-us-media").createSignedUrl(paths[key]!, 3600); if (signed?.signedUrl) nextUrls[key] = signed.signedUrl; }
      if (active) setUrls(nextUrls);
    }
    load().catch(error => { if (active) setMessage(error instanceof Error ? error.message : "Не удалось загрузить профиль."); });
    return () => { active = false; };
  }, [spaceId, user.id]);
  function choose(kind: UploadKind, file: File | undefined) {
    if (!file) return;
    setFiles(prev => ({ ...prev, [kind]: file }));
    setUrls(prev => ({ ...prev, [kind]: URL.createObjectURL(file) }));
  }
  async function save(event: FormEvent) {
    event.preventDefault(); if (busy || !profile || !name.trim()) return;
    setBusy(true); setMessage("Сохраняем профиль…");
    try {
      const paths: Partial<Record<UploadKind, string>> = {};
      for (const kind of ["avatar", "background", "glass"] as UploadKind[]) {
        const file = files[kind]; if (!file) continue;
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = spaceId + "/" + user.id + "/profile-" + kind + "-" + crypto.randomUUID() + "-" + safeName;
        const { error } = await supabase.storage.from("only-us-media").upload(path, file, { upsert: false, contentType: file.type });
        if (error) throw error; paths[kind] = path;
      }
      const update = { display_name: name.trim(), status: statusText.trim(), glass_opacity: opacity / 100, glass_blur: blur, ...(paths.avatar ? { avatar_path: paths.avatar } : {}), ...(paths.background ? { profile_background_path: paths.background } : {}), ...(paths.glass ? { glass_background_path: paths.glass } : {}) };
      const { data, error } = await supabase.from("space_profiles").update(update).eq("space_id", spaceId).eq("user_id", user.id).select(columns).single();
      if (error) throw error; setProfile(data); setFiles({}); setMessage("Профиль сохранён.");
    } catch (error) { setMessage(error instanceof Error ? error.message : "Не удалось сохранить профиль."); }
    finally { setBusy(false); }
  }
  const fileControl = (kind: UploadKind, label: string, accept: string) => <label className="profile-file"><span>{label}</span><input type="file" accept={accept} onChange={e => choose(kind, e.target.files?.[0])} /><small>{files[kind]?.name || "Выбрать файл"}</small></label>;
  return <section className="content-view">
    <header className="section-heading"><p className="eyebrow">ONLY US · ТВОЯ ВСЕЛЕННАЯ</p><h2>Профиль</h2><p className="muted">Имя, оформление и стеклянные поверхности.</p></header>
    <form className="profile-form" onSubmit={save}>
      <div className="profile-preview" style={{ backgroundImage: urls.background ? "linear-gradient(180deg,transparent,#08090eaa),url(" + urls.background + ")" : undefined }}>
        <div className="profile-avatar-preview">{urls.avatar ? <img src={urls.avatar} alt="" /> : (name.trim().charAt(0).toUpperCase() || "Я")}</div>
        <div className="profile-glass-preview" style={{ backgroundImage: urls.glass ? "url(" + urls.glass + ")" : undefined, opacity: opacity / 100, backdropFilter: "blur(" + blur + "px)" }} />
        <div className="profile-preview-copy"><strong>{name || "Я"}</strong><span>{statusText || " "}</span></div>
      </div>
      <label className="field"><span>Имя</span><input value={name} onChange={e => setName(e.target.value)} maxLength={40} required /></label>
      <label className="field"><span>Статус</span><input value={statusText} onChange={e => setStatusText(e.target.value)} maxLength={80} placeholder="Как ты сегодня?" /></label>
      <div className="profile-files">{fileControl("avatar", "Аватар", "image/jpeg,image/png,image/webp")} {fileControl("background", "Фон профиля", "image/jpeg,image/png,image/webp")} {fileControl("glass", "Изображение за стеклом", "image/jpeg,image/png,image/webp")}</div>
      <label className="range-field"><span>Прозрачность стекла <b>{opacity}%</b></span><input type="range" min="8" max="65" value={opacity} onChange={e => setOpacity(Number(e.target.value))} /></label>
      <label className="range-field"><span>Размытие <b>{blur}px</b></span><input type="range" min="0" max="40" value={blur} onChange={e => setBlur(Number(e.target.value))} /></label>
      <button className="primary-button" disabled={busy || !profile || !name.trim()} type="submit">{busy ? "Сохраняем…" : "Сохранить профиль"}</button>
    </form>
    {message && <p className="status-message" role="status">{message}</p>}
  </section>;
}