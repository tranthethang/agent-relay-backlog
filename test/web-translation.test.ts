// @vitest-environment jsdom
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Engine = typeof import("../src/web/translation/engine.ts");
type Cache = typeof import("../src/web/translation/cache.ts");

let availability: TranslatorAvailability;
type Create = NonNullable<typeof Translator>["create"];
let create: ReturnType<typeof vi.fn<Create>>;
let destroy: ReturnType<typeof vi.fn<() => void>>;
let translate: ReturnType<typeof vi.fn<(text: string) => Promise<string>>>;
let progress: (loaded: number) => void;
let quota: number;

/** Load the modules again, as a page reload does. The database and localStorage stay. */
async function reload(): Promise<Engine["translation"]> {
  vi.resetModules();
  const { translation } = await import("../src/web/translation/engine.ts");
  await translation.start();
  return translation;
}
const cache = (): Promise<Cache> => import("../src/web/translation/cache.ts");

/** Every entry in the database, read without the app. An absent database gives none. */
async function entries(): Promise<{ key: string; text: string; projects: string[] }[]> {
  if (!(await indexedDB.databases()).length) return [];
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("atry-backlog");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const all = request.result.transaction("translations").objectStore("translations").getAll();
      all.onsuccess = () => {
        request.result.close();
        resolve(all.result);
      };
    };
  });
}

