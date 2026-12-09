# Kiwi 형태소 분석 기반 검색 개선 — 설계

- 작성일: 2026-12-09
- 상태: 승인 대기

## 1. 왜 하는가

현재 검색(`src/app/page.tsx` 201행)은 제목·본문에 대한 `ilike '%검색어%'` 한 줄이다. 검색어 전체를 한 덩어리 문자열로 찾기 때문에 한국어에서 특히 약하다.

- "캐싱을 설정" → 본문에 "캐싱 설정"만 있으면 안 걸린다 (조사·어미 차이)
- "Next.js 캐시" → 두 단어가 붙어서 나오는 글만 걸린다

Postgres 전문검색(`tsvector`)은 Neon에 한국어 분석기가 없어서 그대로는 못 쓴다. 형준이 원하는 것은 **한국어 형태소 분석기(Kiwi)로 문서와 검색어를 제대로 쪼개서** 이 문제를 푸는 것이다. Python(kiwipiepy) 대신 Kiwi의 공식 JS/WASM 바인딩 `kiwi-nlp`를 써서 별도 서버 없이 Next.js 안에서 처리한다.

## 2. 목표 / 비목표 / 반목표

**목표**
- 조사·어미가 달라도 같은 단어로 검색된다 ("캐싱을" ↔ "캐싱")
- 여러 단어 검색어는 단어별로 매칭된다 (모든 단어가 글 어딘가에 있으면 걸림)
- 기존 `ilike` 매칭 결과는 하나도 빠지지 않는다

**비목표 (이번 범위 밖)**
- 관련도 순 정렬 — 정렬은 지금처럼 발행일 최신순 유지 (§7 열린 질문 참고)
- 임베딩(의미) 검색 — 8월 설계는 별개 작업으로 남겨둠
- 오타 교정, 자동완성, 검색어 하이라이트
- `ilike`의 `%`/`_` 미이스케이프 버그 수정 (발견만 기록, 별도 작업)

**반목표 (동작은 해도 이러면 실패)**
- 검색하지 않는 홈 방문까지 느려짐 → Kiwi는 검색어가 있을 때만 로드한다
- Kiwi 문제로 글 저장(관리자 작성·수정, 테크뉴스 크론)이 실패함 → 토큰화 실패는 저장을 막지 않는다
- 기존에 잡히던 정확한 문자열 검색(`useState` 등)이 안 잡힘

## 3. 제약

- 실행 환경: Vercel 서버리스(Node 런타임), Hobby 플랜 기준 함수 메모리 최대 2GB, 함수 번들 최대 250MB(비압축)
- `kiwi-nlp` 0.25.0 실측(이 작업 환경, Node):
  - 모델 파일은 npm 패키지에 없음. GitHub 릴리스 `kiwi_model_v0.25.0_base.tgz` (압축 88MB, 해제 약 109MB, 10개 파일, `cong` 모델)
  - wasm 로드 약 0.04초, 모델 빌드 약 3.3초, 로드 후 프로세스 RSS 약 1GB, 문장 1개 분석 약 8ms
  - 분석 예: `Next.js`(SL) `에서` `캐싱`(NNP) `을` `설정`(NNG) `하` `는` `방법`(NNG) … `useState`(SL) `상태`(NNG) `관리`(NNG)
- DB 스키마 반영은 `drizzle-kit push`(`pnpm db:push`) 방식. 마이그레이션 파일 운영 안 함
- DB 접속 정보(`DATABASE_URL`)는 형준 로컬 `.env.local`에만 있음 → 스키마 반영과 백필은 형준이 로컬에서 실행

## 4. 검토한 방식

| 방식 | 내용 | 트레이드오프 |
|---|---|---|
| **A. 저장·검색 모두 Kiwi** (선택) | 검색어도 Kiwi로 분석해 저장된 토큰과 비교 | 가장 정확. 대신 식은 인스턴스에서 첫 검색이 모델 로드만큼(수 초) 느려질 수 있음 |
| B. 저장 시에만 Kiwi, 검색어는 규칙 처리 | 검색어는 띄어쓰기 분리 + 조사 목록으로 끝부분 제거 | 검색 속도는 현재와 동일. 검색어 분석이 부정확 (붙여 쓴 복합어 등) |
| C. 별도 상시 서버에서 Kiwi | Python 또는 Node 상시 서버 | 콜드 스타트 없음. "서버를 따로 두지 않는다"는 전제에 어긋나 제외 |

