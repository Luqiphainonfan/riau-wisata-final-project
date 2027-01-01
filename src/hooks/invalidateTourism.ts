import { revalidatePath, revalidateTag } from "next/cache"

type Options = { activities?: (string | null | undefined)[]; stories?: boolean }

export function invalidateTourism(
  slug?: string,
  previousSlug?: string,
  options: Options = {},
) {
  // CLI content operations have no Next request cache context.
  try {
    revalidateTag("tourism", { expire: 0 })
    revalidatePath("/")
    revalidatePath("/destinations")
    revalidatePath("/destinations/[slug]", "page")
    revalidatePath("/things-to-do")
    revalidatePath("/plan-your-trip")
    revalidatePath("/things-to-do/[slug]", "page")
    if (options.stories) revalidatePath("/stories")
    for (const value of new Set([slug, previousSlug].filter(Boolean))) {
      revalidatePath(`/destinations/${value}`)
    }
    for (const value of new Set((options.activities ?? []).filter(Boolean))) {
      revalidatePath(`/things-to-do/${value}`)
    }
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !/static generation store|incrementalCache|request scope/i.test(
        error.message,
      )
    )
      throw error
  }
}
