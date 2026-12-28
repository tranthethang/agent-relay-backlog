/** The controls above a list. Their values are in the address, so that Back and reload keep them. */
import { SearchIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { useEffect, useRef, type ReactNode } from "react";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

interface FilterInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  autoFocus?: boolean;
}

/** A text filter. "/" goes to it, as in other developer tools, and Escape clears it. */
export function FilterInput({ label, value, onChange, className, autoFocus }: FilterInputProps) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const typing = (event.target as Element).closest?.("input, select, textarea, [role=dialog]");
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || typing) return;
      event.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
  return (
    <InputGroup className={cn("min-w-0", className)}>
      <InputGroupAddon>
        <SearchIcon aria-hidden="true" />
      </InputGroupAddon>
      <InputGroupInput
        ref={input}
        aria-label={label}
        aria-keyshortcuts="/"
        placeholder={label}
        autoFocus={autoFocus}
        spellCheck={false}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && value) onChange("");
        }}
      />
      {value && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            aria-label="Clear text"
            onClick={() => {
              onChange("");
              input.current?.focus();
            }}
          >
            <XIcon />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  );
}

export interface Option {
  value: string;
  label: string;
  count?: number;
}

/** A Toggle needs a value. The address has none for the first option. */
const FIRST = "all";

interface ChoiceProps {
  label: string;
  options: Option[];
  value: string;
  onChange: (value: string) => void;
}

/** One choice out of a few, with the number of items that each one gives. */
export function FilterButtons({ label, options, value, onChange }: ChoiceProps) {
  return (
    <ToggleGroup
      aria-label={label}
      spacing={1}
      value={[value || FIRST]}
      onValueChange={([next]) => onChange(!next || next === FIRST ? "" : next)}
      className="max-w-full flex-wrap"
    >
      {options.map((option) => (
        <ToggleGroupItem
          key={option.value}
          value={option.value || FIRST}
          className="aria-pressed:bg-secondary"
        >
          {option.label}
          <span className="font-normal text-muted-foreground tabular-nums">{option.count}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

export function FilterSelect(props: ChoiceProps & { className?: string }) {
  return (
    <NativeSelect
      aria-label={props.label}
      className={props.className}
      value={props.value}
      onChange={(event) => props.onChange(event.target.value)}
    >
      {props.options.map((option) => (
        <NativeSelectOption key={option.value} value={option.value}>
          {option.label}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

export function FilterBar({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-2">{children}</div>;
}
