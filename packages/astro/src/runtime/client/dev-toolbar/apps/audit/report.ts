export interface AuditReportCategory {
	code: string;
	name: string;
}

export interface AuditReportEntry {
	/** Code of the category the audit belongs to, e.g. `a11y` */
	category: string;
	/** Code of the rule, e.g. `a11y-missing-attribute` */
	code: string;
	title: string;
	message: string;
	description?: string;
	/** Tag name of the audited element */
	element: string;
	/** Source file of the audited element, with its line and column when known */
	file?: string;
}

/**
 * Returns `file` relative to the project `root`, or `file` unchanged when it is outside the root.
 */
export function toProjectRelativePath(file: string, root: string): string {
	const normalizedRoot = root.endsWith('/') ? root : `${root}/`;
	return file.startsWith(normalizedRoot) ? file.slice(normalizedRoot.length) : file;
}

/**
 * Formats audits as Markdown, grouped by category in the order of `categories`, so they can be
 * pasted into an issue, a chat or an AI assistant.
 */
export function formatAuditReport(
	entries: AuditReportEntry[],
	categories: AuditReportCategory[],
	page: string,
): string {
	const issueCount = `${entries.length} ${entries.length === 1 ? 'issue' : 'issues'}`;
	const lines = [`# Astro audit for \`${page}\``, '', `Found ${issueCount}.`];

	for (const category of categories) {
		const categoryEntries = entries.filter((entry) => entry.category === category.code);
		if (categoryEntries.length === 0) continue;

		lines.push('', `## ${category.name} (${categoryEntries.length})`);

		categoryEntries.forEach((entry, index) => {
			lines.push(
				'',
				`### ${index + 1}. ${entry.title}`,
				'',
				`- Rule: \`${entry.code}\``,
				`- Element: \`<${entry.element}>\``,
			);
			if (entry.file) lines.push(`- Location: \`${entry.file}\``);
			lines.push('', entry.message);
			if (entry.description) lines.push('', entry.description);
		});
	}

	return lines.join('\n') + '\n';
}
