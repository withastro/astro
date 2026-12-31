# Architecture Guide

Understanding Astro's internal architecture is critical for effective development. This guide covers execution contexts, rendering environments, virtual modules, and content layer architecture.

## Three Execution Contexts

Astro code runs in three distinct environments. Understanding which context your code executes in determines what APIs you can use and how to debug it.

### Context 1: Node.js (Core)

**Location**: `packages/astro/src/core/`

**When it runs**: During `astro dev`, `astro build`, and CLI commands

**Characteristics**:

- Node.js environment (but contains mixed code)
- Contains both build-time AND runtime code
- Node.js API usage should be avoided except in Vite plugins
- Powers build orchestration and dev server setup

**Note**: `core/` is not purely build-time - avoid Node.js APIs unless in Vite plugin implementations

**Examples**:

- `packages/astro/src/core/build/` → Build orchestration (mixed)
- `packages/astro/src/core/dev/` → Dev server setup (mixed)
- `packages/astro/src/cli/` → CLI commands (pure Node.js)

**Debug with**: Standard Node debugging, console.log, `node --inspect`

### Context 2: Vite SSR (Runtime Server)

**Location**: `packages/astro/src/runtime/server/`

**When it runs**: Inside Vite's SSR environment during rendering

**Characteristics**:

- Node environment BUT isolated from core
- **CANNOT use Node.js APIs** (`node:fs`, `node:path`, etc.)
- Must work in non-Node runtimes (Cloudflare Workers, Deno)
- Use `@astrojs/internal-helpers` for cross-platform utilities

**Rule**: If the file path contains `/runtime/`, absolutely NO Node.js APIs

**Examples**:

- `packages/astro/src/runtime/server/render/` → Page rendering
- Virtual modules loaded during SSR

**Debug with**: `DEBUG=astro:*` environment variable

### Context 3: Browser (Runtime Client)

**Location**: `packages/astro/src/runtime/client/`

**When it runs**: In the browser after page load

**Characteristics**:

- Browser-only environment
- CANNOT use any Node.js APIs
- Only browser-compatible code allowed
- Handles partial hydration, client-side routing

**Examples**:

- `packages/astro/src/runtime/client/idle.ts` → Idle hydration
- `packages/astro/src/runtime/client/visible.ts` → Visible hydration

**Debug with**: Browser DevTools, console.log in browser

## Request Handling & Rendering Environments

Server-side request handling is a functional core keyed off `SSRManifest` (`virtual:astro:manifest`). There are no stateful `Pipeline` or `App` god objects: behavior lives in plain handler functions that read manifest data, manifest-keyed module `WeakMap`s, a stateless `RenderEnvironment` record, and per-request `FetchState` (see `packages/astro/src/core/README.md`).

### Rendering Environments (`RenderEnvironment`)

**Location**: `packages/astro/src/core/environment/index.ts`

Environments register a stateless `RenderEnvironment` record of functions and flags per `SSRManifest` via `setEnvironment(manifest, env)`. Readers call `getEnvironment(manifest)`, which falls back to `productionEnvironment` when nothing is registered.

```
RenderEnvironment (stateless record registered per SSRManifest)
├── productionEnvironment        → Production SSR/serverless (unregistered default)
├── createRunnableEnvironment    → Dev with Vite RunnableDevEnvironment
├── createNonRunnableEnvironment → Dev with Vite NonRunnableDevEnvironment
├── createBuildEnvironment       → Build and prerendering
└── createContainerEnvironment   → Container API
```

#### 1. Production (`productionEnvironment`)

**When**: Production runtime (serverless/SSR)
**Location**: `packages/astro/src/core/environment/production.ts`
**Characteristics**:

- Unregistered default returned by `getEnvironment(manifest)`
- Derives all behavior from `SSRManifest` alone (so a bare `new FetchState(request)` works without setup)
- No build-time dependencies

#### 2. Runnable Dev (`createRunnableEnvironment`)

**When**: During `astro dev` with Vite `RunnableDevEnvironment`
**Location**: `packages/astro/src/vite-plugin-app/environment.ts` (registered in `packages/astro/src/vite-plugin-app/createAstroServerApp.ts`)
**Characteristics**:

