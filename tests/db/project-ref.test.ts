import { describe, expect, it } from "vitest";
import {
  projectRefFromDatabaseUrl,
  projectRefFromSupabaseUrl,
  projectRefsMismatch,
} from "@/db/project-ref";

const POOLER =
  "postgresql://postgres.abcdefgh:p%40ss@aws-0-eu-central-1.pooler.supabase.com:5432/postgres";
const DIRECT = "postgresql://postgres:secret@db.abcdefgh.supabase.co:5432/postgres";

describe("ідентифікатор проєкту Supabase з адрес", () => {
  it("читає його з рядка Session pooler і з прямого підключення", () => {
    expect(projectRefFromDatabaseUrl(POOLER)).toBe("abcdefgh");
    expect(projectRefFromDatabaseUrl(DIRECT)).toBe("abcdefgh");
  });

  it("читає його з адреси проєкту", () => {
    expect(projectRefFromSupabaseUrl("https://abcdefgh.supabase.co")).toBe("abcdefgh");
  });

  it("для чужих адрес і сміття повертає undefined", () => {
    expect(projectRefFromDatabaseUrl("postgresql://user:pw@localhost:5432/db")).toBeUndefined();
    expect(projectRefFromDatabaseUrl("не адреса")).toBeUndefined();
    expect(projectRefFromDatabaseUrl(undefined)).toBeUndefined();
    expect(projectRefFromSupabaseUrl("http://localhost:54321")).toBeUndefined();
    expect(projectRefFromSupabaseUrl(undefined)).toBeUndefined();
  });

  it("розбіжність видно лише тоді, коли обидва проєкти прочитано і вони різні", () => {
    const other = "https://zzzzzzzz.supabase.co";
    expect(projectRefsMismatch({ DATABASE_URL: POOLER, NEXT_PUBLIC_SUPABASE_URL: other })).toBe(
      true,
    );
    expect(
      projectRefsMismatch({
        DATABASE_URL: POOLER,
        NEXT_PUBLIC_SUPABASE_URL: "https://abcdefgh.supabase.co",
      }),
    ).toBe(false);
    expect(projectRefsMismatch({ DATABASE_URL: POOLER })).toBe(false);
    expect(
      projectRefsMismatch({
        DATABASE_URL: "postgresql://user:pw@localhost:5432/db",
        NEXT_PUBLIC_SUPABASE_URL: other,
      }),
    ).toBe(false);
  });
});
