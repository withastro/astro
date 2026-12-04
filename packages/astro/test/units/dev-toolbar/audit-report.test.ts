import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
	type AuditReportEntry,
	formatAuditReport,
	toProjectRelativePath,
} from '../../../dist/runtime/client/dev-toolbar/apps/audit/report.js';

const categories = [
	{ code: 'a11y', name: 'Accessibility' },
	{ code: 'perf', name: 'Performance' },
];

const perfEntry: AuditReportEntry = {
	category: 'perf',
	code: 'perf-use-image-component',
	title: 'Use the Image component',
	message: 'This image could be replaced with the `Image` component.',
	element: 'img',
	file: 'src/pages/index.astro:12:5',
};

const a11yEntry: AuditReportEntry = {
	category: 'a11y',
	code: 'a11y-missing-attribute',
	title: 'Required attribute missing.',
	message: 'The `alt` attribute is required on `img` elements.',
	description: 'See [the docs](https://example.com) for details.',
	element: 'img',
};

describe('formatAuditReport', () => {
	it('groups audits by category, in the order of the categories', () => {
		const report = formatAuditReport([perfEntry, a11yEntry], categories, '/blog/');

		assert.equal(
			report,
			[
				'# Astro audit for `/blog/`',
				'',
				'Found 2 issues.',
				'',
				'## Accessibility (1)',
				'',
				'### 1. Required attribute missing.',
				'',
				'- Rule: `a11y-missing-attribute`',
				'- Element: `<img>`',
				'',
				'The `alt` attribute is required on `img` elements.',
				'',
				'See [the docs](https://example.com) for details.',
				'',
				'## Performance (1)',
				'',
				'### 1. Use the Image component',
				'',
				'- Rule: `perf-use-image-component`',
				'- Element: `<img>`',
				'- Location: `src/pages/index.astro:12:5`',
				'',
				'This image could be replaced with the `Image` component.',
				'',
			].join('\n'),
		);
	});

	it('numbers audits within each category', () => {
		const second = { ...perfEntry, title: 'Second perf issue' };
		const report = formatAuditReport([perfEntry, second], categories, '/');

		assert.match(report, /## Performance \(2\)/);
		assert.match(report, /### 1\. Use the Image component/);
		assert.match(report, /### 2\. Second perf issue/);
		assert.doesNotMatch(report, /## Accessibility/);
	});

	it('uses the singular for a single issue', () => {
		assert.match(formatAuditReport([perfEntry], categories, '/'), /^Found 1 issue\.$/m);
	});

	it('omits the location and description when they are missing or empty', () => {
		const report = formatAuditReport(
			[{ ...a11yEntry, description: '', file: undefined }],
			categories,
			'/',
		);

		assert.doesNotMatch(report, /Location:/);
		assert.doesNotMatch(report, /See \[the docs\]/);
		assert.ok(report.endsWith('The `alt` attribute is required on `img` elements.\n'));
	});

	it('skips audits whose category is unknown', () => {
		const report = formatAuditReport([{ ...perfEntry, category: 'other' }], categories, '/');

		assert.doesNotMatch(report, /## /);
		assert.doesNotMatch(report, /perf-use-image-component/);
	});

	it('reports when there are no audits', () => {
		assert.equal(
			formatAuditReport([], categories, '/'),
			'# Astro audit for `/`\n\nFound 0 issues.\n',
		);
	});
});

describe('toProjectRelativePath', () => {
	it('makes a file inside the root relative to it', () => {
		assert.equal(
			toProjectRelativePath('/home/me/site/src/pages/index.astro:3:1', '/home/me/site/'),
			'src/pages/index.astro:3:1',
		);
	});

	it('accepts a root without a trailing slash', () => {
		assert.equal(
			toProjectRelativePath('/home/me/site/src/pages/index.astro', '/home/me/site'),
			'src/pages/index.astro',
		);
	});

	it('keeps a file outside the root unchanged', () => {
		assert.equal(
			toProjectRelativePath('/home/me/shared/Card.astro:1:1', '/home/me/site/'),
			'/home/me/shared/Card.astro:1:1',
		);
	});

	it('does not treat a sibling directory with the same prefix as inside the root', () => {
		assert.equal(
			toProjectRelativePath('/home/me/site-docs/index.astro', '/home/me/site'),
			'/home/me/site-docs/index.astro',
		);
	});
});
