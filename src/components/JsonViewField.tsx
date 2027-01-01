"use client"
import { FieldDescription, FieldLabel, useField } from "@payloadcms/ui"
import type { JSONFieldClientProps } from "payload"

// Read-only JSON view. Payload's stock JSON field uses the Monaco editor, which downloads its code from a public
// CDN when first opened, so it cannot work offline. This renders the same data as plain text.
export default function JsonViewField({ path, field }: JSONFieldClientProps) {
  const { value } = useField<unknown>({ path })
  return (
    <div className="field-type">
      <FieldLabel label={field.label} path={path} />
      <pre style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: "28rem", overflow: "auto", padding: "1rem", background: "var(--theme-elevation-50)", border: "1px solid var(--theme-elevation-150)", fontSize: ".8rem" }}>
        {value === undefined || value === null ? "—" : JSON.stringify(value, null, 2)}
      </pre>
      <FieldDescription description={field.admin?.description} path={path} />
    </div>
  )
}