- Captures Vite's `ModuleLoader` and `AstroSettings` in its closure at setup time
- Can import modules at runtime via Vite environment APIs and reload renderers per request
- Standard dev workflow with HMR

**Best practice**: Avoid runtime module imports when possible. Prefer Vite plugins and virtual modules so code also works in non-runnable dev.

#### 3. Non-Runnable Dev (`createNonRunnableEnvironment`)

**When**: During `astro dev` with Vite `NonRunnableDevEnvironment`
**Location**: `packages/astro/src/core/environment/dev-nonrunnable.ts` (registered in `packages/astro/src/core/app/entrypoints/virtual/dev.ts`)
**Characteristics**:

- Used by adapters whose requests run outside Vite's module runner (e.g., Cloudflare / workerd)
- No Vite `ModuleLoader` access
- Relies on Vite plugins and virtual modules

#### 4. Build / Prerender (`createBuildEnvironment`)

**When**: During `astro build` and prerendering
**Location**: `packages/astro/src/core/build/environment.ts` (registered in `packages/astro/src/entrypoints/prerender.ts`)
**Characteristics**:

- Two-phase initialization: `BuildInternals` and build options are injected after the prerender bundle is imported
- Uses `errorStrategy: 'build'` and supports rendering static `3xx.astro` redirect pages under `experimental.redirectPage`

#### 5. Container (`createContainerEnvironment`)

**When**: Using `experimental_AstroContainer`
**Location**: `packages/astro/src/container/environment.ts` (registered in `packages/astro/src/container/index.ts`)
**Characteristics**:

- Registered on a fabricated per-container manifest (never touches the ambient manifest, keeping multiple containers isolated)
- Uses a route-to-module `WeakMap` interner for programmatic rendering

### `FetchState` vs `RenderEnvironment`

**`RenderEnvironment` & owning-module `WeakMap`s**: Shared across requests (keyed by `SSRManifest`)

- `RenderEnvironment` is stateless and shared; never attach per-request mutable data to it
- Shared derived/mutable state per manifest lives in module-level `WeakMap`s (`routing/route-table.ts`, `middleware/load.ts`, `actions/load.ts`, `session/driver.ts`, `cache/provider.ts`, `render/route-cache.ts`, `logger/manifest-logger.ts`, etc.)

**`FetchState`**: Per-request state (dynamic)

- Defined in `packages/astro/src/core/fetch/fetch-state.ts` (public wrapper in `packages/astro/src/core/fetch/index.ts`)
- Holds per-request data: `Request`, URL, matched `routeData`, params, cookies, locals, response state, and lazy context providers
- Passed through plain handler functions (`handleRequest` in `packages/astro/src/core/routing/handler.ts`, middleware, pages, and error stages)
- `App` (`packages/astro/src/core/app/app.ts`) and `NodeApp` (`packages/astro/src/core/app/node.ts`) are thin compatibility facades delegating to this functional core

## Virtual Modules System

Virtual modules are a core pattern in Astro. They're "files" that don't exist on disk but are generated at build/dev time.

### Virtual Module Conventions

**Prefix**: `virtual:astro:*` for Astro-internal, `\0` prefix for Rollup-internal (Rollup convention)

**Pattern**:

1. Internal code imports `virtual:astro:something`
2. Vite plugin `resolveId` hook returns `\0virtual:astro:something`
3. Vite plugin `load` hook returns generated code

### Core Virtual Modules Registry

**File**: `packages/astro/src/virtual-modules/`

| Module                     | Purpose                                      | Source                   |
| -------------------------- | -------------------------------------------- | ------------------------ |
| `virtual:astro:routes`     | Route definitions                            | Generated from pages/    |
| `virtual:astro:manifest`   | Serialized manifest (single source of truth) | Build output             |
| `virtual:astro:pages`      | Page collections                             | Generated from pages/    |
| `virtual:astro:renderers`  | Framework renderers                          | Integration config       |
| `virtual:astro:middleware` | Middleware module                            | src/middleware.ts        |
| `virtual:astro:dev-css`    | Dev-mode CSS modules                         | Vite dev                 |
| `virtual:astro:app`        | App entrypoint (`createApp`)                 | Dev / production runtime |
| `virtual:image-service`    | Image service config                         | Config + integrations    |

