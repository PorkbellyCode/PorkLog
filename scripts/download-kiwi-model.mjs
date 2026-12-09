// Kiwi 형태소 분석 모델을 kiwi-model/ 에 받는다.
// kiwi-nlp npm 패키지에는 모델이 들어 있지 않아서, 설치된 kiwi-nlp 와 같은 버전의
// GitHub 릴리스(base 모델, 약 109MB)를 받는다. prebuild 로 Vercel 빌드에서도 실행된다.
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, renameSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const root = process.cwd();
const modelDir = path.join(root, "kiwi-model");

if (existsSync(path.join(modelDir, "cong.mdl"))) {
  console.log("kiwi-model 이미 있음, 건너뜀");
  process.exit(0);
}

const { version } = JSON.parse(
  readFileSync(path.join(root, "node_modules/kiwi-nlp/package.json"), "utf8"),
);
const url = `https://github.com/bab2min/Kiwi/releases/download/v${version}/kiwi_model_v${version}_base.tgz`;

console.log(`Kiwi 모델 다운로드: ${url}`);
const res = await fetch(url);
if (!res.ok) throw new Error(`모델 다운로드 실패: ${res.status} ${url}`);

const work = mkdtempSync(path.join(tmpdir(), "kiwi-model-"));
const archive = path.join(work, "model.tgz");
writeFileSync(archive, Buffer.from(await res.arrayBuffer()));
execFileSync("tar", ["xzf", archive, "-C", work]);

// 압축 안의 models/cong/base/* 를 kiwi-model/ 바로 아래로 옮긴다.
const extracted = path.join(work, "models/cong/base");
mkdirSync(modelDir, { recursive: true });
for (const name of readdirSync(extracted)) {
  renameSync(path.join(extracted, name), path.join(modelDir, name));
}
rmSync(work, { recursive: true, force: true });

console.log(`kiwi-model 준비 완료 (${readdirSync(modelDir).length}개 파일)`);
