declare module "*.css";

/** The part of the Translator API of Chrome that the app uses. */
type TranslatorAvailability = "unavailable" | "downloadable" | "downloading" | "available";

interface TranslatorLanguages {
  sourceLanguage: string;
  targetLanguage: string;
}

interface Translator {
  readonly inputQuota: number;
  measureInputUsage(input: string): Promise<number>;
  translate(input: string): Promise<string>;
  destroy(): void;
}

declare var Translator:
  | {
      availability(languages: TranslatorLanguages): Promise<TranslatorAvailability>;
      create(
        options: TranslatorLanguages & {
          signal?: AbortSignal;
          monitor?: (monitor: {
            addEventListener(
              type: "downloadprogress",
              listener: (event: { loaded: number }) => void,
            ): void;
          }) => void;
        },
      ): Promise<Translator>;
    }
  | undefined;
