/**
 * Translation with the Translator API of Chrome. It runs on this computer.
 * While the feature is off, nothing here downloads, translates, or writes to the cache.
 */
import { useSyncExternalStore } from "react";
import { addProjects, clearEntries, keyOf, normalize, readEntries, writeEntry } from "./cache.ts";

/** The saved choice. */
const KEY = "atry-backlog:translate";
export const TARGET = "vi";
const LANGUAGES = { sourceLanguage: "en", targetLanguage: TARGET };
const PAIR = `${LANGUAGES.sourceLanguage}-${LANGUAGES.targetLanguage}`;

export type TranslationState =
  | { status: "unsupported" | "off" | "needs-click" | "on" }
  /** The progress is from 0 to 1. It is null until Chrome reports it. */
  | { status: "downloading"; progress: number | null }
  | { status: "failed"; reason: string };

/** The marker styles that a unit can use for its inline elements. */
export const MARKERS = [
  { make: (n: number) => `[[${n}]]`, pattern: /\[\[(\d+)\]\]/g },
  { make: (n: number) => `{{${n}}}`, pattern: /\{\{(\d+)\}\}/g },
] as const;

const markersIn = (text: string): string =>
  MARKERS.flatMap(({ pattern }) => text.match(pattern) ?? [])
    .sort()
    .join();

/** One Markdown text on the page that needs its units. */
interface Request {
  project: string;
  units: Set<string>;
}

interface Translated {
  /** "" when the browser cannot make a key. */
  key: string;
  text: string;
  projects: Set<string>;
}

