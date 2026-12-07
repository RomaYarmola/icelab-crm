import { describe, expect, it } from "vitest";
import nextConfig from "../../next.config";

type Rule = { source: string; headers: { key: string; value: string }[] };

async function rules(): Promise<Rule[]> {
  return (await nextConfig.headers!()) as Rule[];
}

/** Заголовки, які бачить відповідь на цей шлях: пізніше правило перекриває раніше (докум. Next). */
async function headersFor(source: string): Promise<Map<string, string>> {
  const merged = new Map<string, string>();
  for (const rule of await rules()) {
    if (rule.source !== "/:path*" && rule.source !== source) continue;
    for (const { key, value } of rule.headers) merged.set(key.toLowerCase(), value);
  }
  return merged;
}

describe("заголовки безпеки (D266)", () => {
  it("кожна сторінка забороняє вбудовування в чужі сайти й не дає вгадувати тип вмісту", async () => {
    const headers = await headersFor("/orders");
    expect(headers.get("x-frame-options")).toBe("DENY");
    expect(headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(headers.get("x-content-type-options")).toBe("nosniff");
    expect(headers.get("referrer-policy")).toBe("strict-origin-when-cross-origin");
  });

  it("камеру сканера боксів не обмежуємо: Permissions-Policy не задано ніде", async () => {
    for (const rule of await rules()) {
      for (const { key } of rule.headers) {
        expect(key.toLowerCase(), rule.source).not.toBe("permissions-policy");
      }
    }
  });

  it("service worker лишається без кешу, з власною політикою і так само без вбудовування", async () => {
    const headers = await headersFor("/sw.js");
    expect(headers.get("cache-control")).toContain("no-store");
    expect(headers.get("content-security-policy")).toContain("script-src 'self'");
    expect(headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(headers.get("x-frame-options")).toBe("DENY");
  });
});
