import { query } from "@/lib/db";

/** Users who are marked away today. */
export async function awayUserIds(ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  const rows = await query<{ userId: string }>(
    `SELECT DISTINCT user_id FROM doa_absences WHERE user_id = ANY($1::uuid[]) AND current_date BETWEEN from_date AND to_date`,
    [ids]
  );
  return rows.map((r) => r.userId);
}
