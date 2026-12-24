import { deterministicString } from './deterministic-string.js';
import { removeQueryString } from '@astrojs/internal-helpers/path';
import { shorthash } from '@astrojs/runtime/_internal/server/shorthash.js';
import type { ImageTransform } from '../types.js';
import { isESMImportedImage } from './imageKind.js';

// Taken from https://github.com/rollup/rollup/blob/a8647dac0fe46c86183be8596ef7de25bc5b4e4b/src/utils/sanitizeFileName.ts
// eslint-disable-next-line no-control-regex
const INVALID_CHAR_REGEX = /[\u0000-\u001F"#$%&*+,:;<=>?[\]^`{|}\u007F]/g;

/** Pure-string replacement for `path.posix.basename` (no node: import). */
function basename(filePath: string, ext?: string): string {
	let end = filePath.length;
	while (end > 0 && filePath[end - 1] === '/') end--;
	const stripped = filePath.slice(0, end);

	const lastSlash = stripped.lastIndexOf('/');
	const base = lastSlash === -1 ? stripped : stripped.slice(lastSlash + 1);

	if (ext && base.endsWith(ext)) {
		return base.slice(0, base.length - ext.length);
	}
	return base;
}

/** Pure-string replacement for `path.posix.dirname` (no node: import). */
function dirname(filePath: string): string {
	const lastSlash = filePath.lastIndexOf('/');
	if (lastSlash === -1) return '.';
	if (lastSlash === 0) return '/';
	return filePath.slice(0, lastSlash);
}

/** Pure-string replacement for `path.posix.extname` (no node: import). */
function extname(filePath: string): string {
	const base = basename(filePath);
	const dotIndex = base.lastIndexOf('.');
	if (dotIndex <= 0) return '';
	return base.slice(dotIndex);
}

/** `decodeURIComponent` that never throws: a `%` outside a valid UTF-8 escape is kept as written. */
function safeDecodeURIComponent(uri: string): string {
	try {
		return decodeURIComponent(uri);
	} catch {
		return uri.replace(/(?:%[0-9a-fA-F]{2})+/g, decodeEscapeRun);
	}
}

function decodeEscapeRun(run: string): string {
	try {
		return decodeURIComponent(run);
	} catch {
		const escapes = run.match(/%[0-9a-fA-F]{2}/g)!;
		let decoded = '';
		for (let i = 0; i < escapes.length; ) {
			const byte = Number.parseInt(escapes[i].slice(1), 16);
			// Length of the UTF-8 sequence that `byte` leads, or 0 if it cannot lead one.
			const length =
				byte < 0x80
					? 1
					: byte >= 0xc2 && byte <= 0xdf
						? 2
						: byte >= 0xe0 && byte <= 0xef
							? 3
							: byte >= 0xf0 && byte <= 0xf4
								? 4
								: 0;
			if (length > 0 && i + length <= escapes.length) {
				try {
					decoded += decodeURIComponent(escapes.slice(i, i + length).join(''));
					i += length;
					continue;
				} catch {
					// Not a valid sequence, so the leading escape stays as written.
				}
			}
			decoded += escapes[i];
			i++;
		}
		return decoded;
	}
}

// Most filesystems limit a single path component to 255 bytes. The build also writes a
// `<filename>.json` cache metadata file next to remote images, so that suffix must fit too.
const MAX_FILENAME_BYTES = 255 - '.json'.length;
const encoder = new TextEncoder();

/** Truncates `str` to at most `maxBytes` UTF-8 bytes without splitting a character. */
function truncateToBytes(str: string, maxBytes: number): string {
	if (encoder.encode(str).length <= maxBytes) return str;
	let result = '';
	let bytes = 0;
	for (const char of str) {
		const charBytes = encoder.encode(char).length;
		if (bytes + charBytes > maxBytes) break;
		result += char;
		bytes += charBytes;
	}
	return result;
}

/**
 * Converts a file path and transformation properties into a formatted filename.
 *
 * `<prefixDirname>/<baseFilename>_<hash><outputExtension>`
 *
 * `baseFilename` is truncated when needed so that the final path component, plus a `.json`
 * suffix, fits within 255 UTF-8 bytes.
 */
export function propsToFilename(filePath: string, transform: ImageTransform, hash: string): string {
	let filename = safeDecodeURIComponent(removeQueryString(filePath));
	const ext = extname(filename);
	if (filePath.startsWith('data:')) {
		filename = shorthash(filePath);
	} else {
		filename = basename(filename, ext).replace(INVALID_CHAR_REGEX, '_');
	}
	const prefixDirname = isESMImportedImage(transform.src) ? dirname(filePath) : '';

	let outputExt = transform.format ? `.${transform.format}` : ext;
	const suffix = `_${hash}${outputExt}`;
	filename = truncateToBytes(filename, MAX_FILENAME_BYTES - encoder.encode(suffix).length);
	return `${prefixDirname}/${filename}${suffix}`;
}

/** Hashes the subset of transform properties that affect the output image. */
export function hashTransform(
	transform: ImageTransform,
	imageService: string,
	propertiesToHash: string[],
): string {
	const hashFields = propertiesToHash.reduce(
		(acc, prop) => {
			acc[prop] = transform[prop];
			return acc;
		},
		{ imageService } as Record<string, unknown>,
	);
	return shorthash(deterministicString(hashFields));
}
