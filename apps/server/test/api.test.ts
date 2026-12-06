import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type Api, answersFor, errorCode, setup } from "./helpers";

let api: Api;
beforeEach(async () => {
  api = await setup();
  await api.login();
});
afterEach(async () => {
  await api.close();
});

describe("세션·참여 기본", () => {
  it("세션 공개 정보와 404", async () => {
    const code = await api.createSession("예술로 마음 열기");
    expect(code).toMatch(/^[1-9]\d{3}$/);
    const r = await api.app.inject({ method: "GET", url: `/api/sessions/${code.toLowerCase()}` });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({
      code,
      title: "예술로 마음 열기",
      status: "collecting",
      participantCount: 0,
    });
    expect(r.json().questionSet.questions).toHaveLength(10);
    const nf = await api.app.inject({ method: "GET", url: `/api/sessions/ZZZZ` });
    expect(nf.statusCode).toBe(404);
    expect(errorCode(nf)).toBe("SESSION_NOT_FOUND");
  });

  it("참여 번호는 서로 다른 4자리 숫자", async () => {
    const codes = await Promise.all(
      Array.from({ length: 30 }, (_, i) => api.createSession(`세션 ${i}`)),
    );
    for (const c of codes) expect(c).toMatch(/^[1-9]\d{3}$/);
    expect(new Set(codes).size).toBe(codes.length);
  });

  it("이름 검증", async () => {
    const code = await api.createSession();
    const r = await api.app.inject({
      method: "POST",
      url: `/api/sessions/${code}/participants`,
      payload: { name: "   " },
    });
    expect(r.statusCode).toBe(400);
    expect(errorCode(r)).toBe("VALIDATION");
    const long = await api.app.inject({
      method: "POST",
      url: `/api/sessions/${code}/participants`,
      payload: { name: "가".repeat(13) },
    });
    expect(long.statusCode).toBe(400);
  });

  it("답 다시 고르기와 제출 인원", async () => {
    const code = await api.createSession();
    const a = await api.joinAndSubmit(code, "가", answersFor(1));
    let me = (await api.me(code, a.token)).json();
    expect(me.session.participantCount).toBe(1);
    expect(me.participant.typeKey).toMatch(/^[ab]{2}$/);
    const del = await api.app.inject({
      method: "DELETE",
      url: `/api/sessions/${code}/me/answers`,
      headers: { authorization: `Bearer ${a.token}` },
    });
    expect(del.statusCode).toBe(204);
    me = (await api.me(code, a.token)).json();
    expect(me.participant.answers).toBeNull();
    expect(me.session.participantCount).toBe(0);
  });
});

