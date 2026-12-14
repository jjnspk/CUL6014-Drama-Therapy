import { type Browser, type Page, devices, expect, test } from "@playwright/test";
import { E2E_PASSWORD } from "../playwright.config";

async function newPhone(browser: Browser) {
  // 모바일 뷰포트·터치 (브라우저 엔진은 프로젝트 설정의 Chromium 그대로)
  const { defaultBrowserType: _ignored, ...phone } = devices["Pixel 7"];
  const ctx = await browser.newContext(phone);
  return ctx.newPage();
}

/** 첫 화면에서 참여 번호 4자리를 넣고 들어간다 */
async function enterCode(page: Page, code: string) {
  await page.goto("/");
  await page.getByLabel("참여 번호").fill(code);
  await page.getByRole("button", { name: "들어가기" }).click();
}

async function joinAndAnswer(page: Page, code: string, name: string, pattern: string) {
  await enterCode(page, code);
  await expect(page).toHaveURL(new RegExp(`/s/${code}$`));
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
  await expect(admin).toHaveURL(/\/admin\/sessions\/[1-9]\d{3}$/);
  const code = admin.url().split("/").pop()!;
  // QR 대신 참여 번호를 크게 보여 준다
  await expect(
    admin.getByRole("img", { name: `참여 번호 ${code.split("").join(" ")}` }),
  ).toBeVisible();

  // 없는 번호를 넣으면 첫 화면에서 바로 알려 준다
  const wrong = await newPhone(browser);
  await enterCode(wrong, code === "1000" ? "9999" : "1000");
  await expect(wrong.getByRole("alert")).toHaveText(/열린 세션이 없어요/);
  await expect(wrong).toHaveURL(/\/$/);
  await wrong.context().close();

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

test("타이머 시작 → 카운트다운 → 자동 공개", async ({ browser }) => {
  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await admin.goto("/admin");
  await admin.getByLabel("비밀번호").fill(E2E_PASSWORD);
  await admin.getByRole("button", { name: "들어가기" }).click();
  await admin.getByPlaceholder(/예술로 마음 열기/).fill("타이머 세션");
  await admin.getByRole("button", { name: "만들기" }).click();
  await expect(admin).toHaveURL(/\/admin\/sessions\/[1-9]\d{3}$/);
  const code = admin.url().split("/").pop()!;

  const a = await newPhone(browser);
  await joinAndAnswer(a, code, "하나", "AAAAAAAAAA");
  const b = await newPhone(browser);
  await enterCode(b, code);
  await b.getByLabel("이름").fill("둘");
  await b.getByRole("button", { name: "밸런스 게임 시작" }).click();
  await expect(b.locator(".qnum")).toHaveText("1 / 10");
  const screen = await adminCtx.newPage();
  await screen.goto(`/admin/sessions/${code}/screen?view=join`);

  // 시작하면 설문 중인 사람·기다리는 사람·관리자·프로젝터 모두에 남은 시간이 뜬다
  await admin.getByRole("button", { name: "12초 타이머 시작" }).click();
  for (const p of [a, b, admin, screen]) {
    await expect(p.getByRole("timer")).toHaveText(/^0:(1[0-2]|0\d)$/, { timeout: 2000 });
  }
  for (let i = 0; i < 10; i++) {
    await expect(b.locator(".qnum")).toHaveText(`${i + 1} / 10`);
    await b.locator(".choice.B").click();
  }
  await expect(b.getByText("제출했어요")).toBeVisible();

  // 아무도 누르지 않아도 공개되고, 프로젝터는 짝 목록으로 넘어간다
  await expect(a.locator(".pname")).toHaveText("둘", { timeout: 15_000 });
  await expect(b.locator(".pname")).toHaveText("하나", { timeout: 2000 });
  await expect(screen).toHaveURL(/view=pairs/);
  await expect(screen.locator(".mem")).toHaveCount(2);
  await expect(admin.getByText(/매칭을 공개했어요/)).toBeVisible();
});
