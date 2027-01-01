# Initial import setup notes

The imported project has not received a managed Payload environment ID. The
default `buildFigmaConfig` path therefore fails with:

`Environment ID could not be resolved. Set FIGMA_EID or initialize the project.`

Bootstrap preview uses the repository's existing SQLite mode only while
`FIGMA_EID` is unavailable. Managed mode remains the default as soon as the
platform supplies that variable.

`figma make verify-bootstrap` and `figma make verify-deploy` pass. The required
platform-provided `.figma/make/deploy-preview` script is preserved unchanged,
but `figma make verify-deploy-preview` cannot complete until the project is
initialized with the managed Payload backend because its exact-script contract
does not permit the bootstrap fallback.
