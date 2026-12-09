import { config } from "dotenv";

// db 를 import 하기 전에 env 를 먼저 로드해야 한다 (seed-admin.ts 와 같은 이유).
config({ path: ".env.local" });

// 모든 글의 검색 토큰(posts.search_tokens)을 Kiwi 로 다시 만든다.
// 글 수가 적어 전량 재처리로 단순하게 두며, 여러 번 실행해도 결과가 같다.
async function main() {
  const { eq } = await import("drizzle-orm");
  const { db } = await import("../src/db");
  const { posts } = await import("../src/db/schema");
  const { searchTokensOrNull } = await import("../src/lib/search/tokenize");

  const rows = await db
    .select({ id: posts.id, title: posts.title, content: posts.content })
    .from(posts);

  let failed = 0;
  for (const [i, row] of rows.entries()) {
    const searchTokens = await searchTokensOrNull(`${row.title}\n${row.content}`);
    if (searchTokens === null) failed += 1;
    await db.update(posts).set({ searchTokens }).where(eq(posts.id, row.id));
    console.log(`${i + 1}/${rows.length} #${row.id} ${row.title}`);
  }

  console.log(`완료: ${rows.length}개 중 토큰화 실패(null) ${failed}개`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("백필 실패:", err);
    process.exit(1);
  });
