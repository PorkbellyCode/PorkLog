import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as kiwi from "./kiwi";
import { KIWI_MODEL_DIR } from "./kiwi";
import {
  pickSearchTokens,
  searchTokensOrNull,
  stripMarkdownForSearch,
  tokenizeForSearch,
} from "./tokenize";

describe("pickSearchTokens", () => {
  it("명사·외국어만 남기고 영문은 소문자로, 중복은 유지한다", () => {
    expect(
      pickSearchTokens([
        { str: "캐싱", tag: "NNP" },
        { str: "을", tag: "JKO" },
        { str: "Next.js", tag: "SL" },
        { str: "설정", tag: "NNG" },
        { str: "하", tag: "XSV" },
        { str: "설정", tag: "NNG" },
      ]),
    ).toEqual(["캐싱", "next.js", "설정", "설정"]);
  });

  it("한자(SH)와 어근(XR)도 남긴다", () => {
    expect(
      pickSearchTokens([
        { str: "漢字", tag: "SH" },
        { str: "깨끗", tag: "XR" },
        { str: "하", tag: "XSA" },
      ]),
    ).toEqual(["漢字", "깨끗"]);
  });
});

describe("stripMarkdownForSearch", () => {
  const md = "앞\n```ts\nconst x = 1\n```\n뒤 `useState` [링크](https://a.com/b)";
  const out = stripMarkdownForSearch(md);

  it("펜스 코드 블록과 링크 URL을 지운다", () => {
    expect(out).not.toContain("const x");
    expect(out).not.toContain("https://");
  });

  it("인라인 코드는 백틱만 지우고 내용은 남긴다", () => {
    expect(out).not.toContain("`");
    expect(out).toContain("useState");
  });

  it("일반 본문과 링크 텍스트는 남긴다", () => {
    expect(out).toContain("앞");
    expect(out).toContain("뒤");
    expect(out).toContain("링크");
  });
});

describe("searchTokensOrNull", () => {
  afterEach(() => vi.restoreAllMocks());

  it("Kiwi 로드에 실패하면 던지지 않고 null 을 돌려준다", async () => {
    vi.spyOn(kiwi, "getKiwi").mockRejectedValue(new Error("model missing"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(searchTokensOrNull("캐싱을 설정")).resolves.toBeNull();
  });
});

// 실제 Kiwi 모델로 돌리는 통합 테스트. 모델은 pnpm kiwi:model 로 받아야 있다.
const hasModel = existsSync(path.join(KIWI_MODEL_DIR, "cong.mdl"));

describe.skipIf(!hasModel)("tokenizeForSearch (Kiwi 모델 사용)", () => {
  it("조사·어미를 떼고 명사만 남긴다", async () => {
    expect(await tokenizeForSearch("캐싱을 설정하는")).toEqual(["캐싱", "설정"]);
  }, 30_000);

  it("코드 식별자와 한글이 섞인 문장을 단어별로 나눈다", async () => {
    const tokens = await tokenizeForSearch("useState 상태 관리");
    expect(tokens).toContain("usestate");
    expect(tokens).toContain("상태");
    expect(tokens).toContain("관리");
  }, 30_000);

  it("영문 대소문자가 달라도 같은 토큰이 된다", async () => {
    expect(await tokenizeForSearch("NEXT.JS")).toEqual(await tokenizeForSearch("Next.js"));
  }, 30_000);

  it("searchTokensOrNull 은 토큰을 공백으로 이어 붙인다", async () => {
    expect(await searchTokensOrNull("캐싱을 설정하는")).toBe("캐싱 설정");
  }, 30_000);
});
