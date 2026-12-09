import { describe, expect, it } from "vitest";
import { mapQueryToTokens } from "./query-tokens";

const vocabulary = ["캐싱", "설정", "next.js", "자바", "자바스크립트", "자", "훅"];

describe("mapQueryToTokens", () => {
  it("조사·어미가 붙은 단어를 앞부분이 일치하는 토큰으로 바꾼다", () => {
    expect(mapQueryToTokens("캐싱을 설정하는", vocabulary)).toEqual(["캐싱", "설정"]);
  });

  it("대소문자를 무시한다", () => {
    expect(mapQueryToTokens("Next.js에서", vocabulary)).toEqual(["next.js"]);
  });

  it("여러 토큰이 일치하면 가장 긴 토큰을 고른다", () => {
    expect(mapQueryToTokens("자바스크립트를", vocabulary)).toEqual(["자바스크립트"]);
  });

  it("1글자 토큰은 앞부분 일치로 인정하지 않고 원형을 남긴다", () => {
    expect(mapQueryToTokens("자유", vocabulary)).toEqual(["자유"]);
  });

  it("완전히 같은 단어는 1글자 토큰도 인정한다", () => {
    expect(mapQueryToTokens("훅", vocabulary)).toEqual(["훅"]);
  });

  it("일치하는 토큰이 없는 단어는 소문자 원형으로 남긴다", () => {
    expect(mapQueryToTokens("없는단어 캐싱", vocabulary)).toEqual(["없는단어", "캐싱"]);
  });

  it("영문 단어는 뒤에 영문·숫자가 이어지면 앞부분 일치로 인정하지 않는다", () => {
    expect(mapQueryToTokens("useMemo", ["use", "usestate"])).toEqual(["usememo"]);
    expect(mapQueryToTokens("javascript", ["java"])).toEqual(["javascript"]);
    expect(mapQueryToTokens("react18", ["react"])).toEqual(["react18"]);
  });

  it("영문 토큰 뒤에 조사가 붙으면 앞부분 일치로 인정한다", () => {
    expect(mapQueryToTokens("React를", ["react"])).toEqual(["react"]);
  });

  it("공백뿐인 검색어는 빈 배열이다", () => {
    expect(mapQueryToTokens("  ", vocabulary)).toEqual([]);
  });

  it("단어장이 비어 있으면(백필 전) 원형을 그대로 쓴다", () => {
    expect(mapQueryToTokens("캐싱을", [])).toEqual(["캐싱을"]);
  });
});
