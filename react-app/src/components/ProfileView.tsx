import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { uploadResumable } from "../lib/uploads";
type Profile = { user_id: string; display_name: string; status: string; avatar_path: string | null; profile_background_path: string | null; glass_background_path: string | null; glass_opacity: number; glass_blur: number };
type ProfileViewModel = Profile & { avatarUrl: string; backgroundUrl: string; glassUrl: string };
type Props = { spaceId: string; user: User };
type UploadKind = "avatar" | "background" | "glass";
const columns = "user_id,display_name,status,avatar_path,profile_background_path,glass_background_path,glass_opacity,glass_blur";

export default function ProfileView({ spaceId, user }: Props) {
  const [profile, setProfile] = useState<ProfileViewModel | null>(null);
  const [partner, setPartner] = useState<ProfileViewModel | null>(null);
  const [name, setName] = useState("");
  const [statusText, setStatusText] = useState("");
  const [opacity, setOpacity] = useState(22);
  const [blur, setBlur] = useState(22);
  const [files, setFiles] = useState<Partial<Record<UploadKind, File>>>({});
  const [urls, setUrls] = useState<Partial<Record<UploadKind, string>>>({});
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("Загружаем ваши профили…");
  const previewUrlsRef = useRef<Partial<Record<UploadKind, string>>>({});

  useEffect(() => () => {
    Object.values(previewUrlsRef.current).forEach(url => { if (url) URL.revokeObjectURL(url); });
  }, []);

  const resolveProfile = useCallback(async (row: Profile): Promise<ProfileViewModel> => {
    const signed = async (path: string | null) => {
      if (!path) return "";
      const { data } = await supabase.storage.from("only-us-media").createSignedUrl(path, 3600);
      return data?.signedUrl ?? "";
    };
    const [avatarUrl, backgroundUrl, glassUrl] = await Promise.all([
      signed(row.avatar_path), signed(row.profile_background_path), signed(row.glass_background_path)
    ]);
    return { ...row, avatarUrl, backgroundUrl, glassUrl };
  }, []);

  const load = useCallback(async () => {
    let { data, error } = await supabase.from("space_profiles").select(columns).eq("space_id", spaceId);
    if (error) throw error;
    let rows = (data ?? []) as Profile[];
    if (!rows.some(row => row.user_id === user.id)) {
      const { data: created, error: createError } = await supabase.from("space_profiles")
        .upsert({ space_id: spaceId, user_id: user.id, display_name: "Я" }, { onConflict: "user_id" })
        .select(columns).single();
      if (createError) throw createError;
      rows = [...rows, created as Profile];
    }
    const resolved = await Promise.all(rows.map(resolveProfile));
    setProfile(resolved.find(row => row.user_id === user.id) ?? null);
    setPartner(resolved.find(row => row.user_id !== user.id) ?? null);
    const own = resolved.find(row => row.user_id === user.id);
    if (own) {
      setName(own.display_name); setStatusText(own.status);
      setOpacity(Math.round(Number(own.glass_opacity) * 100)); setBlur(own.glass_blur);
    }
    setMessage(resolved.length < 2 ? "Профиль второго участника появится после его подключения." : "");
  }, [spaceId, user.id, resolveProfile]);

  useEffect(() => {
    let active = true;
    load().catch(error => { if (active) setMessage(error instanceof Error ? error.message : "Не удалось загрузить профили."); });
    const refreshOnVisible = () => { if (document.visibilityState === "visible") void load().catch(error => { if (active) setMessage(error instanceof Error ? error.message : "Не удалось обновить профили."); }); };
    document.addEventListener("visibilitychange", refreshOnVisible);
    const channel = supabase.channel("react-profiles-" + spaceId)
      .on("postgres_changes", { event: "*", schema: "public", table: "space_profiles", filter: "space_id=eq." + spaceId }, () => {
        if (active) void load().catch(error => setMessage(error instanceof Error ? error.message : "Не удалось обновить профили."));
      }).subscribe();
    return () => { active = false; document.removeEventListener("visibilitychange", refreshOnVisible); void supabase.removeChannel(channel); };
  }, [load, spaceId]);

  function choose(kind: UploadKind, file: File | undefined) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp", "image/gif"].includes(file.type) || file.size > 15 * 1024 * 1024) {
      setMessage("Выбери JPG, PNG, WEBP или GIF размером до 15 МБ."); return;
    }
    const previousUrl = previewUrlsRef.current[kind];
    if (previousUrl) URL.revokeObjectURL(previousUrl);
    const previewUrl = URL.createObjectURL(file);
    previewUrlsRef.current[kind] = previewUrl;
    setFiles(prev => ({ ...prev, [kind]: file }));
    setUrls(prev => ({ ...prev, [kind]: previewUrl }));
  }

  async function save(event: FormEvent) {
    event.preventDefault(); if (busy || !profile || !name.trim()) return;
    setBusy(true); setMessage("Сохраняем профиль и фотографии…");
    const uploaded: string[] = [];
    try {
      const paths: Partial<Record<UploadKind, string>> = {};
      for (const kind of ["avatar", "background", "glass"] as UploadKind[]) {
        const file = files[kind]; if (!file) continue;
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const path = spaceId + "/" + user.id + "/profiles/" + kind + "-" + crypto.randomUUID() + "-" + safeName;
        await uploadResumable(file, path);
        uploaded.push(path); paths[kind] = path;
      }
      const payload = {
        space_id: spaceId, user_id: user.id, display_name: name.trim(), status: statusText.trim(),
        glass_opacity: opacity / 100, glass_blur: blur, updated_at: new Date().toISOString(),
        ...(paths.avatar ? { avatar_path: paths.avatar } : {}),
        ...(paths.background ? { profile_background_path: paths.background } : {}),
        ...(paths.glass ? { glass_background_path: paths.glass } : {})
      };
      const { error } = await supabase.from("space_profiles").upsert(payload, { onConflict: "user_id" });
      if (error) throw error;
      setFiles({}); setUrls({});
      Object.values(previewUrlsRef.current).forEach(url => { if (url) URL.revokeObjectURL(url); });
      previewUrlsRef.current = {};
      await load(); setMessage("Профиль сохранён. Второй участник увидит изменения.");
    } catch (error) {
      if (uploaded.length) await supabase.storage.from("only-us-media").remove(uploaded);
      setMessage(error instanceof Error ? error.message : "Не удалось сохранить профиль.");
    } finally { setBusy(false); }
  }

  const fileControl = (kind: UploadKind, label: string) => <label className="profile-file"><span>{label}</span><input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={e => choose(kind, e.target.files?.[0])} /><small>{files[kind]?.name || "Выбрать файл"}</small></label>;
  const card = (row: ProfileViewModel, own: boolean) => {
    const avatarUrl = own ? urls.avatar || row.avatarUrl : row.avatarUrl;
    const backgroundUrl = own ? urls.background || row.backgroundUrl : row.backgroundUrl;
    const glassUrl = own ? urls.glass || row.glassUrl : row.glassUrl;
    const displayName = own ? name || row.display_name : row.display_name;
    const displayStatus = own ? statusText : row.status;
    const glassOpacity = own ? opacity / 100 : Number(row.glass_opacity);
    const glassBlur = own ? blur : row.glass_blur;
    return <article className={"universe-card " + (own ? "own" : "partner")}>
      <div className="universe-cover" style={{ backgroundImage: backgroundUrl ? "linear-gradient(180deg,transparent,#08090eaa),url(" + backgroundUrl + ")" : undefined }}>
        <div className="universe-avatar">{avatarUrl ? <img src={avatarUrl} alt="" /> : displayName.trim().charAt(0).toUpperCase()}</div>
        <div className="universe-glass" style={{ backgroundImage: glassUrl ? "url(" + glassUrl + ")" : undefined, opacity: glassOpacity, backdropFilter: "blur(" + glassBlur + "px)" }} />
        <div className="universe-copy"><strong>{displayName}</strong><span>{displayStatus || (own ? "Твоя вселенная" : "Её вселенная")}</span></div>
      </div>
      <p className="universe-label">{own ? "ТВОЙ ПРОФИЛЬ" : "ПРОФИЛЬ ВТОРОГО УЧАСТНИКА"}</p>
    </article>;
  };

  return <section className="content-view">
    <header className="section-heading"><p className="eyebrow">ONLY US · ДВЕ ВСЕЛЕННЫЕ</p><h2>Профили</h2><p className="muted">У каждого своё оформление, фон и стеклянные поверхности.</p></header>
    <div className="universes-grid">{profile && card(profile, true)}{partner && card(partner, false)}</div>
    {profile && <form className="profile-form" onSubmit={save}>
      <h3>Настроить свою вселенную</h3>
      <label className="field"><span>Имя</span><input value={name} onChange={e => setName(e.target.value)} maxLength={40} required /></label>
      <label className="field"><span>Статус</span><input value={statusText} onChange={e => setStatusText(e.target.value)} maxLength={80} placeholder="Как ты сегодня?" /></label>
      <div className="profile-files">{fileControl("avatar", "Аватар")}{fileControl("background", "Фон профиля")}{fileControl("glass", "Изображение за стеклом")}</div>
      <label className="range-field"><span>Прозрачность стекла <b>{opacity}%</b></span><input type="range" min="8" max="65" value={opacity} onChange={e => setOpacity(Number(e.target.value))} /></label>
      <label className="range-field"><span>Размытие <b>{blur}px</b></span><input type="range" min="0" max="40" value={blur} onChange={e => setBlur(Number(e.target.value))} /></label>
      <button className="primary-button" disabled={busy || !name.trim()} type="submit">{busy ? "Сохраняем…" : "Сохранить профиль"}</button>
    </form>}
    {message && <p className="status-message" role="status">{message}</p>}
  </section>;
}
