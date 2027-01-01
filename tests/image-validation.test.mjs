import test from "node:test"
import assert from "node:assert/strict"
import sharp from "sharp"
import { mkdtemp, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { validateImage, MAX_IMAGE_BYTES } from "../src/lib/validate-image.ts"

for (const format of ["jpeg", "png", "webp"]) {
  test(`accepts decoded ${format} upload`, async () => {
    const data = await sharp({
      create: { width: 8, height: 8, channels: 3, background: "#abcdef" },
    }).toFormat(format).toBuffer()
    await validateImage({ data, size: data.length, mimetype: `image/${format}` })
  })
}

test("rejects spoofed, corrupt, empty, unsupported and oversized uploads", async () => {
  const png = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "#abcdef" },
  }).png().toBuffer()
  for (const file of [
    { data: Buffer.from("<script>alert(1)</script>"), size: 25, mimetype: "image/jpeg" },
    { data: png, size: png.length, mimetype: "image/jpeg" },
    { data: png.subarray(0, 40), size: 40, mimetype: "image/png" },
    { data: Buffer.alloc(0), size: 0, mimetype: "image/png" },
    { data: png, size: png.length, mimetype: "image/svg+xml" },
    { data: png, size: MAX_IMAGE_BYTES + 1, mimetype: "image/png" },
    { data: Buffer.alloc(MAX_IMAGE_BYTES + 1), size: 1, mimetype: "image/png" },
  ]) {
    await assert.rejects(validateImage(file), /valid JPEG, PNG or WebP/)
  }
})

test("accepts Payload disk-backed uploads and rejects invalid staged bytes", async () => {
  const directory = await mkdtemp(join(tmpdir(), "wisata-upload-"))
  const path = join(directory, "upload")
  const png = await sharp({
    create: { width: 8, height: 8, channels: 3, background: "#abcdef" },
  }).png().toBuffer()
  const file = {
    data: Buffer.alloc(0),
    size: png.length,
    mimetype: "image/png",
    tempFilePath: path,
  }
  try {
    await writeFile(path, png)
    await validateImage(file)
    await writeFile(path, Buffer.from("not a PNG"))
    await assert.rejects(validateImage(file), /valid JPEG, PNG or WebP/)
    await writeFile(path, Buffer.alloc(MAX_IMAGE_BYTES + 1))
    await assert.rejects(validateImage(file), /valid JPEG, PNG or WebP/)
    await rm(path)
    await assert.rejects(validateImage(file), /valid JPEG, PNG or WebP/)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test("rejects a filename extension that disagrees with the real format", async () => {
  const png = await sharp({ create: { width: 8, height: 8, channels: 3, background: "#abcdef" } }).png().toBuffer()
  await validateImage({ data: png, size: png.length, mimetype: "image/png", name: "photo.png" })
  for (const name of ["photo.jpg", "photo.jpeg", "photo.webp"])
    await assert.rejects(validateImage({ data: png, size: png.length, mimetype: "image/png", name }), /valid JPEG, PNG or WebP/)
})
