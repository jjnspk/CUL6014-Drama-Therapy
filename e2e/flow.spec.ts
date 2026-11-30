import { type Browser, type Page, devices, expect, test } from "@playwright/test";
import { E2E_PASSWORD } from "../playwright.config";

async function newPhone(browser: Browser) {
  // 모바일 뷰포트·터치 (브라우저 엔진은 프로젝트 설정의 Chromium 그대로)
  const { defaultBrowserType: _ignored, ...phone } = devices["Pixel 7"];
  const ctx = await browser.newContext(phone);
  return ctx.newPage();
}

async function joinAndAnswer(page: Page, code: string, name: string, pattern: string) {
  await page.goto(`/s/${code}`);
  await page.getByLabel("이름").fill(name);
  await page.getByRole("button", { name: "밸런스 게임 시작" }).click();
  for (let i = 0; i < pattern.length; i++) {
    // 선택 후 눌림 효과(140ms) 동안의 탭은 무시되므로 다음 문항이 뜰 때까지 기다린다
    await expect(page.locator(".qnum")).toHaveText(`${i + 1} / ${pattern.length}`);
    await page.locator(pattern[i] === "A" ? ".choice.A" : ".choice.B").click();
  }
  await expect(
    page.getByText("제출했어요").or(page.getByText("아직 짝이 정해지지 않았어요")),
  ).toBeVisible();
}

test("참여 → 제출 → 미리보기 → 공개 → 만남 → 추가 매칭 → 초기화", async ({ browser }) => {
  // 관리자
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await admin.goto("/admin");
  await admin.getByLabel("비밀번호").fill(E2E_PASSWORD);
  await admin.getByRole("button", { name: "들어가기" }).click();
  await admin.getByPlaceholder(/예술로 마음 열기/).fill("E2E 세션");
  await admin.getByRole("button", { name: "만들기" }).click();
  await expect(admin).toHaveURL(/\/admin\/sessions\/[A-Z0-9]{4}$/);
  const code = admin.url().split("/").pop()!;

  // 참여자 5명 (홀수 → 3인조 1개)
  const patterns = ["AAAAAAAAAA", "BBBBBBBBBB", "AAAAABBBBB", "BBBBBAAAAA", "ABABABABAB"];
  const phones: Page[] = [];
  for (let i = 0; i < patterns.length; i++) {
    const p = await newPhone(browser);
    await joinAndAnswer(p, code, `참여자${i + 1}`, patterns[i]!);
    phones.push(p);
  }
  await expect(admin.locator(".joinp .count .n")).toHaveText("5");
  await expect(phones[0]!.getByText("지금 5명 참여 중")).toBeVisible();

  // 미리보기: 참여자 화면은 그대로
  await admin.getByRole("button", { name: "매칭 미리보기" }).click();
  await expect(admin.getByText(/미리보기예요/)).toBeVisible();
  await phones[0]!.waitForTimeout(800);
  await expect(phones[0]!.getByText("제출했어요")).toBeVisible();

  // 공개 → 2초 안에 새로고침 없이 짝이 나타난다
  await admin.getByRole("button", { name: "결과 공개" }).click();
  for (const p of phones) {
    await expect(p.locator(".pname").first()).toBeVisible({ timeout: 2000 });
  }

  // 짝을 찾았어요 → 관리자 화면에 '만남'
  await phones[0]!.getByRole("button", { name: "짝을 찾았어요" }).click();
  await expect(phones[0]!.getByText(/소품을 바꿔/)).toBeVisible();
  await expect(admin.locator(".ptable").getByText("만남")).toBeVisible();

  // 늦은 참여자 → 추가 매칭 → 기존 그룹에 붙는다
  const late = await newPhone(browser);
  await joinAndAnswer(late, code, "늦은사람", "BABABABABA");
  await expect(late.getByText("아직 짝이 정해지지 않았어요")).toBeVisible();
  await admin.getByRole("button", { name: /추가 매칭/ }).click();
  await expect(late.locator(".pname").first()).toBeVisible({ timeout: 2000 });

  // 새로고침해도 상태 유지
  await late.reload();
  await expect(late.locator(".pname").first()).toBeVisible();

  // 초기화 → 참여자 화면이 시작 화면으로
  await admin.getByRole("button", { name: "새로 시작" }).click();
  await admin.getByRole("button", { name: "모두 지우기" }).click();
  for (const p of [...phones, late]) {
    await expect(p.getByRole("button", { name: "밸런스 게임 시작" })).toBeVisible({
      timeout: 5000,
    });
  }
});
