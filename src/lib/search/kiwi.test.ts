import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getKiwi, KIWI_MODEL_DIR } from "./kiwi";

// 모델(약 109MB)은 pnpm kiwi:model 로 받아야 있으므로, 없으면 건너뛴다.
const hasModel = existsSync(path.join(KIWI_MODEL_DIR, "cong.mdl"));

describe.skipIf(!hasModel)("getKiwi", () => {
  it("'캐싱을 설정'을 캐싱·설정 형태소로 분석한다", async () => {
    const kiwi = await getKiwi();
    const forms = kiwi.tokenize("캐싱을 설정").map((t) => t.str);
    expect(forms).toContain("캐싱");
    expect(forms).toContain("설정");
  }, 30_000);

  it("두 번 호출하면 같은 인스턴스를 돌려준다", async () => {
    expect(await getKiwi()).toBe(await getKiwi());
  }, 30_000);
});
