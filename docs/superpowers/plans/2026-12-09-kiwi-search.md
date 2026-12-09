# Kiwi 형태소 분석 검색 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 글 저장 시 Kiwi로 뽑은 명사 토큰을 `posts.search_tokens`에 저장하고, 검색어도 Kiwi로 분석해 기존 `ilike`와 OR로 묶어 조사·어미·어순에 강한 검색을 만든다.

**Architecture:** `src/lib/search/`에 Kiwi 로더(지연 싱글턴)와 토큰화 함수를 둔다. 저장 경로 3곳은 토큰 문자열을 함께 저장하고, 홈 검색은 `to_tsvector('simple', search_tokens) @@ plainto_tsquery('simple', ...)` 조건을 추가한다. 모델 파일은 빌드 때 GitHub 릴리스에서 받아 함수 번들에 포함한다.

**Tech Stack:** Next.js 16 App Router, TypeScript, Drizzle ORM 0.45, Neon Postgres, kiwi-nlp 0.25.0(WASM), vitest 4, pnpm

**Spec:** `docs/superpowers/specs/2026-12-09-kiwi-search-design.md`

## Global Constraints

- `kiwi-nlp` 버전 고정 `0.25.0`, 모델은 같은 버전 릴리스의 `kiwi_model_v0.25.0_base.tgz`, `modelType: 'cong'`
- 모델 위치 `kiwi-model/` (저장소 루트, `.gitignore` 대상)
- 남기는 품사: `NNG`, `NNP`, `SL`, `SH`, `XR`. 영문은 소문자. 중복 유지
- 펜스 코드 블록과 링크 URL은 토큰화 전에 제거, 인라인 코드는 백틱만 제거
- 토큰화 실패는 저장도 검색도 막지 않는다 (저장 → `search_tokens = null`, 검색 → `ilike`만)
- 정렬·페이지네이션·카테고리/태그/비공개 필터는 변경 금지
- Kiwi는 저장할 때(글 작성·수정, 테크뉴스 크론, 백필)만 로드한다. 검색 경로에서는 로드하지 않는다 (측정 결과로 변경, spec §5.0)
- DB 스키마 반영(`pnpm db:push`)과 백필 실행은 형준이 로컬에서 한다
- 파일명 kebab-case, 기존 코드 스타일 유지, 변경 라인은 모두 이 기능에 연결돼야 함

## Review Focus

1. 조사나 기호만 있는 검색어("을", "!!!") → 토큰 0개 → 토큰 조건 없이 `ilike`만, SQL 에러 없음 (Task 5)
2. tsquery 특수문자가 든 검색어("c++ & |", "it's") → 에러 없이 검색됨 (Task 5, `plainto_tsquery` 사용)
3. 백필 전 `search_tokens`가 null인 글 → `ilike`로 여전히 걸리고 쿼리 에러 없음 (Task 5, `coalesce`)
4. 단어장이 비어 있을 때(백필 전) → 검색어 단어가 원형 그대로 쓰이고 `ilike` 결과 표시, 에러 없음 (Task 5)
5. 대소문자·코드 혼합 검색어 "useState 상태 관리", "NEXT.JS" → 본문에 인라인 `useState`가 있는 글, `Next.js`가 있는 글이 걸림 (Task 3 통합 테스트)

---

### Task 1: 모델 다운로드와 Kiwi 로더

**Files:**
- Create: `scripts/download-kiwi-model.mjs`
- Create: `src/lib/search/kiwi.ts`
- Test: `src/lib/search/kiwi.test.ts`
- Modify: `package.json` (dependency `kiwi-nlp@0.25.0`, scripts `kiwi:model`, `prebuild`), `.gitignore` (`/kiwi-model/`)

**Interfaces:**
- Produces: `getKiwi(): Promise<Kiwi>` (kiwi-nlp의 `Kiwi` 타입), `KIWI_MODEL_DIR: string` (= `path.join(process.cwd(), "kiwi-model")`)

