/**
 * `decodeURI` that never throws. Each valid UTF-8 escape sequence is decoded on its own, and any
 * other `%` is kept as written, which keeps a Markdown URL and its percent-encoded HTML `src`
 * decoding to the same path.
 */
export function safeDecodeURI(uri: string): string {
	try {
		return decodeURI(uri);
	} catch {
		return uri.replace(/(?:%[0-9a-fA-F]{2})+/g, decodeEscapeRun);
	}
}

function decodeEscapeRun(run: string): string {
	try {
		return decodeURI(run);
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
					decoded += decodeURI(escapes.slice(i, i + length).join(''));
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