describe("API 통합 시나리오 (DESIGN.md 13)", () => {
  it("1. 참여 3명 → preview → publish → 각자 자기 짝만 본다", async () => {
    const code = await api.createSession();
    const ps = [
      await api.joinAndSubmit(code, "가", "AAAAAAAAAA"),
      await api.joinAndSubmit(code, "나", "BBBBBBBBBB"),
      await api.joinAndSubmit(code, "다", "AAAAABBBBB"),
    ];
    // 공개 전에는 match가 없다
    expect((await api.me(code, ps[0]!.token)).json().match).toBeNull();
    const { groups } = await api.previewAndPublish(code);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toHaveLength(3);
    for (const p of ps) {
      const me = (await api.me(code, p.token)).json();
      expect(me.session.status).toBe("revealed");
      const ids = me.match.partners.map((x: { id: string }) => x.id).sort();
      expect(ids).toEqual(
        ps
          .filter((x) => x !== p)
          .map((x) => x.participantId)
          .sort(),
      );
      expect(me.match.partners[0].distance).toBeGreaterThanOrEqual(0);
    }
  });

  it("1b. 4명이면 그룹 밖 사람은 보이지 않는다", async () => {
    const code = await api.createSession();
    const ps = await Promise.all(
      ["AAAAAAAAAA", "BBBBBBBBBB", "AAAAABBBBB", "BBBBBAAAAA"].map((a, i) =>
        api.joinAndSubmit(code, "p" + i, a),
      ),
    );
    await api.previewAndPublish(code);
    for (const p of ps) {
      const me = (await api.me(code, p.token)).json();
      expect(me.match.partners).toHaveLength(1);
      expect(me.match.partners[0].id).not.toBe(p.participantId);
    }
    // 짝 관계가 대칭이다
    const a = (await api.me(code, ps[0]!.token)).json().match.partners[0].id;
    const partnerTok = ps.find((p) => p.participantId === a)!.token;
    expect((await api.me(code, partnerTok)).json().match.partners[0].id).toBe(ps[0]!.participantId);
  });

  it("2. preview 후 1명 더 제출 → publish 409 PARTICIPANTS_CHANGED, stale 표시", async () => {
    const code = await api.createSession();
    for (let i = 0; i < 4; i++) await api.joinAndSubmit(code, "p" + i, answersFor(i));
    const pr = (await api.admin("POST", `/sessions/${code}/preview`)).json();
    await api.joinAndSubmit(code, "늦음", answersFor(9));
    const dash = (await api.admin("GET", `/sessions/${code}`)).json();
    expect(dash.latestPreview.stale).toBe(true);
    const pub = await api.admin("POST", `/sessions/${code}/publish`, { runId: pr.runId });
    expect(pub.statusCode).toBe(409);
    expect(errorCode(pub)).toBe("PARTICIPANTS_CHANGED");
  });

  it("2b. 예전 미리보기로 공개하면 409 STALE_PREVIEW", async () => {
    const code = await api.createSession();
    for (let i = 0; i < 4; i++) await api.joinAndSubmit(code, "p" + i, answersFor(i));
    const first = (await api.admin("POST", `/sessions/${code}/preview`)).json();
    await api.admin("POST", `/sessions/${code}/preview`);
    const pub = await api.admin("POST", `/sessions/${code}/publish`, { runId: first.runId });
    expect(errorCode(pub)).toBe("STALE_PREVIEW");
  });

  it("3. 홀수(7명) → 3인조 1개", async () => {
    const code = await api.createSession();
    for (let i = 0; i < 7; i++) await api.joinAndSubmit(code, "p" + i, answersFor(i + 1));
    const { groups } = await api.previewAndPublish(code);
    expect(groups.map((g) => g.length).sort()).toEqual([2, 2, 3]);
    const dash = (await api.admin("GET", `/sessions/${code}`)).json();
    expect(dash.groups).toHaveLength(3);
    expect(dash.participants.every((p: { groupId: string | null }) => p.groupId)).toBe(true);
  });

  it("4. 공개 뒤 1명 참여·제출 → late-match → 기존 2인 그룹이 3인조가 된다", async () => {
    const code = await api.createSession();
    for (let i = 0; i < 4; i++) await api.joinAndSubmit(code, "p" + i, answersFor(i + 3));
    await api.previewAndPublish(code);
    const late = await api.joinAndSubmit(code, "늦음", answersFor(20));
    const before = (await api.me(code, late.token)).json();
    expect(before.session.status).toBe("revealed");
    expect(before.match).toBeNull();
    expect((await api.admin("GET", `/sessions/${code}`)).json().unmatchedCount).toBe(1);
    const r = await api.admin("POST", `/sessions/${code}/late-match`);
    expect(r.json()).toEqual({ addedGroups: 0, attached: true });
    const me = (await api.me(code, late.token)).json();
    expect(me.match.partners).toHaveLength(2);
    const dash = (await api.admin("GET", `/sessions/${code}`)).json();
    expect(dash.groups.map((g: { memberIds: string[] }) => g.memberIds.length).sort()).toEqual([
      2, 3,
    ]);
    expect(dash.unmatchedCount).toBe(0);
  });

  it("5. 공개 뒤 2명 → 새 2인 그룹, 3명 → 새 3인조", async () => {
    const code = await api.createSession();
    for (let i = 0; i < 4; i++) await api.joinAndSubmit(code, "p" + i, answersFor(i + 5));
    await api.previewAndPublish(code);
    await api.joinAndSubmit(code, "늦1", answersFor(30));
    await api.joinAndSubmit(code, "늦2", answersFor(31));
    expect((await api.admin("POST", `/sessions/${code}/late-match`)).json()).toEqual({
      addedGroups: 1,
      attached: false,
    });
    for (let i = 0; i < 3; i++) await api.joinAndSubmit(code, "늦늦" + i, answersFor(40 + i));
    expect((await api.admin("POST", `/sessions/${code}/late-match`)).json()).toEqual({
      addedGroups: 1,
      attached: false,
    });
    const dash = (await api.admin("GET", `/sessions/${code}`)).json();
    expect(dash.groups.map((g: { memberIds: string[] }) => g.memberIds.length).sort()).toEqual([
      2, 2, 2, 3,
    ]);
    // 미매칭이 없으면 변화 없음
    expect((await api.admin("POST", `/sessions/${code}/late-match`)).json()).toEqual({
      addedGroups: 0,
      attached: false,
    });
  });

  it("6. unpublish → 모두 match null, found 초기화", async () => {
    const code = await api.createSession();
    const ps = [];
    for (let i = 0; i < 4; i++) ps.push(await api.joinAndSubmit(code, "p" + i, answersFor(i + 7)));
    await api.previewAndPublish(code);
    const found = await api.app.inject({
      method: "POST",
      url: `/api/sessions/${code}/me/found`,
      headers: { authorization: `Bearer ${ps[0]!.token}` },
    });
    expect(found.statusCode).toBe(204);
    expect((await api.me(code, ps[0]!.token)).json().participant.found).toBe(true);
    const un = await api.admin("POST", `/sessions/${code}/unpublish`);
    expect(un.statusCode).toBe(200);
    for (const p of ps) {
      const me = (await api.me(code, p.token)).json();
      expect(me.match).toBeNull();
      expect(me.participant.found).toBe(false);
      expect(me.session.status).toBe("collecting");
    }
    const dash = (await api.admin("GET", `/sessions/${code}`)).json();
    expect(dash.groups).toEqual([]);
    expect(dash.latestPreview).toBeNull();
    // 다시 미리보기·공개할 수 있다
    await api.previewAndPublish(code);
  });

  it("7. reset → 기존 토큰으로 GET /me → 401", async () => {
    const code = await api.createSession();
    const a = await api.joinAndSubmit(code, "가", answersFor(1));
    const r = await api.admin("POST", `/sessions/${code}/reset`);
    expect(r.statusCode).toBe(200);
    const me = await api.me(code, a.token);
    expect(me.statusCode).toBe(401);
    expect(errorCode(me)).toBe("PARTICIPANT_NOT_FOUND");
  });

  it("8. 다른 세션·잘못된 토큰으로 접근 불가, 관리자 쿠키 없이 admin API 401", async () => {
    const code = await api.createSession();
    const other = await api.createSession("다른 세션");
    const a = await api.join(code, "가");
    // 다른 세션 코드로 내 토큰을 쓰면 401
    expect((await api.me(other, a.token)).statusCode).toBe(401);
    expect((await api.submit(other, a.token, answersFor(1))).statusCode).toBe(401);
    // 위조 토큰
    expect((await api.submit(code, "A".repeat(43), answersFor(1))).statusCode).toBe(401);
    // 토큰 없음
    const noAuth = await api.app.inject({
      method: "PUT",
      url: `/api/sessions/${code}/me/answers`,
      payload: { answers: answersFor(1) },
    });
    expect(noAuth.statusCode).toBe(401);
    // 관리자 API
    for (const [method, url] of [
      ["GET", "/api/admin/sessions"],
      ["POST", `/api/admin/sessions/${code}/preview`],
      ["POST", `/api/admin/sessions/${code}/reset`],
    ] as const) {
      const r = await api.app.inject({ method, url });
      expect(r.statusCode).toBe(401);
      expect(errorCode(r)).toBe("UNAUTHORIZED");
    }
    // 서명이 틀린 쿠키
    const forged = await api.app.inject({
      method: "GET",
      url: "/api/admin/sessions",
      headers: { cookie: "om_admin=admin.99999999999999.fake" },
    });
    expect(forged.statusCode).toBe(401);
    // 비밀번호 틀림
    const bad = await api.app.inject({
      method: "POST",
      url: "/api/admin/login",
      payload: { password: "nope" },
    });
    expect(errorCode(bad)).toBe("INVALID_PASSWORD");
  });

  it("9. 잘못된 답 형식 → 400", async () => {
    const code = await api.createSession();
    const a = await api.join(code, "가");
    for (const answers of ["ABC", "ABBAABABB", "ABBAABABBAA", "abbaababba", ""]) {
      const r = await api.submit(code, a.token, answers);
      expect(r.statusCode, answers).toBe(400);
      expect(errorCode(r)).toBe("VALIDATION");
    }
  });

  it("10. publish 동시 2회 → 하나만 성공", async () => {
    const code = await api.createSession();
    for (let i = 0; i < 6; i++) await api.joinAndSubmit(code, "p" + i, answersFor(i + 11));
    const pr = (await api.admin("POST", `/sessions/${code}/preview`)).json();
    const [r1, r2] = await Promise.all([
      api.admin("POST", `/sessions/${code}/publish`, { runId: pr.runId }),
      api.admin("POST", `/sessions/${code}/publish`, { runId: pr.runId }),
    ]);
    expect([r1.statusCode, r2.statusCode].sort()).toEqual([200, 409]);
    expect(errorCode(r1.statusCode === 409 ? r1 : r2)).toBe("INVALID_STATE");
    const dash = (await api.admin("GET", `/sessions/${code}`)).json();
    expect(dash.groups).toHaveLength(3);
  });
});

