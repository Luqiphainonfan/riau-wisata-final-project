"use client"
import { useEffect, useState } from "react"
import { FieldDescription, FieldError, FieldLabel, useField } from "@payloadcms/ui"
import type { NumberFieldClientProps } from "payload"

// Payload's stock number input parses every keystroke with parseFloat and re-renders the number, so "-", "0." and
// "-0." are erased as you type and a decimal coordinate such as -0.5333 cannot be typed (only pasted). This input
// keeps the raw text, accepts a decimal comma, and gives the form a number (or NaN while the text is not a number,
// which the field's own validate() reports instead of silently dropping the digits).
const parse = (raw: string): number | null => {
  const text = raw.trim().replace(",", ".")
  if (text === "") return null
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : Number.NaN
}

export default function CoordinateField({ path, field, readOnly, validate }: NumberFieldClientProps) {
  const { value, setValue, showError, errorMessage } = useField<number | null>({ path, validate: validate as never })
  const [text, setText] = useState(value === null || value === undefined || Number.isNaN(value) ? "" : String(value))

  // Follow outside changes (document load, reset after save) without fighting what the user is typing.
  useEffect(() => {
    const typed = parse(text)
    const same = value === typed || (value == null && typed == null) || (Number.isNaN(value as number) && Number.isNaN(typed as number))
    if (!same) setText(value === null || value === undefined ? "" : String(value))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  return (
    <div className={["field-type", "text", showError ? "error" : ""].filter(Boolean).join(" ")}>
      <FieldLabel label={field.label} localized={false} path={path} required={field.required} />
      <div className="field-type__wrap">
        <FieldError path={path} showError={showError} message={errorMessage} />
        <input
          id={`field-${path.replace(/\./g, "__")}`}
          name={path}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          disabled={readOnly}
          placeholder={typeof field.admin?.placeholder === "string" ? field.admin.placeholder : undefined}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setValue(parse(event.target.value))
          }}
        />
      </div>
      <FieldDescription description={field.admin?.description} path={path} />
    </div>
  )
}
