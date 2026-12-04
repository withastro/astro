import { type ComponentSlots, renderSlotToString } from '../../../server/index.js';
import { renderJSX } from '../../server/jsx.js';
import { isRenderTemplateResult } from '../../server/render/astro/index.js';
import { chunkToString } from '../../server/render/index.js';
import { isRenderInstruction } from '../../server/render/instruction.js';
import { SlotString } from '../../server/render/slot.js';
import type { SSRResult } from '../../../types.js';
import { AstroError, AstroErrorData } from '../errors/index.js';

type SlotsLogger = { warn(label: null, message: string): void };

function getFunctionExpression(slot: any) {
	if (!slot) return;
	const expressions = slot?.expressions?.filter(
		(e: unknown) => isRenderInstruction(e) === false || isRenderTemplateResult(e),
	);
	if (expressions?.length !== 1) return;
	const expression = expressions[0];
	if (isRenderTemplateResult(expression)) {
		return getFunctionExpression(expression);
	}
	return expression as (...args: any[]) => any;
}

export class Slots {
	#result: SSRResult;
	#slots: ComponentSlots | null;
	#logger: SlotsLogger;

	constructor(result: SSRResult, slots: ComponentSlots | null, logger: SlotsLogger) {
		this.#result = result;
		this.#slots = slots;
		this.#logger = logger;

		if (slots) {
			for (const key of Object.keys(slots)) {
				if ((this as any)[key] !== undefined) {
					throw new AstroError({
						...AstroErrorData.ReservedSlotName,
						message: AstroErrorData.ReservedSlotName.message(key),
					});
				}
				Object.defineProperty(this, key, {
					get() {
						return true;
					},
					enumerable: true,
				});
			}
		}
	}

	public has(name: string) {
		if (!this.#slots) return false;
		return Boolean(this.#slots[name]);
	}

	public async render(name: string, args: any[] = []) {
		if (!this.#slots || !this.has(name)) return;

		const result = this.#result;
		if (!Array.isArray(args)) {
			this.#logger.warn(
				null,
				`Expected second parameter to be an array, received a ${typeof args}. If you're trying to pass an array as a single argument and getting unexpected results, make sure you're passing your array as an item of an array. Ex: Astro.slots.render('default', [["Hello", "World"]])`,
			);
		} else if (args.length > 0) {
			const slotValue = this.#slots[name];
			const component = typeof slotValue === 'function' ? await slotValue(result) : await slotValue;

			// Astro
			const expression = getFunctionExpression(component);
			if (expression) {
				const slot = async () =>
					typeof expression === 'function' ? expression(...args) : expression;
				return await renderSlotToString(result, slot).then((res) => {
					return res;
				});
			}
			// JSX
			if (typeof component === 'function') {
				return await renderJSX(result, (component as any)(...args)).then((res) =>
					res instanceof SlotString ? chunkToString(result, res) : res != null ? String(res) : res,
				);
			}
		}

		const content = await renderSlotToString(result, this.#slots[name]);
		const outHTML = chunkToString(result, content);

		return outHTML;
	}
}
