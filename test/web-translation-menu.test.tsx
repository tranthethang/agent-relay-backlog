// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import "./web-dom.ts";

type Create = NonNullable<typeof Translator>["create"];
let availability: TranslatorAvailability;
let create: ReturnType<typeof vi.fn<Create>>;
let report: (loaded: number) => void;
/** Finish the download that `create()` waits for. */
let finish: (error?: Error) => void;

/** Load the app again, as a page reload does. */
async function open() {
  cleanup();
  vi.resetModules();
  const { Header } = await import("../src/web/Header.tsx");
  const { translation } = await import("../src/web/translation/engine.ts");
  const none = () => {};
  render(<Header projects={[]} onAdd={none} onEdit={none} onRemove={none} />);
  await act(() => translation.start());
  return translation;
}

const button = (name: string | RegExp = /^Translation/) => screen.queryByRole("button", { name });
const item = (name: string) => screen.findByRole("menuitemradio", { name });

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  localStorage.clear();
  availability = "downloadable";
  create = vi.fn<Create>((options) => {
    options.monitor?.({
      addEventListener: (_, listener) => (report = (loaded) => listener({ loaded })),
    });
    return new Promise((resolve, reject) => {
      finish = (error) =>
        error
          ? reject(error)
          : resolve({
              inputQuota: Infinity,
              measureInputUsage: async () => 0,
              translate: async (text) => `vi ${text}`,
              destroy: () => {},
            });
    });
  });
  vi.stubGlobal("Translator", { availability: async () => availability, create });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("has no menu without the API or the language pair", async () => {
  availability = "unavailable";
  await open();
  expect(button()).toBeNull();
  vi.stubGlobal("Translator", undefined);
  await open();
  expect(button()).toBeNull();
  expect(screen.getByRole("button", { name: "Theme" })).toBeTruthy();
});

it("starts with the original and downloads after a click", async () => {
  const user = userEvent.setup();
  await open();
  await user.click(button("Translation: Original")!);
  expect((await item("Original")).getAttribute("aria-checked")).toBe("true");
  expect(create).not.toHaveBeenCalled();
  expect(screen.queryByTestId("translation-busy")).toBeNull();

  await user.click(await item("Vietnamese"));
  expect(create).toHaveBeenCalledTimes(1);
  expect(button("Translation: Starting")!.contains(screen.getByTestId("translation-busy"))).toBe(true);
  act(() => report(0.456));
  const trigger = await waitFor(() => button("Translation: Downloading, 45%")!);
  expect(trigger.textContent).toBe("45%");
  expect(screen.queryByTestId("translation-busy")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe("Language pack: 25% downloaded.");
  await act(async () => finish());
  expect(button("Translation: Vietnamese")).toBeTruthy();
  expect(create).toHaveBeenCalledTimes(1);

  availability = "available";
  await Promise.all([open(), waitFor(() => expect(create).toHaveBeenCalledTimes(2)).then(() => finish())]);
  expect(button("Translation: Vietnamese")).toBeTruthy();
});

it("shows the original as selected when a saved choice needs a click", async () => {
  localStorage.setItem("atry-backlog:translate", "vi");
  await open();
  await userEvent.click(button("Translation: Original")!);
  expect((await item("Original")).getAttribute("aria-checked")).toBe("true");
  expect(create).not.toHaveBeenCalled();
});

it("shows why the start failed", async () => {
  await open();
  await userEvent.click(button()!);
  await userEvent.click(await item("Vietnamese"));
  await act(async () => finish(new Error("Not enough space.")));
  expect(screen.getByRole("status").textContent).toContain("Not enough space.");
  await userEvent.click(button("Translation: Original, the start failed")!);
  expect((await item("Original")).getAttribute("aria-checked")).toBe("true");
  const reason = (await item("Vietnamese")).getAttribute("aria-describedby")!;
  expect(document.getElementById(reason)!.textContent).toContain("Not enough space.");
});

it("clears the translations when the feature is on and when it is off", async () => {
  const translation = await open();
  const { readEntries, writeEntry } = await import("../src/web/translation/cache.ts");
  const clear = async () => {
    await writeEntry({ key: "k", text: "t", projects: [] });
    expect((await readEntries(["k"])).size).toBe(1);
    await userEvent.click(button()!);
    await userEvent.click(await screen.findByRole("menuitem", { name: "Clear translations" }));
    await waitFor(async () => expect((await readEntries(["k"])).size).toBe(0));
  };
  await clear();
  expect(translation.getState().status).toBe("off");
  await act(async () => {
    const started = translation.turnOn();
    finish();
    await started;
  });
  await clear();
  expect(translation.getState().status).toBe("on");
});

it("works with the keyboard", async () => {
  const user = userEvent.setup();
  await open();
  act(() => button()!.focus());
  await user.keyboard("{Enter}");
  await waitFor(async () => expect(document.activeElement).toBe(await item("Original")));
  await user.keyboard("{ArrowDown}");
  await waitFor(async () => expect(document.activeElement).toBe(await item("Vietnamese")));
  await user.keyboard("{Enter}");
  expect(create).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  await waitFor(() => expect(document.activeElement).toBe(button("Translation: Vietnamese")));
});
