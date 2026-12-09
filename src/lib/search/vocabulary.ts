import { sql } from "drizzle-orm";
import { db } from "@/db";
import { posts } from "@/db/schema";

// 모든 글의 검색 토큰(Kiwi 가 저장 시점에 만든 것)을 모은 단어장. 비공개 글 토큰도 포함하지만
// 검색어를 토큰으로 바꾸는 데만 쓰고 화면에는 노출되지 않는다. 글 수가 적어 캐시하지 않는다.
export async function getSearchVocabulary(): Promise<Set<string>> {
  const result = await db.execute<{ token: string }>(
    sql`select distinct unnest(string_to_array(${posts.searchTokens}, ' ')) as token from ${posts} where ${posts.searchTokens} is not null`,
  );
  return new Set(result.rows.map((r) => r.token));
}