export class TranslationEngine {
  private state: TranslationState = { status: "unsupported" };
  private listeners = new Set<() => void>();
  private checking?: Promise<void>;
  private translator?: Translator;
  private creating?: AbortController;
  private requests = new Set<Request>();
  private memory = new Map<string, Translated>();
  /** Units that keep the original until the page reloads. */
  private rejected = new Set<string>();
  /** Units between a request and a result, with the projects that asked. */
  private pending = new Map<string, Set<string>>();
  /** The pending units that are not in the cache, with their keys. */
  private queue = new Map<string, string>();
  private working = false;
  /** It grows when the feature goes off or the cache is cleared, so that late results are ignored. */
  private epoch = 0;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): TranslationState => this.state;

  /** The translation of a unit, when it is in memory. */
  get = (unit: string): string | undefined => this.memory.get(normalize(unit))?.text;

  /** Read what the browser can do. With a saved choice, translate when no download is necessary. */
  start(): Promise<void> {
    this.checking ??= this.check().finally(() => {
      this.checking = undefined;
    });
    return this.checking;
  }

  private async check(): Promise<void> {
    const idle = () => ["unsupported", "off", "needs-click"].includes(this.state.status);
    if (!idle()) return;
    const api = globalThis.Translator;
    let availability: TranslatorAvailability = "unavailable";
    try {
      if (api) availability = await api.availability(LANGUAGES);
    } catch {
      // The browser cannot tell, so the feature is not there.
    }
    if (!idle()) return;
    if (availability === "unavailable") return this.setState({ status: "unsupported" });
    if (localStorage.getItem(KEY) !== TARGET) return this.setState({ status: "off" });
    if (availability !== "available") return this.setState({ status: "needs-click" });
    await this.turnOn();
  }

  /** Call this in a click event, before any await. Chrome needs a user action for a download. */
  async turnOn(): Promise<void> {
    const api = globalThis.Translator;
    if (!api || this.state.status === "on" || this.state.status === "downloading") return;
    const creating = new AbortController();
    this.creating = creating;
    this.setState({ status: "downloading", progress: null });
    try {
      const translator = await api.create({
        ...LANGUAGES,
        signal: creating.signal,
        monitor: (monitor) =>
          monitor.addEventListener("downloadprogress", (event) => {
            if (this.creating !== creating) return;
            this.setState({ status: "downloading", progress: event.loaded });
          }),
      });
      if (this.creating !== creating) return translator.destroy();
      this.creating = undefined;
      this.translator = translator;
      localStorage.setItem(KEY, TARGET);
      this.setState({ status: "on" });
      this.requestAgain();
    } catch (error) {
      if (this.creating !== creating) return;
      this.creating = undefined;
      const reason = error instanceof Error && error.message;
      this.setState({ status: "failed", reason: reason || "Chrome gave no reason." });
    }
  }

  /** Show the original. The cache stays. */
  turnOff(): void {
    localStorage.removeItem(KEY);
    this.creating?.abort();
    this.creating = undefined;
    this.forgetWork();
    this.translator?.destroy();
    this.translator = undefined;
    if (this.state.status !== "unsupported") this.setState({ status: "off" });
  }

  /** Remove every translation. When the feature is on, translate what is on the page again. */
  async clear(): Promise<void> {
    this.forgetWork();
    this.memory.clear();
    this.notify();
    await clearEntries();
    this.requestAgain();
  }

  /**
   * Ask for the units of one Markdown text. Call the result when the page no longer shows them.
   * Give also the units that have a translation, because the cache records the project of each unit.
   */
  request(project: string, units: string[]): () => void {
    const request = { project, units: new Set(units.map(normalize)) };
    this.requests.add(request);
    this.enqueue(request);
    return () => {
      this.requests.delete(request);
    };
  }

  private setState(state: TranslationState): void {
    this.state = state;
    this.notify();
  }

  private notify(): void {
    for (const listener of [...this.listeners]) listener();
  }

  private forgetWork(): void {
    this.epoch++;
    this.pending.clear();
    this.queue.clear();
  }

  private requestAgain(): void {
    for (const request of this.requests) this.enqueue(request);
  }

  private isNeeded(unit: string): boolean {
    return [...this.requests].some((request) => request.units.has(unit));
  }

  private enqueue({ project, units }: Request): void {
    if (this.state.status !== "on") return;
    const added: string[] = [];
    for (const unit of units) {
      const done = this.memory.get(unit);
      const waiting = this.pending.get(unit);
      if (done) {
        if (done.projects.has(project)) continue;
        done.projects.add(project);
        if (done.key) void addProjects(done.key, [project]);
      } else if (waiting) {
        waiting.add(project);
      } else if (!this.rejected.has(unit)) {
        this.pending.set(unit, new Set([project]));
        added.push(unit);
      }
    }
    if (added.length > 0) void this.lookUp(added);
  }

  /** Read all units in one step, so that a page from the cache draws one time. */
  private async lookUp(units: string[]): Promise<void> {
    const { epoch } = this;
    const keys = await Promise.all(units.map((unit) => keyOf(PAIR, unit).catch(() => "")));
    const entries = await readEntries(keys.filter(Boolean));
    if (epoch !== this.epoch) return;
    units.forEach((unit, index) => {
      const key = keys[index]!;
      const entry = entries.get(key);
      if (!entry) {
        this.queue.set(unit, key);
        return;
      }
      const asked = this.pending.get(unit) ?? new Set();
      this.pending.delete(unit);
      const projects = new Set(entry.projects);
      const missing = [...asked].filter((project) => !projects.has(project));
      for (const project of missing) projects.add(project);
      this.memory.set(unit, { key, text: entry.text, projects });
      if (missing.length > 0) void addProjects(key, missing);
    });
    if (entries.size > 0) this.notify();
    void this.work();
  }

  /** Translate the queue. The API runs one call at a time, so send one at a time. */
  private async work(): Promise<void> {
    if (this.working) return;
    this.working = true;
    for (let next = this.next(); next; next = this.next()) await this.translate(...next);
    this.working = false;
  }

  /** Take the next unit that the page still shows. Drop the others. */
  private next(): [unit: string, key: string] | undefined {
    for (const [unit, key] of this.queue) {
      this.queue.delete(unit);
      if (this.isNeeded(unit)) return [unit, key];
      this.pending.delete(unit);
    }
    return undefined;
  }

  private async translate(unit: string, key: string): Promise<void> {
    const { epoch, translator } = this;
    if (!translator) return;
    let text: string | undefined;
    let problem = "";
    try {
      const fits =
        translator.inputQuota === Infinity ||
        (await translator.measureInputUsage(unit)) <= translator.inputQuota;
      if (epoch !== this.epoch) return;
      if (fits) text = normalize(await translator.translate(unit));
      else problem = "too long";
    } catch (error) {
      problem = String(error);
    }
    if (epoch !== this.epoch) return;
    if (text !== undefined && markersIn(text) !== markersIn(unit)) problem = "placeholder lost";
    if (text !== undefined && !text.trim()) problem = "empty result";
    const projects = this.pending.get(unit) ?? new Set();
    this.pending.delete(unit);
    if (text === undefined || problem) {
      this.rejected.add(unit);
      console.debug(`Translation kept the original (${problem}):`, unit);
      return;
    }
    this.memory.set(unit, { key, text, projects });
    if (key) void writeEntry({ key, text, projects: [...projects] });
    this.notify();
  }
}

export const translation = new TranslationEngine();

export const useTranslationState = (): TranslationState =>
  useSyncExternalStore(translation.subscribe, translation.getState);
