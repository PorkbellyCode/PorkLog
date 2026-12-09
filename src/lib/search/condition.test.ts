import { PgDialect } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import { buildSearchCondition } from "./condition";

const dialect = new PgDialect();
const render = (query: string, tokens: string[]) =>
  dialect.sqlToQuery(buildSearchCondition(query, tokens));

describe("buildSearchCondition", () => {
  it("토큰이 있으면 ilike 두 개에 형태소 토큰 조건을 OR 로 더한다", () => {
    const { sql, params } = render("캐싱을 설정", ["캐싱", "설정"]);
    expect(sql.match(/ilike/g)).toHaveLength(2);
    expect(sql).toContain("to_tsvector('simple', coalesce(");
    expect(sql).toContain("plainto_tsquery('simple',");
    expect(params).toContain("캐싱 설정");
    expect(params).toContain("%캐싱을 설정%");
  });

  it("토큰이 없으면 기존 ilike 조건만 쓴다", () => {
    const { sql } = render("!!!", []);
    expect(sql).not.toContain("tsvector");
    expect(sql.match(/ilike/g)).toHaveLength(2);
  });

  it("특수문자가 든 검색어는 SQL 텍스트가 아니라 파라미터로만 전달된다", () => {
    const { sql, params } = render("c++ & |", ["c++", "&", "|"]);
    expect(sql).not.toContain("c++");
    expect(params).toContain("c++ & |");
    expect(params).toContain("%c++ & |%");
  });
});