형준의 선택: **A, 단 Vercel 프리뷰에서 콜드 스타트를 먼저 측정하고 판단.** 측정 결과가 기준을 넘으면 검색어 쪽만 B로 바꾼다. 저장 쪽 구조는 A·B가 같으므로 전환 시 버리는 작업이 거의 없다.

## 5. 설계

### 5.0 측정 단계 (게이트)

- 임시 Route Handler `src/app/api/kiwi-bench/route.ts`: 요청마다 모델 로드 여부·로드 시간·분석 시간·`process.memoryUsage().rss`·인스턴스 최초 요청 여부를 JSON으로 반환
- 기능 브랜치를 푸시해 Vercel 프리뷰 배포 → 형준이 한동안(15분 이상) 쉬었다가 호출하는 걸 3회 이상 반복해 콜드 수치 확보
- 측정 대상: 콜드 인스턴스에서 **첫 요청의 전체 응답 시간**(모델 파일 읽기 + wasm 로드 + 모델 빌드 + 분석 포함). 사용자가 실제로 기다리는 시간이 이것이기 때문
- **판단 기준**: (형준 확정 대기 — §7) 이내이고 메모리가 한도(2GB) 안이면 A로 진행
- 기준을 넘으면 (빌더 판단) **그 자리에서 멈추고 B를 다시 설계**한다. B는 검색어 쪽 규칙(조사·어미 처리, 일부 단어가 토큰화되지 않을 때의 처리)을 정하지 않으면 목표를 거의 달성하지 못하므로, 미리 구현해두지 않는다
- 메모리·번들 한도 초과로 Kiwi가 Vercel 함수에서 아예 돌지 않으면 (빌더 판단) 저장 경로도 같이 막히므로 작업을 멈추고 다시 논의한다. 그래서 **측정을 저장·검색 경로 작업보다 먼저** 한다
- 측정 라우트는 머지 전에 삭제

### 5.1 모델 파일 배포

- `scripts/download-kiwi-model.mjs`: 설치된 `kiwi-nlp` 버전과 같은 버전의 base 모델을 GitHub 릴리스에서 받아 `kiwi-model/`에 해제. 이미 있으면 건너뜀
- `package.json`의 `prebuild`에 연결 (Vercel 빌드에서도 실행). 로컬에서도 같은 명령으로 받음
- `kiwi-model/`은 `.gitignore`에 추가 (109MB라 저장소에 넣지 않음)
- `next.config.ts`의 `outputFileTracingIncludes`로 `kiwi-model/**`와 `node_modules/kiwi-nlp/dist/kiwi-wasm.wasm`을 Kiwi를 쓰는 경로(홈 페이지, 관리자 글 저장, 테크뉴스 크론)의 함수 번들에 포함

### 5.2 Kiwi 로더와 토큰화 — `src/lib/search/`

