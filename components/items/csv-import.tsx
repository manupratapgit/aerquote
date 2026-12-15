"use client";

import { useActionState, useRef } from "react";
import { Upload } from "lucide-react";
import { importItemsCsv, type ImportResult } from "@/app/(buyer)/items/actions";

export function CsvImport() {
  const [state, action, pending] = useActionState<ImportResult | null, FormData>(importItemsCsv, null);
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form ref={formRef} action={action} className="flex flex-col items-end gap-1">
      <label title="CSV or Excel (first sheet). Columns: buyer_item_code, description, category, uom_base (required); manufacturer, mpn, hsn, gst_rate (optional)">
        <input
          type="file"
          name="file"
          accept=".csv,text/csv,.xlsx"
          className="hidden"
          onChange={() => formRef.current?.requestSubmit()}
        />
        <span className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-input border border-line bg-white px-4 text-sm font-medium hover:bg-page">
          <Upload className="h-4 w-4" />
          {pending ? "Importing..." : "Import CSV or Excel"}
        </span>
      </label>
      {state && (
        <span className={state.ok ? "text-xs text-success" : "text-xs text-danger"}>
          {state.imported > 0 && `${state.imported} ${state.imported === 1 ? "item" : "items"} imported. `}
          {state.errors.join(" ")}
        </span>
      )}
    </form>
  );
}
