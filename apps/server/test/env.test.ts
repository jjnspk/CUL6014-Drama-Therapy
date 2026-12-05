import { describe, expect, it } from "vitest";
import { loadEnv } from "../src/env";

const base = {
  NODE_ENV: "production",
  DB_DRIVER: "postgres",
  DATABASE_URL: "postgres://u:p@db:5432/om",
  ADMIN_PASSWORD: "long-enough-password",
  SESSION_SECRET: "s".repeat(40),
};

describe("env", () => {
  it("PUBLIC_BASE_URL이 없으면 Render의 RENDER_EXTERNAL_URL을 쓴다", () => {
    const env = loadEnv({ ...base, RENDER_EXTERNAL_URL: "https://opposite-match.onrender.com" });
    expect(env.PUBLIC_BASE_URL).toBe("https://opposite-match.onrender.com");
  });

  it("PUBLIC_BASE_URL을 지정하면 그 값이 우선한다(끝 슬래시 제거)", () => {
    const env = loadEnv({
      ...base,
      PUBLIC_BASE_URL: "https://match.example.com/",
      RENDER_EXTERNAL_URL: "https://opposite-match.onrender.com",
    });
    expect(env.PUBLIC_BASE_URL).toBe("https://match.example.com");
  });

  it("운영에서 주소가 둘 다 없거나 비밀번호가 약하면 시작하지 않는다", () => {
    expect(() => loadEnv(base)).toThrow(/PUBLIC_BASE_URL/);
    expect(() =>
      loadEnv({ ...base, PUBLIC_BASE_URL: "https://x.test", ADMIN_PASSWORD: "change-me" }),
    ).toThrow(/ADMIN_PASSWORD/);
  });
});
