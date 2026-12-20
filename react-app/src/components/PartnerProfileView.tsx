import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";

type Props = { spaceId: string; user: User };
type PartnerProfile = {
  display_name: string;
  status: string;
  avatar_path: string | null;
  profile_background_path: string | null;
  glass_background_path: string | null;
  glass_opacity: number;
  glass_blur: number;
};

export default function PartnerProfileView({ spaceId, user }: Props) {
  const [profile, setProfile] = useState<PartnerProfile | null>(null);
  const [avatar, setAvatar] = useState("");
  const [background, setBackground] = useState("");
  const [glass, setGlass] = useState("");
  const [status, setStatus] = useState("Открываем профиль…");

  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await supabase.from("space_profiles")
        .select("display_name,status,avatar_path,profile_background_path,glass_background_path,glass_opacity,glass_blur")
        .eq("space_id", spaceId).neq("user_id", user.id).maybeSingle();
      if (error) throw error;
      if (!data) { if (active) { setProfile(null); setStatus("Профиль появится, когда второй участник подключится."); } return; }
      const signed = async (path: string | null) => {
        if (!path) return "";
        const { data: result } = await supabase.storage.from("only-us-media").createSignedUrl(path, 3600);
        return result?.signedUrl ?? "";
      };
      const [avatarUrl, backgroundUrl, glassUrl] = await Promise.all([
        signed(data.avatar_path), signed(data.profile_background_path), signed(data.glass_background_path)
      ]);
      if (!active) return;
      setProfile(data);
      setAvatar(avatarUrl);
      setBackground(backgroundUrl);
      setGlass(glassUrl);
      setStatus("");
    }
    void load().catch(error => { if (active) setStatus(error instanceof Error ? error.message : "Не удалось загрузить профиль."); });
    return () => { active = false; };
  }, [spaceId, user.id]);

  return <section className="content-view partner-profile-space">
    {profile ? <article className="partner-profile-card" style={{ backgroundImage: background ? "linear-gradient(180deg,rgba(4,7,11,.05),rgba(4,7,11,.8)),url(" + background + ")" : undefined }}>
      <div className="partner-profile-glass" style={{ backgroundImage: glass ? "url(" + glass + ")" : undefined, opacity: Number(profile.glass_opacity), backdropFilter: "blur(" + profile.glass_blur + "px)" }} />
      <div className="partner-profile-avatar">{avatar ? <img src={avatar} alt="" /> : profile.display_name.trim().charAt(0).toUpperCase()}</div>
      <div className="partner-profile-copy"><p className="eyebrow">ONLY US · ПРОФИЛЬ СОБЕСЕДНИКА</p><h2>{profile.display_name}</h2><p>{profile.status || "Личное пространство"}</p></div>
    </article> : <p className="status-message">{status}</p>}
  </section>;
}