- [ ] **Step 1:** `pnpm add kiwi-nlp@0.25.0` (exact 버전)
- [ ] **Step 2:** `scripts/download-kiwi-model.mjs` 작성 — `node_modules/kiwi-nlp/package.json`의 version을 읽어 `https://github.com/bab2min/Kiwi/releases/download/v{version}/kiwi_model_v{version}_base.tgz`를 받고, 시스템 `tar`로 풀어 `models/cong/base/*`를 `kiwi-model/`에 평탄하게 둔다. `kiwi-model/cong.mdl`이 이미 있으면 아무것도 안 함. `package.json`에 `"kiwi:model": "node scripts/download-kiwi-model.mjs"`, `"prebuild": "pnpm kiwi:model"`
- [ ] **Step 3:** 실행 확인 — `pnpm kiwi:model` 두 번. 기대: 첫 번째는 10개 파일 생성, 두 번째는 즉시 종료
- [ ] **Step 4: 실패하는 테스트 작성** — `kiwi.test.ts`, `describe.skipIf(!existsSync(path.join(KIWI_MODEL_DIR, "cong.mdl")))`
  - `it("캐싱을 → 캐싱/NNP 와 조사로 분석한다")`: `(await getKiwi()).tokenize("캐싱을 설정")`의 `str`에 `"캐싱"`, `"설정"` 포함
  - `it("두 번 호출하면 같은 인스턴스")`: `expect(await getKiwi()).toBe(await getKiwi())`
- [ ] **Step 5:** `pnpm vitest run src/lib/search/kiwi.test.ts` → FAIL (모듈 없음)
- [ ] **Step 6: `getKiwi` 구현** — 모듈 레벨 `let kiwiPromise: Promise<Kiwi> | null`. 첫 호출 때 `KiwiBuilder.create(<node_modules/kiwi-nlp/dist/kiwi-wasm.wasm 절대경로>)`, `KIWI_MODEL_DIR`의 파일을 전부 `fs.readFile` → `Uint8Array`로 `modelFiles`에 담아 `build({ modelFiles, modelType: "cong" })`. 로드 실패 시 `kiwiPromise = null`로 되돌려 다음 호출에서 재시도 가능하게
- [ ] **Step 7:** 같은 테스트 → PASS. `pnpm typecheck` 통과
- [ ] **Step 8: Commit** — `feat(search): Kiwi 모델 다운로드와 지연 로더 추가`

### Task 2: Vercel 측정 (게이트)

**Files:**
- Create: `src/app/api/kiwi-bench/route.ts` (임시, Task 6에서 삭제)
- Modify: `next.config.ts` (`outputFileTracingIncludes`)

**Interfaces:**
- Consumes: `getKiwi()` (Task 1)

- [ ] **Step 1:** `route.ts`에 `GET` 작성 — `export const runtime = "nodejs"`, `dynamic = "force-dynamic"`. 모듈 레벨 `const bootAt = Date.now()`와 호출 횟수 카운터. 응답 JSON: `{ firstRequestOnInstance, msSinceInstanceBoot, loadMs, tokenizeMs, tokens, rssMB }` (`loadMs`는 `getKiwi()` 대기 시간, 문장은 `"Next.js에서 캐싱을 설정하는 방법"`)
- [ ] **Step 2:** `next.config.ts`에 `outputFileTracingIncludes` 추가 — 키 `"/api/kiwi-bench"`, `"/"`, `"/api/cron/tech-digest"`, 관리자 글 작성·수정 페이지 경로(빌드 출력 보고 확정), 값 `["./kiwi-model/**", "./node_modules/kiwi-nlp/dist/kiwi-wasm.wasm"]`
- [ ] **Step 3:** `pnpm build` 성공. 기대: 빌드 출력에 250MB 초과 경고 없음
- [ ] **Step 4:** 로컬 확인 — `pnpm start` 후 `curl localhost:3000/api/kiwi-bench` → `tokens`에 `캐싱` 포함, `firstRequestOnInstance: true`
- [ ] **Step 5: Commit 후 `feat/kiwi-search` 푸시** — `chore(search): Kiwi 콜드 스타트 측정 라우트 (임시)`
- [ ] **Step 6: 게이트** — 형준이 프리뷰 URL에서 15분 이상 간격으로 3회 이상 호출해 결과를 공유. 형준에게 `loadMs`·전체 응답 시간·`rssMB`를 표로 보고하고 **A 진행 여부 결정을 받을 때까지 멈춤**. 메모리·번들 한도 초과면 중단하고 재논의

### Task 3: 토큰화

**Files:**
- Create: `src/lib/search/tokenize.ts`
- Test: `src/lib/search/tokenize.test.ts`

**Interfaces:**
- Consumes: `getKiwi()` (Task 1)
- Produces:
  - `pickSearchTokens(tokens: { str: string; tag: string }[]): string[]`
  - `stripMarkdownForSearch(markdown: string): string`
  - `tokenizeForSearch(text: string): Promise<string[]>`
  - `searchTokensOrNull(text: string): Promise<string | null>` — 토큰을 공백으로 이은 문자열, 실패 시 `console.error` 후 `null`