describe("상태 규칙", () => {
  it("매칭된 뒤 답 변경 409, 공개 뒤 답 다시 고르기 409, found는 매칭된 경우만", async () => {
    const code = await api.createSession();
    const ps = [];
    for (let i = 0; i < 2; i++) ps.push(await api.joinAndSubmit(code, "p" + i, answersFor(i)));
    const solo = await api.join(code, "미제출");
    const notMatched = await api.app.inject({
      method: "POST",
      url: `/api/sessions/${code}/me/found`,
      headers: { authorization: `Bearer ${solo.token}` },
    });
    expect(errorCode(notMatched)).toBe("NOT_MATCHED");
    await api.previewAndPublish(code);
    expect(errorCode(await api.submit(code, ps[0]!.token, answersFor(5)))).toBe("ALREADY_MATCHED");
    const del = await api.app.inject({
      method: "DELETE",
      url: `/api/sessions/${code}/me/answers`,
      headers: { authorization: `Bearer ${ps[0]!.token}` },
    });
    expect(errorCode(del)).toBe("SESSION_REVEALED");
    // 공개 뒤 들어온 사람은 제출할 수 있다
    expect((await api.submit(code, solo.token, answersFor(7))).statusCode).toBe(200);
    // preview는 collecting에서만
    expect(errorCode(await api.admin("POST", `/sessions/${code}/preview`))).toBe("INVALID_STATE");
  });

  it("2명 미만이면 preview 409, close 뒤에는 참여 409", async () => {
    const code = await api.createSession();
    await api.joinAndSubmit(code, "혼자", answersFor(1));
    expect(errorCode(await api.admin("POST", `/sessions/${code}/preview`))).toBe(
      "NOT_ENOUGH_PARTICIPANTS",
    );
    await api.admin("POST", `/sessions/${code}/close`);
    const r = await api.app.inject({
      method: "POST",
      url: `/api/sessions/${code}/participants`,
      payload: { name: "늦음" },
    });
    expect(errorCode(r)).toBe("SESSION_CLOSED");
  });

  it("참여자 삭제 → 짝이 사라지면 남은 사람은 미매칭", async () => {
    const code = await api.createSession();
    const ps = [];
    for (let i = 0; i < 2; i++) ps.push(await api.joinAndSubmit(code, "p" + i, answersFor(i)));
    await api.previewAndPublish(code);
    const r = await api.admin("DELETE", `/sessions/${code}/participants/${ps[0]!.participantId}`);
    expect(r.statusCode).toBe(204);
    expect((await api.me(code, ps[0]!.token)).statusCode).toBe(401);
    const me = (await api.me(code, ps[1]!.token)).json();
    expect(me.match).toBeNull();
    const dash = (await api.admin("GET", `/sessions/${code}`)).json();
    expect(dash.unmatchedCount).toBe(1);
    expect(dash.groups).toEqual([]);
  });

  it("가상 참여자 추가(켜진 경우), 꺼지면 403", async () => {
    const code = await api.createSession();
    const r = await api.admin("POST", `/sessions/${code}/fake`, { count: 40 });
    expect(r.json()).toEqual({ added: 40 });
    const pr = await api.admin("POST", `/sessions/${code}/preview`);
    expect(pr.json().groups).toHaveLength(20);
    const off = await setup({ ENABLE_FAKE_PARTICIPANTS: "false" });
    try {
      await off.login();
      const c2 = await off.createSession();
      const r2 = await off.admin("POST", `/sessions/${c2}/fake`, { count: 3 });
      expect(r2.statusCode).toBe(403);
    } finally {
      await off.close();
    }
  });

  it("healthz", async () => {
    const r = await api.app.inject({ method: "GET", url: "/healthz" });
    expect(r.statusCode).toBe(200);
  });
});
