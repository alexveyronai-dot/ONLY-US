import { supabase } from "./supabase";

export type SpaceSummary = { space_id: string; invite_code: string; member_count: number };

export async function getMySpace(): Promise<SpaceSummary | null> {
  const { data, error } = await supabase.rpc("get_my_space_invite");
  if (error) throw error;
  const rpcSpace = data?.[0];
  if (rpcSpace) return rpcSpace;

  const { data: userResult, error: userError } = await supabase.auth.getUser();
  if (userError) throw userError;
  const user = userResult.user;
  if (!user) return null;

  const { data: membership, error: membershipError } = await supabase
    .from("space_members").select("space_id").eq("user_id", user.id).maybeSingle();
  if (membershipError) throw membershipError;
  if (!membership?.space_id) return null;

  const [spaceResult, membersResult] = await Promise.all([
    supabase.from("spaces").select("invite_code").eq("id", membership.space_id).single(),
    supabase.from("space_members").select("user_id", { count: "exact", head: true }).eq("space_id", membership.space_id)
  ]);
  if (spaceResult.error) throw spaceResult.error;
  if (membersResult.error) throw membersResult.error;
  return { space_id: membership.space_id, invite_code: spaceResult.data.invite_code, member_count: membersResult.count ?? 1 };
}

export async function createSpace(): Promise<void> {
  const { error } = await supabase.rpc("create_our_space");
  if (error) throw error;
}
export async function joinSpace(code: string): Promise<void> {
  const { error } = await supabase.rpc("join_our_space", { p_invite_code: code.trim().toUpperCase() });
  if (error) throw error;
}