- [ ] **Step 1: 실패하는 테스트 작성** (모델 불필요)
  - `pickSearchTokens`: `[{str:"캐싱",tag:"NNP"},{str:"을",tag:"JKO"},{str:"Next.js",tag:"SL"},{str:"설정",tag:"NNG"},{str:"하",tag:"XSV"},{str:"설정",tag:"NNG"}]` → `["캐싱","next.js","설정","설정"]`
  - `stripMarkdownForSearch`: `` "앞\n```ts\nconst x = 1\n```\n뒤 `useState` [링크](https://a.com/b)" `` 결과에 `"const x"`·`"https://"`·백틱이 없고 `"useState"`·`"링크"`·`"앞"`·`"뒤"`는 있음
  - `searchTokensOrNull`: `vi.mock("./kiwi")`로 `getKiwi`가 reject → `null` 반환
- [ ] **Step 2: 실패하는 통합 테스트 작성** (모델 있을 때만, Review Focus 5)
  - `tokenizeForSearch("캐싱을 설정하는")` → `["캐싱","설정"]`
  - `tokenizeForSearch("useState 상태 관리")`에 `"usestate"`, `"상태"`, `"관리"` 포함
  - `tokenizeForSearch("NEXT.JS")` 결과와 `tokenizeForSearch("Next.js")` 결과가 같음
  - `tokenizeForSearch("을")` → `[]`
- [ ] **Step 3:** `pnpm vitest run src/lib/search/tokenize.test.ts` → FAIL
- [ ] **Step 4: 구현** — `tokenizeForSearch`는 `stripMarkdownForSearch` → `(await getKiwi()).tokenize` → `pickSearchTokens`
- [ ] **Step 5:** 같은 테스트 → PASS. 통합 테스트에서 품사 기대가 실제 Kiwi 결과와 다르면 테스트를 고치기 전에 형준에게 보고
- [ ] **Step 6: Commit** — `feat(search): 검색용 형태소 토큰화 추가`

### Task 4: 스키마와 저장 경로, 백필

**Files:**
- Modify: `src/db/schema.ts` (`posts`에 `searchTokens: text('search_tokens')`)
- Modify: `src/lib/post-actions.ts` (`createPost` insert, `updatePost` update)
- Modify: `src/lib/tech-digest/create-digest-post.ts` (insert)
- Create: `scripts/backfill-search-tokens.ts`
- Modify: `package.json` (`"search:backfill": "tsx scripts/backfill-search-tokens.ts"`)

**Interfaces:**
- Consumes: `searchTokensOrNull(text)` (Task 3)

- [ ] **Step 1:** 스키마 컬럼 추가 (nullable, 기존 컬럼들처럼 주석 한 줄: Kiwi 토큰, 공백 구분, null이면 미처리)
- [ ] **Step 2:** 세 저장 경로에서 `searchTokens: await searchTokensOrNull(`${title}\n${content}`)`를 values/set에 추가. 다른 줄은 건드리지 않음
- [ ] **Step 3:** 백필 스크립트 — `seed-admin.ts`와 같은 패턴(`.env.local` 먼저 로드, 이후 동적 import). 전체 글 `id, title, content` 조회 → 글마다 `searchTokensOrNull` → update. 진행 상황 `n/total` 출력, 끝에 null로 남은 개수 출력
- [ ] **Step 4:** `pnpm typecheck && pnpm test && pnpm lint` 통과
- [ ] **Step 5: Commit** — `feat(search): 글 저장 시 검색 토큰 저장, 백필 스크립트 추가`
- [ ] **Step 6: 형준 작업 요청** — 로컬에서 `pnpm kiwi:model && pnpm db:push && pnpm search:backfill` 실행 후 마지막 출력 공유

### Task 5: 검색 쿼리 (단어장 매칭)

**Files:**
- Create: `src/lib/search/query-tokens.ts`, `src/lib/search/condition.ts`
- Test: `src/lib/search/query-tokens.test.ts`, `src/lib/search/condition.test.ts`
- Modify: `src/app/page.tsx:199-203` (검색 조건 한 줄), 같은 함수 상단에서 단어장 조회와 검색어 변환

