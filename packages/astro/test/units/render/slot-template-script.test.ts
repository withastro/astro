import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { experimental_AstroContainer } from '../../../dist/container/index.js';
import {
	createComponent,
	render,
	renderSlotToString,
	templateEnter,
	templateExit,
} from '../../../dist/runtime/server/index.js';
import { chunkToString } from '@astrojs/runtime/_internal/server/render/common.js';
import { createRenderInstruction } from '@astrojs/runtime/_internal/server/render/instruction.js';
import { renderSlots } from '@astrojs/runtime/_internal/server/render/slot.js';

const SCRIPT = '<script type="module">/* x */</script>';

function script() {
	return createRenderInstruction({ type: 'script', id: 'x-script', content: SCRIPT });
}

/** A slot with a script first inside a `<template>`, then again outside it. */
function slotWithTemplate(result: any) {
	return render`<template>${templateEnter(result)}<button>X</button>${script()}${templateExit(result)}</template><button>X</button>${script()}`;
}

function countOccurrences(content: string, needle: string) {
	return content.split(needle).length - 1;
}

describe('scripts inside <template> in rendered slots', () => {
	it('renders the script inside the template and after it with renderSlotToString()', async () => {
		const Page = createComponent(async (result: any) => {
			const html = await renderSlotToString(result, slotWithTemplate);
			return render`<div>${html}</div>`;
		});

		const container = await experimental_AstroContainer.create();
		const html = await container.renderToString(Page);

		assert.equal(
			html,
			`<div><template><button>X</button>${SCRIPT}</template><button>X</button>${SCRIPT}</div>`,
		);
	});

	it('surfaces the script once for framework components with renderSlots()', async () => {
		const result: any = {
			_metadata: { templateDepth: 0, renderedScripts: new Set() },
		};
		const { slotInstructions } = await renderSlots(result, { default: slotWithTemplate });

		const html = (slotInstructions ?? [])
			.map((instruction) => chunkToString(result, instruction))
			.join('');
		assert.equal(countOccurrences(html, SCRIPT), 1);
		assert.equal(result._metadata.templateDepth, 0);
	});
});
