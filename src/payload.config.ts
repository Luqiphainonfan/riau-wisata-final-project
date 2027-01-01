import fs from "fs"
import path from "path"
import { buildFigmaConfig } from "@payloadcms/figma"
import { lexicalEditor } from "@payloadcms/richtext-lexical"
import { APIError, buildConfig, generateExpiredPayloadCookie, logoutOperation, type Config, type PayloadRequest } from "payload"
import { pathToFileURL } from "url"
import { mcpPlugin } from "@payloadcms/plugin-mcp"
import { en as adminLanguage } from "@payloadcms/translations/languages/en"
import { fileURLToPath } from "url"
import { Admins } from "./collections/Admins"
import { Media } from "./collections/Media"
import { Folders } from "./collections/Folders"
import { Tags } from "./collections/Tags"
import { Posts } from "./collections/Posts"
import { Activities } from "./collections/Activities"
import { Stories } from "./collections/Stories"
import { DestinationAdmins } from "./collections/DestinationAdmins"
import { DestinationSubmissions } from "./collections/DestinationSubmissions"
import { SubmissionPhotos } from "./collections/SubmissionPhotos"
import { Destinations, Regions, Categories } from "./collections/Destinations"
import { Home } from "./globals/Home"
import { acquireLoginLock, releaseLoginLock, releaseLoginLockOnError } from "./lib/login-lock"

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

// WISATA_LOCAL_MODE=true selects the offline SQLite setup. Anything else keeps
// the managed Figma configuration exactly as before.
const localMode = process.env.WISATA_LOCAL_MODE === "true"

const baseConfig: Omit<Config, "db" | "editor" | "secret"> = {
  admin: {
    user: Admins.slug,
    constrainWidth: true,
    dashboard: {
      widgets: [
        {
          slug: "tourism-overview",
          label: "Wisata Riau overview",
          Component: "/components/TourismOverview#default",
        },
      ],
      defaultLayout: [
        { widgetSlug: "tourism-overview", width: "full" },
      ],
    },
    components: {
      beforeNavLinks: ["/components/AdminDashboardLink#default"],
      afterLogin: ["/components/DestinationAdminLoginLink#default"],
    },
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
  i18n: {
    fallbackLanguage: "en",
    supportedLanguages: { en: adminLanguage },
  },
  collections: [
    Admins,
    Media,
    Folders,
    Tags,
    Posts,
    Regions,
    Categories,
    Destinations,
    Activities,
    Stories,
    DestinationAdmins,
    SubmissionPhotos,
    DestinationSubmissions,
  ],
  globals: [Home],
  localization: {
    locales: [{ code: "en", label: "English" }],
    fallback: true,
    defaultLocale: "en",
  },
  typescript: {
    outputFile: path.resolve(dirname, "payload-types.ts"),
  },
  plugins: [mcpPlugin({})],
}

async function buildLocalConfig() {
  const secret = process.env.PAYLOAD_SECRET
  if (!secret || secret.length < 16)
    throw new Error(
      "Local mode needs PAYLOAD_SECRET (16+ characters). Copy .env.local.example to .env.local and set it.",
    )
  const { sqliteAdapter } = await import("@payloadcms/db-sqlite")
  const dataDir = path.resolve(/*turbopackIgnore: true*/ process.env.LOCAL_DATA_DIR || "data")
  const databaseFile = path.resolve(
    /*turbopackIgnore: true*/ process.env.LOCAL_DATABASE_PATH ||
      path.join(dataDir, "wisata-riau.db"),
  )
  const mediaDir = path.resolve(
    /*turbopackIgnore: true*/ process.env.LOCAL_MEDIA_DIR ||
      path.join(dataDir, "media"),
  )
  fs.mkdirSync(path.dirname(/*turbopackIgnore: true*/ databaseFile), { recursive: true })
  fs.mkdirSync(/*turbopackIgnore: true*/ mediaDir, { recursive: true })
  return buildConfig({
    ...baseConfig,
    admin: {
      ...baseConfig.admin,
      importMap: { ...baseConfig.admin?.importMap, autoGenerate: false },
      // Offline: the default avatar needs no request to gravatar.com.
      avatar: "default",
    },
    collections: (baseConfig.collections ?? []).map((collection) => {
      if (collection.slug === Media.slug || collection.slug === SubmissionPhotos.slug)
        return { ...collection, upload: { ...(collection.upload as object), staticDir: mediaDir } }
      // The managed /admin/logout route redirects to a Figma SSO endpoint; local mode provides its own.
      if (collection.slug === Admins.slug)
        return {
          ...collection,
          auth: {
            // Native email/password strategy: throttle guessing and expire sessions.
            maxLoginAttempts: 5,
            lockTime: 10 * 60 * 1000,
            tokenExpiration: 2 * 60 * 60,
            cookies: {
              sameSite: "Lax" as const,
              // Opt in when the site is served over HTTPS (ADMIN_COOKIE_SECURE=true).
              secure: process.env.ADMIN_COOKIE_SECURE === "true",
            },
          },
          hooks: {
            ...collection.hooks,
            beforeChange: [
              ...(collection.hooks?.beforeChange ?? []),
              // Payload's /first-register bypasses collection access when no
              // admin exists. Accounts are provisioned only with the local
              // Node API (pnpm local:admin), never through a public web request.
              ({ data, operation, req }) => {
                if (operation === "create" && req.payloadAPI !== "local")
                  throw new APIError("Administrator accounts are created with pnpm local:admin.", 403, undefined, true)
                return data
              },
            ],
            beforeOperation: [...(collection.hooks?.beforeOperation ?? []), acquireLoginLock],
            afterOperation: [...(collection.hooks?.afterOperation ?? []), releaseLoginLock],
            afterError: [...(collection.hooks?.afterError ?? []), releaseLoginLockOnError],
            beforeDelete: [
              ...(collection.hooks?.beforeDelete ?? []),
              async ({ id, req }) => {
                if (req.user?.collection === "admins" && String(req.user.id) === String(id))
                  throw new APIError("You cannot delete the account you are signed in with.", 400, undefined, true)
                const { totalDocs } = await req.payload.count({ collection: "admins", req })
                if (totalDocs <= 1)
                  throw new APIError("The last administrator cannot be deleted.", 400, undefined, true)
              },
            ],
          },
          endpoints: [
            ...(collection.endpoints || []),
            {
              path: "/sso/logout",
              method: "get" as const,
              handler: async (req: PayloadRequest) => {
                // Remove the server-side session so a copied token stops working,
                // not only the browser cookie.
                if (req.user?.collection === "admins") {
                  try {
                    await logoutOperation({ collection: req.payload.collections.admins, req })
                  } catch {
                    // Already signed out: still clear the cookie below.
                  }
                }
                const cookie = generateExpiredPayloadCookie({
                  collectionAuthConfig: req.payload.collections.admins.config.auth,
                  cookiePrefix: req.payload.config.cookiePrefix,
                })
                return new Response(null, {
                  status: 303,
                  headers: { "Set-Cookie": cookie, Location: "/admin/login" },
                })
              },
            },
          ],
        }
      return collection
    }),
    db: sqliteAdapter({
      client: { url: pathToFileURL(/*turbopackIgnore: true*/ databaseFile).href },
    }),
    editor: lexicalEditor(),
    secret,
    typescript: { ...baseConfig.typescript, autoGenerate: false },
  })
}

export default localMode
  ? buildLocalConfig()
  : buildFigmaConfig({ ...baseConfig, figma: {} })