**Interfaces:**
- Consumes: `posts.searchTokens` (Task 4)
- Produces:
  - `mapQueryToTokens(query: string, vocabulary: Iterable<string>): string[]` — 순수 함수, spec §5.6 규칙
  - `getSearchVocabulary(): Promise<Set<string>>` — `select distinct unnest(string_to_array(search_tokens, ' '))` (null 제외)
  - `buildSearchCondition(query: string, queryTokens: string[]): SQL`

- [ ] **Step 1: 실패하는 테스트 작성** — `mapQueryToTokens`, 단어장 `["캐싱","설정","next.js","자바","자바스크립트","자","훅"]`
  - `"캐싱을 설정하는"` → `["캐싱","설정"]`
  - `"Next.js에서"` → `["next.js"]` (대소문자)
  - `"자바스크립트를"` → `["자바스크립트"]` (가장 긴 토큰)
  - `"자유"` → `["자유"]` (1글자 토큰 "자"는 앞부분 일치로 인정 안 함, 원형 유지)
  - `"훅"` → `["훅"]` (완전 일치는 1글자도 인정)
  - `"없는단어 캐싱"` → `["없는단어","캐싱"]` (일치 없음 → 원형)
  - `"  "` → `[]`, 단어장 비어 있음 + `"캐싱을"` → `["캐싱을"]` (Review Focus 4)
- [ ] **Step 2:** `pnpm vitest run src/lib/search/query-tokens.test.ts` → FAIL
- [ ] **Step 3:** `mapQueryToTokens` 구현 → 같은 테스트 PASS
- [ ] **Step 4: 실패하는 테스트 작성** — `buildSearchCondition`, drizzle `PgDialect().sqlToQuery(...)`로 SQL 문자열과 params 확인
  - 토큰 `["캐싱","설정"]` → SQL에 `ilike` 2개와 `to_tsvector('simple', coalesce(` 및 `plainto_tsquery('simple',` 포함, params에 `"캐싱 설정"`과 `"%캐싱을 설정%"` 포함 (Review Focus 3)
  - 토큰 `[]` → SQL에 `tsvector` 없음, `ilike`만 (Review Focus 1)
  - 검색어 `"c++ & |"`, 토큰 `["c++","&","|"]` → 검색어는 params로만 전달되고 SQL 텍스트에 직접 들어가지 않음 (Review Focus 2)
- [ ] **Step 5:** `pnpm vitest run src/lib/search/condition.test.ts` → FAIL
- [ ] **Step 6:** `buildSearchCondition` 구현 — 기존 `or(ilike(title), ilike(content))`에 토큰이 있을 때만 `sql\`to_tsvector('simple', coalesce(${posts.searchTokens}, '')) @@ plainto_tsquery('simple', ${queryTokens.join(" ")})\``를 OR로 추가 → PASS
- [ ] **Step 7: `page.tsx` 연결** — `isSearching`일 때만 `getSearchVocabulary()` → `mapQueryToTokens` → 201행을 `buildSearchCondition(query, queryTokens)`로 교체. `page.tsx`가 `src/lib/search/kiwi.ts`를 import하지 않는지 빌드 결과(`.next/server/app/page.js.nft.json`에 `kiwi-model` 없음)로 확인
- [ ] **Step 8:** `pnpm typecheck && pnpm test && pnpm lint` 통과, 더미 env로 `pnpm build` 성공
- [ ] **Step 9: Commit** — `feat(search): Kiwi 단어장 매칭을 검색에 추가`
- [ ] **Step 10: 확인** (백필된 DB 필요, 형준 환경 또는 배포) — "캐싱을", "설정하는", "useState 상태 관리", "을", "c++ & |" 검색 시 에러 없음, 기존 단어 검색 결과가 줄지 않음

### Task 6: 정리, 독립 리뷰, PR

**Files:**
- Delete: `src/app/api/kiwi-bench/route.ts`

- [ ] **Step 1:** (측정 직후 이미 삭제됨 — 남은 흔적 없는지 확인)
- [ ] **Step 2:** `pnpm typecheck && pnpm test && pnpm lint && pnpm build` 전부 통과
- [ ] **Step 3:** 작업 과정을 보지 않은 리뷰 에이전트에게 spec, 이 plan, `git diff main...feat/kiwi-search`만 주고 리뷰. 지적 사항은 superpowers:receiving-code-review로 검증 후 반영
- [ ] **Step 4:** 푸시, PR 생성 (본문에 측정 결과 표, 형준이 실행할 명령 `pnpm db:push` / `pnpm search:backfill` 명시)
- [ ] **Step 5:** 발견만 하고 고치지 않은 것 보고: `ilike`의 `%`/`_` 미이스케이프
