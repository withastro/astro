/**
 * @license
 *
 * The MIT License (MIT)
 *
 * Copyright (c) Luke Edwards <luke.edwards05@gmail.com> (https://lukeed.com)
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
 * THE SOFTWARE.
 */

import { createReadStream, realpathSync, type Stats, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';

function getContentType(file: string) {
	switch (extname(file)) {
		case '.js':
			return 'text/javascript';
		case '.html':
			return 'text/html;charset=utf-8';
		default:
			return 'application/octet-stream';
	}
}

export default function sirv(dir: string, mount: string) {
	const root = realpathSync(dir) + sep;
	const prefix = mount.endsWith('/') ? mount : mount + '/';

	return function (req: IncomingMessage, res: ServerResponse, next: () => void) {
		if (!req.url?.startsWith(prefix)) return next();

		let file: string;
		let stats: Stats;
		try {
			const pathname = decodeURIComponent(req.url.split('?', 1)[0].slice(prefix.length));
			const path = resolve(root, pathname);
			if (!path.startsWith(root)) return next();
			file = realpathSync(path);
			if (!file.startsWith(root)) return next();
			stats = statSync(file);
		} catch {
			return next();
		}
		if (!stats.isFile()) return next();

		const { size, mtime } = stats;
		const etag = `W/"${size}-${mtime.getTime()}"`;
		res.setHeader('ETag', etag);
		res.setHeader('Cache-Control', 'no-cache');
		if (req.headers['if-none-match'] === etag) {
			res.writeHead(304);
			return res.end();
		}

		let range: { start: number; end: number } | undefined;
		const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
		if (match && (match[1] || match[2])) {
			const start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]));
			const end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
			if (start > end) {
				res.writeHead(416, { 'Content-Range': `bytes */${size}` });
				return res.end();
			}
			range = { start, end };
			res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
		}

		res.writeHead(range ? 206 : 200, {
			'Accept-Ranges': 'bytes',
			'Content-Length': range ? range.end - range.start + 1 : size,
			'Content-Type': res.getHeader('Content-Type') ?? getContentType(file),
			'Last-Modified': mtime.toUTCString(),
		});
		if (req.method === 'HEAD') return res.end();

		const stream = createReadStream(file, range);
		stream.on('error', (error) => res.destroy(error));
		res.on('close', () => stream.destroy());
		stream.pipe(res);
	};
}
