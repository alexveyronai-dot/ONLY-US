import { supabase } from "./supabase";

export type SpaceSummary = { space_id: string; invite_code: string; member_count: number };

export async function getMySpace(): Promise<SpaceSummary | null> {
  const { data, error } = await supabase.rpc("get_my_space_invite");
  if (error) throw error;
  return data?.[0] ?? null;
}
export async function createSpace(): Promise<void> {
  const { error } = await supabase.rpc("create_our_space");
  if (error) throw error;
}
export async function joinSpace(code: string): Promise<void> {
  const { error } = await supabase.rpc("join_our_space", { p_invite_code: code.trim().toUpperCase() });
  if (error) throw error;
}
