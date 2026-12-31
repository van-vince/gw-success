import { supabaseClient } from "./supabase-client";

export type WeekRow = {
  id: string;
  week_number: string;
  start_date: string;
  end_date: string;
};

// Shared by every page that lists weeks, so they all use one cache entry.
export const fetchWeeks = async (): Promise<WeekRow[]> => {
  const { data, error } = await supabaseClient
    .from("weeks")
    .select("id, week_number, start_date, end_date")
    .order("start_date", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as WeekRow[];
};
