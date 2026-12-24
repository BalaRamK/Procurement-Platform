"use client";

import { useId, useState } from "react";

export type Person = { id: string; name: string };

/** A person box that narrows as you type, for when the list of users is long. */
export function PersonPicker({ people, onPick, label, placeholder, className = "input-base", clear = true, required }: {
  people: Person[]; onPick: (id: string) => void; label: string; placeholder?: string; className?: string;
  /** Empty the box after choosing, for adding several in a row. */
  clear?: boolean;
  required?: boolean;
}) {
  const list = useId();
  const [text, setText] = useState("");
  return (
    <>
      <input
        aria-label={label} placeholder={placeholder} className={className} list={list} autoComplete="off" required={required} value={text}
        onChange={(e) => {
          const typed = e.target.value;
          const found = people.find((p) => p.name === typed);
          setText(found && clear ? "" : typed);
          if (found || !clear) onPick(found?.id ?? "");
        }}
        // half a name is not a person
        onBlur={() => { if (!people.some((p) => p.name === text)) setText(""); }}
      />
      <datalist id={list}>{people.map((p) => <option key={p.id} value={p.name} />)}</datalist>
    </>
  );
}
