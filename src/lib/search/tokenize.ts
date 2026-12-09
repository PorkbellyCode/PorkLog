import { getKiwi } from "./kiwi";

// 검색에 쓰는 품사: 일반명사, 고유명사, 외국어(영문·코드 식별자), 한자, 어근.
const SEARCH_TAGS = new Set(["NNG", "NNP", "SL", "SH", "XR"]);

export function pickSearchTokens(tokens: { str: string; tag: string }[]): string[] {
  return tokens.filter((t) => SEARCH_TAGS.has(t.tag)).map((t) => t.str.toLowerCase());
}

// 펜스 코드 블록과 링크 URL 은 형태소 분석에 잡음이라 지운다(그 안의 문자열은 기존 ilike 가 담당).
// 인라인 코드는 useState 같은 식별자가 검색어로 쓰이므로 백틱만 지운다.
export function stripMarkdownForSearch(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\]\([^)]*\)/g, "]")
    .replace(/`/g, "");
}

export async function tokenizeForSearch(text: string): Promise<string[]> {
  const kiwi = await getKiwi();
  return pickSearchTokens(kiwi.tokenize(stripMarkdownForSearch(text)));
}

// 글 저장용. 토큰화가 실패해도 저장은 계속돼야 하므로 null 을 돌려주고, 백필 스크립트가 나중에 채운다.
export async function searchTokensOrNull(text: string): Promise<string | null> {
  try {
    return (await tokenizeForSearch(text)).join(" ");
  } catch (err) {
    console.error("검색 토큰 생성 실패:", err);
    return null;
  }
}