**Actions Virtual Modules**:

- `virtual:astro:actions/entrypoint` → Actions entry
- `virtual:astro:actions/options` → Actions configuration

**Adapter Virtual Modules**:

- `virtual:astro:adapter-config` → Adapter configuration
- `virtual:astro:adapter-entrypoint` → Adapter entry point

### Internal Page Virtual Modules

**Prefix**: `@astro-page:*` (legacy pattern, specific to pages)

**Note**: This is an older pattern used specifically for page modules. New virtual modules should use `virtual:astro:*` instead unless there's a specific reason to deviate.

**Example**: `@astro-page:src/pages/index.astro` → Virtual module for index page

**Standard pattern for new plugins**: Use `virtual:astro:*` prefix

### Virtual Module Implementation Pattern

**Current pattern** (see `packages/astro/src/core/build/plugins/plugin-ssr.ts`):

```typescript
const VIRTUAL_MODULE_ID = 'virtual:astro:my-module';
const RESOLVED_VIRTUAL_MODULE_ID = '\0' + VIRTUAL_MODULE_ID;

// In Vite plugin
{
  name: '@astrojs/vite-plugin-my-module',
  resolveId: {
    filter: {
      id: new RegExp(`^${VIRTUAL_MODULE_ID}$`),
    },
    handler() {
      return RESOLVED_VIRTUAL_MODULE_ID;
    },
  },
  load: {
    filter: {
      id: new RegExp(`^${RESOLVED_VIRTUAL_MODULE_ID}$`),
    },
    handler() {
      return {
        code: `export default ${JSON.stringify(data)}`,
      };
    },
  },
}
```

**Pattern**: Use `filter/id/handler` structure for both `resolveId` and `load` hooks.

## Content Layer Architecture

The content layer handles content collections at build time and runtime.

### Key Components

**Location**: `packages/astro/src/content/`

| Component          | File                           | Purpose                         |
| ------------------ | ------------------------------ | ------------------------------- |
| Content Layer      | `content-layer.ts` (479 lines) | Main orchestration              |
| Data Store         | `data-store.ts`                | Read-only runtime store         |
| Mutable Data Store | `mutable-data-store.ts`        | Build-time mutable store        |
| Runtime API        | `runtime.ts`                   | `getCollection()`, `getEntry()` |
| Types Generator    | `types-generator.ts`           | TypeScript type generation      |
| Watcher            | `watcher.ts`                   | File system watching            |

### Content Layer Flow

```
Build Time:
┌─────────────┐    ┌──────────────┐    ┌────────────────┐
│   Loaders   │───▶│MutableStore  │───▶│.astro/data-    │
│(load data)  │    │(collect data)│    │store.json      │
└─────────────┘    └──────────────┘    └────────────────┘
                            │
                            ▼
                   ┌──────────────┐
                   │Types Generator│
                   └──────────────┘

Runtime:
┌────────────────┐    ┌──────────┐    ┌─────────────┐
│.astro/data-    │───▶│DataStore │───▶│Runtime API  │
│store.json      │    │(read-only)│    │(getCollection)│
└────────────────┘    └──────────┘    └─────────────┘
```

### Content Constants

**File**: `packages/astro/src/content/consts.ts`

```typescript
DATA_STORE_FILE = 'data-store.json';
COLLECTIONS_MANIFEST_FILE = 'collections/collections.json';
MODULES_IMPORTS_FILE = 'content-modules.mjs';
ASSET_IMPORTS_FILE = 'content-assets.mjs';
```

### Live Collections (Astro 5+)

**New pattern**: Fetch data at runtime rather than build time

**Configuration**: Separate from build-time collections

- Build-time: `src/content.config.ts`
- Runtime: `src/live.config.ts`

**Loader Protocol**: Loaders must implement standard interface

