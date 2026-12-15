import { AstroError, AstroErrorData } from '../core/errors/index.js';
import type { PropagationHint } from '../../types.js';
import type { AstroComponentFactory } from './render/index.js';

function baseCreateComponent(
	cb: AstroComponentFactory,
	moduleId?: string,
	propagation?: PropagationHint,
): AstroComponentFactory {
	const name = moduleId?.split('/').pop()?.replace('.astro', '') ?? '';
	// A `function` with explicit parameters avoids allocating and re-spreading a rest array on
	// every component render; `arguments.length` keeps the arity check.
	const fn = function (
		result: Parameters<AstroComponentFactory>[0],
		props: Parameters<AstroComponentFactory>[1],
		slots: Parameters<AstroComponentFactory>[2],
	) {
		if (arguments.length !== 3 || !result || typeof result !== 'object') {
			throw new AstroError({
				...AstroErrorData.InvalidComponentArgs,
				message: AstroErrorData.InvalidComponentArgs.message(name),
			});
		}
		return cb(result, props, slots);
	} as AstroComponentFactory;
	Object.defineProperty(fn, 'name', { value: name, writable: false });
	// Add a flag to this callback to mark it as an Astro component
	fn.isAstroComponentFactory = true;
	fn.moduleId = moduleId;
	fn.propagation = propagation;
	return fn;
}

interface CreateComponentOptions {
	factory: AstroComponentFactory;
	moduleId?: string;
	propagation?: PropagationHint;
}

function createComponentWithOptions(opts: CreateComponentOptions) {
	const cb = baseCreateComponent(opts.factory, opts.moduleId, opts.propagation);
	return cb;
}
// Used in creating the component. aka the main export.
export function createComponent(
	arg1: AstroComponentFactory | CreateComponentOptions,
	moduleId?: string,
	propagation?: PropagationHint,
) {
	if (typeof arg1 === 'function') {
		return baseCreateComponent(arg1, moduleId, propagation);
	} else {
		return createComponentWithOptions(arg1);
	}
}
