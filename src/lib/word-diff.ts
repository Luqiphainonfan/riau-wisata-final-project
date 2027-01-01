export type Segment = { text: string; kind: "same" | "add" | "del" }

/** Word-level difference (longest common subsequence). Falls back to a whole-value change for very long text. */
export function wordDiff(before: string, after: string): { before: Segment[]; after: Segment[] } | null {
  const a = before.split(/(\s+)/).filter(Boolean)
  const b = after.split(/(\s+)/).filter(Boolean)
  if (a.length * b.length > 4_000_000) return null
  const rows = a.length + 1
  const cols = b.length + 1
  const table = new Uint32Array(rows * cols)
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i * cols + j] = a[i] === b[j] ? table[(i + 1) * cols + j + 1] + 1 : Math.max(table[(i + 1) * cols + j], table[i * cols + j + 1])
  const left: Segment[] = []
  const right: Segment[] = []
  const push = (list: Segment[], text: string, kind: Segment["kind"]) => {
    const last = list[list.length - 1]
    if (last && last.kind === kind) last.text += text
    else list.push({ text, kind })
  }
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push(left, a[i], "same")
      push(right, b[j], "same")
      i++
      j++
    } else if (table[(i + 1) * cols + j] >= table[i * cols + j + 1]) push(left, a[i++], "del")
    else push(right, b[j++], "add")
  }
  while (i < a.length) push(left, a[i++], "del")
  while (j < b.length) push(right, b[j++], "add")
  return { before: left, after: right }
}