## Vite Plugin Architecture

**Location**: `packages/astro/src/vite-plugin-*/`

Vite plugins execute within Vite's context (similar to runtime/server).

### Build Plugins

**Location**: `packages/astro/src/core/build/plugins/` (registered in `packages/astro/src/core/build/plugins/index.ts`)

**Key Plugin Responsibilities**:

- **`plugin-component-entry`**: Proxies hydrated and `client:only` component entries to re-export only used names
- **`plugin-analyzer`**: Tracks hydrated components, `client:only` components, and scripts per page during SSR/prerender
- **`plugin-internals`**: Configures the prerender environment and records build chunks/assets in `BuildInternals`
- **`plugin-middleware`**: Handles SSR middleware emission
- **`plugin-css` / `plugin-css-target-lowering`**: Bundles and lowers CSS across environments
- **`plugin-prerender`**: Collects per-route `prerender` flags from compiled page metadata
- **`plugin-scripts`**: Bundles hoisted page scripts
- **`plugin-ssr`**: Creates SSR adapter/server entry points
- **`plugin-manifest`**: Runs as a post-build hook (`manifestBuildPostHook` in `static-build.ts`) to inject finalized manifest data into chunks containing the `MANIFEST_REPLACE` placeholder

Framework renderers are handled in `packages/vite-plugin-astro/src/internal/vite-plugin-renderers/`, and page virtual modules live in `packages/astro/src/vite-plugin-pages/`.

### Multi-Environment Build Order

Orchestrated by `viteBuild()` in `packages/astro/src/core/build/static-build.ts`:

1. **Prerender environment** runs first (static prerenderable routes)
2. **SSR environment** runs second (server runtime entry point)
3. **Client environment** runs last (consumes client inputs discovered during prerender/SSR)
4. **Post-build hooks** inject finalized manifest/content data and generate static pages

## Package Structure

### Monorepo Organization

```
packages/
├── astro/                    # Core package
│   ├── src/
│   │   ├── core/            # Node.js build/dev
│   │   ├── runtime/         # Vite SSR + browser
│   │   ├── virtual-modules/ # Virtual module sources
│   │   ├── content/         # Content layer
│   │   ├── vite-plugin-*/   # Vite plugins
│   │   └── types/           # Centralized types
│   └── test/
│       ├── fixtures/        # Test fixtures
│       ├── units/           # Unit tests (*.test.ts)
│       └── *.test.ts        # Integration tests
├── integrations/
│   ├── react/
│   ├── vue/
│   ├── svelte/
│   └── ...
└── create-astro/            # CLI scaffolding tool

examples/                     # Example projects
├── blog/
├── minimal/
└── ...
```

### Node Modules Mapping

When you see errors in `node_modules/`, map back to source:

```
ERROR in node_modules/astro/dist/core/build/index.js
        ↓
FIX in packages/astro/src/core/build/index.ts

ERROR in node_modules/@astrojs/react/index.js
        ↓
FIX in packages/integrations/react/src/index.ts
```

**Rebuild required**: Edits to source files take effect after `pnpm run build`

## Critical Constraints

For detailed constraints including Node.js API restrictions, test isolation, virtual module conventions, and more, see [constraints.md](constraints.md).

**Key points:**

- Node.js APIs forbidden in `runtime/` folders
- Tests must use unique `outDir`
- Types centralized in `src/types/`
- Virtual modules use `virtual:astro:*` prefix

## Debugging

For comprehensive debugging strategies, see [debugging.md](debugging.md).

**Quick reference by context:**

- **Core (Node.js)**: Use `DEBUG=astro:*` or `node --inspect`
- **Runtime Server**: Check `DEBUG=astro:render,astro:server`
- **Runtime Client**: Use browser DevTools
- **Content Layer**: Inspect `.astro/data-store.json`

## Further Reading

- Core README: `packages/astro/src/core/README.md`
- Build Plugins: `packages/astro/src/core/build/plugins/README.md`
- Virtual Modules: `packages/astro/src/virtual-modules/README.md`
- CONTRIBUTING.md sections on code structure
