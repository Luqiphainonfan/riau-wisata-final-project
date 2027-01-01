import sharp from "sharp"
import { open } from "node:fs/promises"

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const message = "Upload a valid JPEG, PNG or WebP image no larger than 5 MB."
const formats: Record<string, string> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
}

export async function validateImage(file: {
  data: Buffer
  size: number
  mimetype: string
  name?: string
  tempFilePath?: string
}) {
  if (
    !formats[file.mimetype] ||
    file.size > MAX_IMAGE_BYTES ||
    file.data.length > MAX_IMAGE_BYTES
  ) {
    throw new Error(message)
  }
  try {
    let data = file.data
    if (file.tempFilePath) {
      // Payload can stage uploads on disk with an empty in-memory buffer.
      const handle = await open(file.tempFilePath, "r")
      try {
        const stat = await handle.stat()
        if (!stat.isFile() || !stat.size || stat.size > MAX_IMAGE_BYTES) {
          throw new Error(message)
        }
        data = await handle.readFile()
      } finally {
        await handle.close()
      }
    }
    if (!data.length || data.length > MAX_IMAGE_BYTES) throw new Error(message)
    const image = sharp(data, {
      failOn: "warning",
      limitInputPixels: 40_000_000,
    })
    const metadata = await image.metadata()
    if (
      metadata.format !== formats[file.mimetype] ||
      !metadata.width ||
      !metadata.height ||
      (metadata.pages ?? 1) > 1
    ) {
      throw new Error(message)
    }
    // The filename extension must describe the real format (no "photo.jpg" that is a PNG).
    const extension = file.name?.split(".").pop()?.toLowerCase()
    if (extension && (extension === "jpg" ? "jpeg" : extension) !== metadata.format) {
      throw new Error(message)
    }
    // Metadata alone accepts some truncated images; decode before storing.
    await image.stats()
  } catch {
    throw new Error(message)
  }
}
