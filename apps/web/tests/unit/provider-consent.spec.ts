import { expect, test } from "@playwright/test";
import {
  getProviderPage,
  listProviders,
  mayShowProvider,
} from "@/lib/rental-providers";

// CAMP-534. Поки сайт закритий, показуємо всі компанії; у публічному
// режимі — лише ті, що дали згоду (`consentAt`). Правило одне
// (`mayShowProvider`), і ці тести ходять до нього через ДВОХ справжніх
// читачів даних: `listProviders` і `getProviderPage`.

const WITH = { slug: "with", consentAt: "2026-11-20" };
const WITHOUT = { slug: "without", consentAt: null };
const MISSING: { slug: string; consentAt?: string | null } = { slug: "missing" }; // старий API без поля

const restore = globalThis.fetch;
test.afterEach(() => {
  globalThis.fetch = restore;
});

/** Стаб API: відповідь вирішується за ШЛЯХОМ, а не за підрядком URL. */
function stubApi(world: { list: object[]; pages: Record<string, object> }) {
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const { pathname } = new URL(String(input));
    const json = (b: unknown, status = 200) =>
      new Response(JSON.stringify(b), {
        status,
        headers: { "content-type": "application/json" },
      });
    if (pathname === "/rental/providers") return json(world.list);
    const m = /^\/rental\/providers\/([^/]+)$/.exec(pathname);
    if (m && world.pages[m[1]]) return json(world.pages[m[1]]);
    return json({ message: "not found" }, 404);
  }) as typeof fetch;
}

test.describe("предикат mayShowProvider", () => {
  test("public + без згоди — сховано", () => {
    expect(mayShowProvider(WITHOUT, "public")).toBe(false);
    expect(mayShowProvider(MISSING, "public")).toBe(false);
    expect(mayShowProvider({ consentAt: "  " }, "public")).toBe(false);
  });
  test("public + зі згодою — показано", () => {
    expect(mayShowProvider(WITH, "public")).toBe(true);
  });
  test("closed — показано всіх", () => {
    for (const p of [WITH, WITHOUT, MISSING]) {
      expect(mayShowProvider(p, "closed")).toBe(true);
    }
  });
});

test.describe("читачі даних проходять предикат", () => {
  test("listProviders: public ховає без згоди, closed віддає всіх", async () => {
    stubApi({ list: [WITH, WITHOUT, MISSING], pages: {} });
    const pub = await listProviders("public");
    expect(pub.map((p) => p.slug)).toEqual(["with"]);
    const closed = await listProviders("closed");
    expect(closed.map((p) => p.slug)).toEqual(["with", "without", "missing"]);
  });

  test("getProviderPage: public без згоди — null (сторінка 404), зі згодою — є", async () => {
    stubApi({
      list: [],
      pages: { with: WITH, without: WITHOUT },
    });
    expect(await getProviderPage("without", "public")).toBeNull();
    expect((await getProviderPage("with", "public"))?.slug).toBe("with");
    expect((await getProviderPage("without", "closed"))?.slug).toBe("without");
    expect(await getProviderPage("nobody", "closed")).toBeNull();
  });
});
