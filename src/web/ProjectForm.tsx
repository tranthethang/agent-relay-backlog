import { useState, type FormEvent, type KeyboardEvent } from "react";
import type { ProjectFields } from "./api.ts";

interface Props {
  title: string;
  initial?: ProjectFields;
  onSubmit: (fields: ProjectFields) => Promise<void>;
  onCancel: () => void;
}

export function ProjectForm({ title, initial, onSubmit, onCancel }: Props) {
  const [name, setName] = useState(initial?.name ?? "");
  const [path, setPath] = useState(initial?.path ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSubmit({ name, path });
    } catch (failure) {
      setError((failure as Error).message);
      setBusy(false);
    }
  };
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Escape") onCancel();
  };

  return (
    <form className="panel" aria-label={title} onSubmit={submit} onKeyDown={onKeyDown}>
      <h2>{title}</h2>
      <label>
        Name
        <input autoFocus required value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label>
        Absolute path
        <input
          required
          spellCheck={false}
          placeholder="/Users/you/project"
          value={path}
          onChange={(event) => setPath(event.target.value)}
        />
      </label>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="actions">
        <button type="submit" disabled={busy}>
          Save
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
