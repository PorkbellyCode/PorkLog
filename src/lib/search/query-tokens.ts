// 검색어를 검색 토큰으로 바꾼다. 검색 경로에서는 Kiwi 를 로드하지 않고(콜드 스타트 6~8초),
// 글 저장 시 Kiwi 가 만든 토큰 전체를 단어장으로 삼아 맞춘다.
// 한국어는 조사·어미가 단어 뒤에 붙으므로, 단어가 그 토큰으로 시작하는 가장 긴 토큰을 고른다.
export function mapQueryToTokens(query: string, vocabulary: Iterable<string>): string[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const vocab = [...vocabulary];

  return words.map((word) => {
    let best: string | null = null;
    for (const token of vocab) {
      // 완전 일치는 길이와 상관없이, 앞부분 일치는 2글자 이상 토큰만 인정한다 ("자"가 "자유"에 걸리지 않게).
      // 남은 꼬리가 영문·숫자로 이어지면 다른 단어다 ("usememo"가 "use"로, "javascript"가 "java"로 바뀌지 않게).
      const matches =
        token === word ||
        (token.length >= 2 && word.startsWith(token) && !/^[a-z0-9]/.test(word.slice(token.length)));
      if (matches && (best === null || token.length > best.length)) best = token;
    }
    // 일치하는 토큰이 없으면 원형을 남겨, 모든 단어가 있어야 걸린다는 규칙(AND)을 유지한다.
    return best ?? word;
  });
}
