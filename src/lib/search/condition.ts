import { ilike, or, sql, type SQL } from "drizzle-orm";
import { posts } from "@/db/schema";

// 제목 또는 본문에 검색어가 그대로 있는 글(기존 ilike)과, 검색어 토큰이 모두 들어 있는 글을 함께 찾는다.
// 'simple' 설정이라 Postgres 가 토큰을 더 가공하지 않고 Kiwi 토큰을 그대로 비교하며,
// plainto_tsquery 가 토큰 사이를 AND 로 묶고 특수문자를 처리한다.
export function buildSearchCondition(query: string, queryTokens: string[]): SQL {
  const conditions: SQL[] = [ilike(posts.title, `%${query}%`), ilike(posts.content, `%${query}%`)];

  if (queryTokens.length > 0) {
    conditions.push(
      sql`to_tsvector('simple', coalesce(${posts.searchTokens}, '')) @@ plainto_tsquery('simple', ${queryTokens.join(" ")})`,
    );
  }

  return or(...conditions)!;
}
