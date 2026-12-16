import { SourceButton } from "@/components/inbox/source-view";
import type { ExceptionSource } from "@/lib/server/exception-sources";

/** The file references an exception was raised from, as the mapping screen shows them: file · place, the words read, and View source. */
export function ExceptionSourceList({ src }: { src: ExceptionSource | undefined }) {
  if (!src || (!src.refs.length && !src.note)) return null;
  const shown = src.refs.slice(0, 3);
  return (
    <div className="mt-1.5 space-y-1 border-l-2 border-line pl-2 text-xs">
      {shown.map((r, i) => (
        <div key={i} className="flex items-start gap-1">
          <SourceButton s={r} className="-my-1 shrink-0" />
          <div className="min-w-0">
            <span className="text-muted">Source{r.label ? ` (${r.label})` : ""}: </span>
            <span className="font-medium text-ink">{r.fileName} · {r.where}</span>
            {r.quote && <div className="line-clamp-2 italic text-muted">&ldquo;{r.quote}&rdquo;</div>}
          </div>
        </div>
      ))}
      {src.refs.length > shown.length && <div className="text-muted">and {src.refs.length - shown.length} more</div>}
      {src.note && <div className="text-muted">{src.refs.length ? "" : "Source: "}{src.note}</div>}
    </div>
  );
}