- `kiwi.ts`: 모듈 레벨에 Promise를 캐싱하는 `getKiwi()`. 처음 호출될 때만 wasm·모델을 로드하고, 같은 인스턴스 안에서는 재사용. 모델 파일은 `fs`로 읽어 `Uint8Array`로 전달
- `tokenize.ts`
  - `pickSearchTokens(kiwiTokens)`: Kiwi 결과에서 검색에 쓸 토큰만 고르는 **순수 함수**. 남기는 품사: 일반명사 `NNG`, 고유명사 `NNP`, 외국어 `SL`, 한자 `SH`, 어근 `XR`. 영문은 소문자로 정규화. 중복은 유지(나중에 빈도 기반 정렬을 붙일 여지)
  - `tokenizeForSearch(text)`: 마크다운에서 펜스 코드 블록(```` ``` ````)과 링크 URL을 걷어낸 뒤 Kiwi로 분석 → `pickSearchTokens` → 공백으로 이어 붙인 문자열 반환
  - (빌더 판단) **인라인 코드는 걷어내지 않는다.** 백틱만 지우고 안의 식별자는 분석에 넣는다. Kiwi가 `useState` 같은 식별자를 `SL` 토큰 하나로 유지하므로, "useState 상태 관리"처럼 코드 식별자와 한글이 섞인 검색어도 단어별로 매칭된다. 펜스 코드 블록은 잡음이 많아 제외하고, 그 안의 문자열은 기존 `ilike`가 계속 담당
- 테스트: `pickSearchTokens`와 마크다운 정리는 모델 없이 단위 테스트. Kiwi를 실제로 돌리는 통합 테스트 1개는 `kiwi-model/`이 있을 때만 실행

### 5.3 스키마

- `posts`에 `searchTokens: text('search_tokens')` (nullable) 추가
- 반영: 형준이 로컬에서 `pnpm db:push`. nullable 컬럼 추가라 배포 중인 기존 코드와 충돌 없음

### 5.4 저장 경로

- `createPost`, `updatePost`(`src/lib/post-actions.ts`), `createDigestPost`(`src/lib/tech-digest/create-digest-post.ts`)에서 `title + "\n" + content`를 토큰화해 `searchTokens`로 함께 저장
- 토큰화가 실패하면 `console.error`로 남기고 `searchTokens: null`로 저장을 계속함 (반목표: 저장 실패 금지). null인 글은 백필 스크립트로 다시 채움

### 5.5 백필

- `scripts/backfill-search-tokens.ts` (`seed-admin.ts`와 같은 패턴: `.env.local` 로드 후 동적 import). 전체 글을 다시 토큰화해 갱신. 글이 수십 개라 전량 재처리로 단순하게 유지하고, 여러 번 실행해도 결과가 같음
- `package.json`에 `search:backfill` 스크립트 추가. 형준이 로컬에서 실행

### 5.6 검색 쿼리 (`src/app/page.tsx`)

- 검색어가 있을 때만 `tokenizeForSearch(query)` 호출 (동적 import로 홈 일반 방문에는 Kiwi가 로드되지 않게)
- 조건: `ilike(title) OR ilike(content) OR to_tsvector('simple', coalesce(search_tokens, '')) @@ plainto_tsquery('simple', 검색어토큰)`
  - `simple` 설정이라 Postgres가 토큰을 더 가공하지 않고 Kiwi 결과를 그대로 씀
  - `plainto_tsquery`가 토큰 사이를 AND로 묶고 특수문자 이스케이프를 처리함
  - 검색어에서 토큰이 하나도 안 나오면(예: 코드 조각만 입력) 세 번째 조건은 빼고 기존 `ilike`만 사용
  - 검색어 토큰화가 실패해도 세 번째 조건만 빼고 검색은 동작
- 정렬·페이지네이션·카테고리/태그/비공개 필터는 지금 그대로
- 인덱스는 만들지 않음 (글 수십 개 규모에서 불필요)

### 5.7 전달 방식

- 브랜치 `feat/kiwi-search`에서 작업, 단계별 커밋 후 푸시 → Vercel 프리뷰로 측정·확인 → PR
- 구현은 이 대화에서 직접, 완료 후 작업 과정을 보지 않은 독립 리뷰 에이전트가 설계 문서·diff 기준으로 리뷰
- 각 단계는 테스트 먼저 작성(vitest), `pnpm test`·`pnpm typecheck`·`pnpm lint`·`pnpm build` 통과로 검증

## 6. 빌더에게 맡기는 것

- 마크다운 정리의 세부 정규식, 로더·토큰화 함수의 내부 구현
- `outputFileTracingIncludes`의 정확한 라우트 키 (빌드 결과로 확인)
- 측정 라우트의 응답 형식

## 7. 열린 질문

- **측정 게이트 기준**: 콜드 상태 첫 검색이 몇 초 안에 응답하면 A로 갈지 (로컬 실측에서 모델 빌드만 약 3.3초였으므로, Vercel에서는 이보다 길 가능성이 높음)
- **정렬**: 이번엔 최신순 유지. Kiwi 토큰이 생기면 `ts_rank`로 관련도 순 정렬을 붙이기 쉬워지는데, 별도 작업으로 할지는 형준이 판단
