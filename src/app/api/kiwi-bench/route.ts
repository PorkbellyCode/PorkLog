// 임시: Vercel 에서 Kiwi 콜드 스타트를 재기 위한 측정 라우트. 머지 전에 삭제한다.
import { getKiwi } from "@/lib/search/kiwi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const bootAt = Date.now();
let requestCount = 0;

export async function GET() {
  requestCount += 1;
  const firstRequestOnInstance = requestCount === 1;

  const loadStart = performance.now();
  const kiwi = await getKiwi();
  const loadMs = Math.round(performance.now() - loadStart);

  const tokenizeStart = performance.now();
  const tokens = kiwi.tokenize("Next.js에서 캐싱을 설정하는 방법").map((t) => `${t.str}/${t.tag}`);
  const tokenizeMs = Math.round((performance.now() - tokenizeStart) * 10) / 10;

  return Response.json({
    firstRequestOnInstance,
    msSinceInstanceBoot: Date.now() - bootAt,
    loadMs,
    tokenizeMs,
    tokens,
    rssMB: Math.round(process.memoryUsage().rss / 1e6),
  });
}