/** Let the queue and the database finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

beforeEach(() => {
  // The cache module keeps its connection to the database of the last test.
  vi.resetModules();
  vi.stubGlobal("indexedDB", new IDBFactory());
  vi.spyOn(console, "debug").mockImplementation(() => {});
  localStorage.clear();
  availability = "available";
  quota = Infinity;
  destroy = vi.fn();
  translate = vi.fn(async (text: string) => `vi ${text}`);
  create = vi.fn<Create>(async (options) => {
    options.monitor?.({
      addEventListener: (_, listener) => {
        progress = (loaded) => listener({ loaded });
      },
    });
    return {
      get inputQuota() {
        return quota;
      },
      measureInputUsage: async (text: string) => text.length,
      translate,
      destroy,
    };
  });
  vi.stubGlobal("Translator", { availability: async () => availability, create });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("start", () => {
  it("is unsupported without the API or the language pair", async () => {
    availability = "unavailable";
    expect((await reload()).getState()).toEqual({ status: "unsupported" });
    vi.stubGlobal("Translator", undefined);
    expect((await reload()).getState()).toEqual({ status: "unsupported" });
    vi.stubGlobal("Translator", { availability: () => Promise.reject(new Error("no")), create });
    expect((await reload()).getState()).toEqual({ status: "unsupported" });
  });

  it("does no work while the feature is off", async () => {
    const translation = await reload();
    translation.request("p", ["Hello"]);
    await settle();
    expect(translation.getState()).toEqual({ status: "off" });
    expect(create).not.toHaveBeenCalled();
    expect(translate).not.toHaveBeenCalled();
    expect(await indexedDB.databases()).toEqual([]);
  });

  it("starts a saved choice by itself only when no download is necessary", async () => {
    await (await reload()).turnOn();
    create.mockClear();
    availability = "downloadable";
    const waiting = await reload();
    expect(waiting.getState()).toEqual({ status: "needs-click" });
    expect(create).not.toHaveBeenCalled();
    availability = "available";
    expect((await reload()).getState()).toEqual({ status: "on" });
    expect(create).toHaveBeenCalledTimes(1);
  });

  it("forgets the choice when the feature goes off", async () => {
    const translation = await reload();
    await translation.turnOn();
    translation.turnOff();
    expect(destroy).toHaveBeenCalledTimes(1);
    expect((await reload()).getState()).toEqual({ status: "off" });
  });

  it("creates one translator and reports the progress", async () => {
    const translation = await reload();
    const states: unknown[] = [];
    translation.subscribe(() => states.push(translation.getState()));
    const original = create.getMockImplementation()!;
    create.mockImplementation(async (options) => {
      const translator = await original(options);
      progress(0.5);
      return translator;
    });
    await Promise.all([translation.turnOn(), translation.turnOn()]);
    expect(create).toHaveBeenCalledTimes(1);
    expect(states).toEqual([
      { status: "downloading", progress: null },
      { status: "downloading", progress: 0.5 },
      { status: "on" },
    ]);
  });

  it("gives the reason of a failed download", async () => {
    create.mockRejectedValue(new Error("No space"));
    const translation = await reload();
    await translation.turnOn();
    expect(translation.getState()).toEqual({ status: "failed", reason: "No space" });
    expect(localStorage.length).toBe(0);
  });

  it("ignores a translator that arrives after the feature is off", async () => {
    let arrive = () => {};
    const original = create.getMockImplementation()!;
    create.mockImplementation(async (options) => {
      await new Promise<void>((resolve) => (arrive = resolve));
      return original(options);
    });
    const translation = await reload();
    const started = translation.turnOn();
    translation.turnOff();
    // This cancels the download in Chrome.
    expect(create.mock.calls[0]![0].signal!.aborted).toBe(true);
    arrive();
    await started;
    expect(translation.getState()).toEqual({ status: "off" });
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(localStorage.length).toBe(0);
  });
});

describe("translations", () => {
  it("sends equal units once and uses the cache after a reload", async () => {
    const translation = await reload();
    await translation.turnOn();
    translation.request("p", ["Hello", "Hello"]);
    translation.request("p", ["Hello"]);
    await vi.waitFor(() => expect(translation.get("Hello")).toBe("vi Hello"));
    translation.request("p", ["Hello"]);
    await settle();
    expect(translate).toHaveBeenCalledTimes(1);

    const next = await reload();
    expect(next).not.toBe(translation);
    next.request("p", ["Hello"]);
    await vi.waitFor(() => expect(next.get("Hello")).toBe("vi Hello"));
    expect(translate).toHaveBeenCalledTimes(1);
  });

  it("sends one call at a time and drops units that the page no longer shows", async () => {
    const answers: (() => void)[] = [];
    translate.mockImplementation(
      (text) => new Promise((resolve) => answers.push(() => resolve(`vi ${text}`))),
    );
    const translation = await reload();
    await translation.turnOn();
    translation.request("p", ["one"]);
    const release = translation.request("p", ["two"]);
    translation.request("p", ["three"]);
    await settle();
    expect(translate.mock.calls).toEqual([["one"]]);
    release();
    answers[0]!();
    await settle();
    expect(translate.mock.calls).toEqual([["one"], ["three"]]);
  });

  it("gives texts that differ in line endings or Unicode form the same key", async () => {
    const { keyOf } = await cache();
    expect(await keyOf("en-vi", "a\r\ncafe\u0301")).toBe(await keyOf("en-vi", "a\ncaf\u00e9"));
    expect(await keyOf("en-vi", "a")).not.toBe(await keyOf("en-ja", "a"));
    expect(await keyOf("en-vi", "a")).toMatch(/^en-vi:[0-9a-f]{64}$/);
  });

  it("records each project in one entry", async () => {
    const translation = await reload();
    await translation.turnOn();
    translation.request("p", ["Hello"]);
    translation.request("q", ["Hello"]);
    await settle();
    translation.request("r", ["Hello"]);
    await settle();
    const next = await reload();
    next.request("s", ["Hello"]);
    await settle();
    const all = await entries();
    expect(all).toHaveLength(1);
    expect(all[0]!.projects.sort()).toEqual(["p", "q", "r", "s"]);
  });

  it("does not lose a project id when two tabs write", async () => {
    const { addProjects, writeEntry } = await cache();
    await Promise.all([
      writeEntry({ key: "k", text: "t", projects: ["a"] }),
      writeEntry({ key: "k", text: "t", projects: ["b"] }),
      addProjects("k", ["c"]),
    ]);
    expect((await entries())[0]!.projects.sort()).toEqual(["a", "b", "c"]);
  });

  it.each([
    ["lost", "Chạy ngay"],
    ["repeated", "Chạy [[0]] [[0]]"],
    ["added", "Chạy [[0]] [[1]]"],
    ["empty", " "],
  ])("keeps the original for a result with a placeholder that is %s", async (_, result) => {
    translate.mockResolvedValue(result);
    const translation = await reload();
    await translation.turnOn();
    translation.request("p", ["Run [[0]] now"]);
    await settle();
    translation.request("p", ["Run [[0]] now"]);
    await settle();
    expect(translation.get("Run [[0]] now")).toBeUndefined();
    expect(translate).toHaveBeenCalledTimes(1);
    expect(await entries()).toEqual([]);
  });

  it("keeps the original of a unit that fails or is too long, and goes on", async () => {
    quota = 10;
    translate.mockImplementation(async (text) => {
      if (text === "bad") throw new Error("no");
      return `vi ${text}`;
    });
    const translation = await reload();
    await translation.turnOn();
    translation.request("p", ["bad", "much too long", "good"]);
    await settle();
    expect(["bad", "much too long", "good"].map(translation.get)).toEqual([
      undefined,
      undefined,
      "vi good",
    ]);
    expect(translate).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["is missing", () => undefined],
    ["cannot open", () => ({ open: () => { throw new Error("denied"); } })],
  ])("translates in memory when IndexedDB %s", async (_, fake) => {
    vi.stubGlobal("indexedDB", fake());
    const translation = await reload();
    await translation.turnOn();
    translation.request("p", ["Hello"]);
    await vi.waitFor(() => expect(translation.get("Hello")).toBe("vi Hello"));
    await translation.clear();
    await vi.waitFor(() => expect(translation.get("Hello")).toBe("vi Hello"));
  });
});

describe("off and clear", () => {
  it("ignores a result that arrives after the feature is off", async () => {
    let arrive = (_: string) => {};
    translate.mockImplementation(() => new Promise((resolve) => (arrive = resolve)));
    const translation = await reload();
    await translation.turnOn();
    translation.request("p", ["Hello"]);
    await vi.waitFor(() => expect(translate).toHaveBeenCalled());
    translation.turnOff();
    arrive("Xin chào");
    await settle();
    expect(translation.get("Hello")).toBeUndefined();
    expect(await entries()).toEqual([]);
  });

  it("ignores a result that arrives after a clear, and translates the page again", async () => {
    const answers: ((text: string) => void)[] = [];
    translate.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    const translation = await reload();
    await translation.turnOn();
    translation.request("p", ["Hello"]);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    await translation.clear();
    answers[0]!("late");
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    expect(await entries()).toEqual([]);
    answers[1]!("Xin chào");
    await settle();
    expect((await entries()).map((entry) => entry.text)).toEqual(["Xin chào"]);
  });

  it("keeps the cache when the feature goes off, and empties it on a clear", async () => {
    const translation = await reload();
    await translation.turnOn();
    translation.request("p", ["Hello"])();
    translation.request("p", ["Hello"]);
    await settle();
    translation.turnOff();
    expect(await entries()).toHaveLength(1);
    await translation.clear();
    expect(await entries()).toEqual([]);
    expect(translate).toHaveBeenCalledTimes(1);
  });
});
