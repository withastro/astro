import { FORBIDDEN_PATH_KEYS } from '@astrojs/internal-helpers/object';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import { ActionNotFoundError } from '@astrojs/runtime/_internal/core/errors/errors-data.js';
import { AstroError } from '@astrojs/runtime/_internal/core/errors/index.js';
import { createAsyncManifestMemo } from '../core/manifest/memo.js';
import type { SSRActions, SSRManifest } from '../types/public/internal.js';
import { NOOP_ACTIONS_MOD } from './noop-actions.js';
import { encodeActionPathKey } from './runtime/client.js';
import type { ActionAccept, ActionClient } from './runtime/types.js';

const actionsMemo = createAsyncManifestMemo(async (manifest) =>
	manifest.actions ? await manifest.actions() : NOOP_ACTIONS_MOD,
);

/** Resolves the actions module from the manifest (a no-op module when none). */
export function getActions(manifest: SSRManifest): Promise<SSRActions> {
	return actionsMemo.get(manifest);
}

/**
 * Clears the cached actions so they are re-resolved on the next request.
 * Called via HMR when action files change during development.
 */
export function clearActions(manifest: SSRManifest): void {
	actionsMemo.invalidate(manifest);
}

/**
 * Looks up a single action handler by its dot-separated path.
 *
 * Each key of `path` must be encoded exactly as {@link encodeActionPathKey} encodes it.
 *
 * @throws {AstroError} `ActionNotFoundError` when no action exists at `path`, or when `path`
 *   is not in that exact encoding.
 * @throws {URIError} when a key is not valid percent-encoding.
 */
export async function getAction(
	manifest: SSRManifest,
	path: string,
): Promise<ActionClient<unknown, ActionAccept, StandardSchemaV1>> {
	const pathKeys = path.split('.').map((key) => decodeURIComponent(key));
	// Accepting only one spelling per action keeps `getActionContext().action.name`, which
	// middleware may authorize on, naming the action that actually runs. Otherwise
	// `%2561dmin` would be checked as `%61dmin` and run `admin` (GHSA-3285-4h5r-3q5x).
	if (pathKeys.map(encodeActionPathKey).join('.') !== path) {
		throw new AstroError({
			...ActionNotFoundError,
			message: ActionNotFoundError.message(path),
		});
	}
	let { server } = await getActions(manifest);

	if (!server || !(typeof server === 'object')) {
		throw new TypeError(
			`Expected \`server\` export in actions file to be an object. Received ${typeof server}.`,
		);
	}

	for (const key of pathKeys) {
		// An action is a leaf: once resolved to a function, its own properties
		// are not part of the action namespace and cannot be traversed further.
		if (typeof server === 'function') {
			throw new AstroError({
				...ActionNotFoundError,
				message: ActionNotFoundError.message(pathKeys.join('.')),
			});
		}
		if (FORBIDDEN_PATH_KEYS.has(key)) {
			throw new AstroError({
				...ActionNotFoundError,
				message: ActionNotFoundError.message(pathKeys.join('.')),
			});
		}
		if (!Object.hasOwn(server, key)) {
			throw new AstroError({
				...ActionNotFoundError,
				message: ActionNotFoundError.message(pathKeys.join('.')),
			});
		}
		// @ts-expect-error we are doing a recursion... it's ugly
		server = server[key];
	}
	if (typeof server !== 'function') {
		throw new TypeError(
			`Expected handler for action ${pathKeys.join('.')} to be a function. Received ${typeof server}.`,
		);
	}
	return server;
}
