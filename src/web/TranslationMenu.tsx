import { LanguagesIcon, LoaderCircleIcon, Trash2Icon } from "lucide-react";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { translation, useTranslationState, type TranslationState } from "./translation/engine.ts";

const REASON_ID = "translation-reason";

const percent = (progress: number): string => `${Math.floor(progress * 100)}%`;

/** The state in the accessible name of the button. */
function stateName(state: TranslationState): string {
  if (state.status === "on") return "Vietnamese";
  if (state.status === "failed") return "Original, the start failed";
  if (state.status !== "downloading") return "Original";
  return state.progress === null ? "Starting" : `Downloading, ${percent(state.progress)}`;
}

/** What a screen reader says by itself. It gives the progress in steps, or it would never stop. */
function announcement(state: TranslationState): string {
  if (state.status === "failed") return `Translation did not start. ${state.reason}`;
  if (state.status === "on") return "Translation is on.";
  if (state.status !== "downloading") return "";
  if (state.progress === null) return "Translation starts.";
  return `Language pack: ${percent(Math.floor(state.progress * 4) / 4)} downloaded.`;
}

/** Translate the Markdown of the page. Without the Translator API of Chrome, there is no menu. */
export function TranslationMenu() {
  const state = useTranslationState();
  useEffect(() => void translation.start(), []);
  if (state.status === "unsupported") return null;
  const failed = state.status === "failed";
  const progress = state.status === "downloading" ? state.progress : null;
  const starting = state.status === "downloading" && progress === null;
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button variant="ghost" size={progress === null ? "icon" : "default"} />}
          aria-label={`Translation: ${stateName(state)}`}
          className="relative"
        >
          <LanguagesIcon className={state.status === "on" ? "text-primary" : undefined} />
          {/* Chrome can report nothing for many seconds. The delay hides the sign in a fast start. */}
          {starting && (
            <span
              data-testid="translation-busy"
              className="absolute right-0 bottom-0 animate-in fill-mode-backwards delay-200 fade-in-0"
            >
              <LoaderCircleIcon className="size-3 animate-spin text-primary" />
            </span>
          )}
          {progress !== null && <span className="text-xs tabular-nums">{percent(progress)}</span>}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          <DropdownMenuRadioGroup
            value={state.status === "on" || state.status === "downloading" ? "vi" : "original"}
            onValueChange={(value) => {
              // Chrome accepts the download only in the click event, so do not wait for anything here.
              if (value === "vi") void translation.turnOn();
              else translation.turnOff();
            }}
          >
            <DropdownMenuRadioItem value="original" closeOnClick>
              Original
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem
              value="vi"
              closeOnClick
              aria-describedby={failed ? REASON_ID : undefined}
            >
              Vietnamese
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          {failed && (
            <p id={REASON_ID} className="px-1.5 py-1 text-xs text-destructive wrap-anywhere">
              Translation did not start. {state.reason}
            </p>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => void translation.clear()}>
            <Trash2Icon /> Clear translations
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <span role="status" className="sr-only">
        {announcement(state)}
      </span>
    </>
  );
}
