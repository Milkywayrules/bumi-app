import { useId } from "react";
import { Icon } from "./icon.tsx";

type Props = {
  label: string;
  help?: string;
  error?: string | undefined;
  /** Such as "image/*,application/pdf". A phone then also offers its camera. */
  accept: string;
  /** Words on the button, before and after a file is chosen. */
  choose: string;
  change: string;
  file: File | null;
  onChange: (file: File | null) => void;
};

/** One file. The button of the browser speaks its own language and is small, so ours covers it. */
export function FileField({ label, help, error, accept, choose, change, file, onChange }: Props) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <span id={`${id}-label`} className="font-semibold">
        {label}
      </span>
      <label className="flex min-h-12 cursor-pointer items-center gap-2 rounded-control border border-line bg-raised px-3.5 py-2 hover:bg-sunken has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus">
        <input
          type="file"
          accept={accept}
          aria-labelledby={`${id}-label ${id}-chosen`}
          aria-describedby={[help && `${id}-help`, error && `${id}-error`].filter(Boolean).join(" ")}
          aria-invalid={Boolean(error)}
          className="sr-only"
          // Without a new choice it reports nothing, and then the old file stays.
          onChange={({ target }) => target.files?.[0] && onChange(target.files[0])}
        />
        <Icon name="clip" />
        <span id={`${id}-chosen`} className="min-w-0 flex-1 wrap-anywhere">
          {file ? file.name : choose}
        </span>
        {file && (
          <span aria-hidden="true" className="font-bold">
            {change}
          </span>
        )}
      </label>
      {help && (
        <p id={`${id}-help`} className="text-ink-quiet">
          {help}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="flex items-start gap-1.5 font-semibold text-late">
          <Icon name="alert" className="mt-0.5 size-[1.1em]" />
          {error}
        </p>
      )}
    </div>
  );
}
