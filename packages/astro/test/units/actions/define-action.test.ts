import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import * as z3 from 'zod/v3';
import * as z from 'zod/v4';
import * as mini from 'zod/v4/mini';
import { ActionInputError, isInputError } from '../../../dist/actions/runtime/client.js';
import {
	ACTION_API_CONTEXT_SYMBOL,
	createDefineAction,
} from '../../../dist/actions/runtime/server.js';

const defineAction = createDefineAction(false);

function createContext() {
	return { [ACTION_API_CONTEXT_SYMBOL]: true } as any;
}

const nonZodSchema: StandardSchemaV1<{ name: string }, { name: string }> = {
	'~standard': {
		version: 1,
		vendor: 'test',
		validate: (value: any) => {
			if (typeof value?.name !== 'string') {
				return {
					issues: [
						{
							code: 'invalid_type',
							expected: 'string',
							message: 'Expected a string',
							path: ['name'],
						},
					],
				};
			}
			return { value: { name: value.name.trim() } };
		},
	},
};

describe('experimental.standardSchema', () => {
	it('requires the flag for non-Zod and Zod 3 JSON schemas', () => {
		for (const input of [nonZodSchema, z3.string()]) {
			assert.throws(() => defineAction({ input, handler: () => {} }), {
				name: 'StandardSchemaNotEnabled',
				message: /JSON action.*experimental\.standardSchema.*Zod 4/,
			});
		}
	});

	it('accepts a second copy of Zod 4 and Zod Mini by default', async () => {
		const other: typeof z = createRequire(import.meta.url)('zod/v4');
		assert.notEqual(other.core.$ZodType, z.core.$ZodType);
		for (const input of [other.string(), mini.string()]) {
			const action = defineAction({ input, handler: (value) => value });
			assert.equal((await action.call(createContext(), 'name')).data, 'name');
		}
	});

	for (const enabled of [false, true]) {
		const define = createDefineAction(enabled);
		it(`rejects Zod 3 when defining a form action with the flag ${enabled}`, () => {
			assert.throws(
				() => {
					// @ts-expect-error Form input requires Zod 4.
					define({ accept: 'form', input: z3.string(), handler: () => {} });
				},
				{ name: 'ActionsInvalidInputSchemaError', message: /Zod 4/ },
			);
		});

		for (const accept of ['json', 'form'] as const) {
			it(`runs async Zod transforms once for ${accept} with the flag ${enabled}`, async () => {
				let calls = 0;
				const input = z.object({ name: z.string().transform(async () => ++calls) });
				const action = define({ accept, input, handler: (value) => value.name });
				const form = new FormData();
				form.set('name', 'Ben');
				const result = await action.call(
					createContext(),
					accept === 'form' ? form : { name: 'Ben' },
				);
				assert.equal(result.data, 1);
				assert.equal(calls, 1);
			});
		}
	}
});

describe('defineAction with accept: json and experimental.standardSchema', () => {
	const define = createDefineAction(true);

	it('validates with a non-Zod Standard Schema validator', async () => {
		const action = define({
			input: nonZodSchema,
			handler: (input) => input.name,
		});

		const result = await action.call(createContext(), { name: '  Ben  ' });
		assert.equal(result.error, undefined);
		assert.equal(result.data, 'Ben');
	});

	it('validates JSON input with a callable Standard Schema', async () => {
		const action = define({
			input: Object.assign(() => assert.fail('Expected Standard Schema validation'), nonZodSchema),
			handler: (input) => input.name,
		});
		const result = await action.call(createContext(), { name: '  Ben  ' });
		assert.equal(result.data, 'Ben');
	});

	it('surfaces issues from a non-Zod validator as an input error', async () => {
		const action = define({
			input: nonZodSchema,
			handler: (input) => input.name,
		});

		// @ts-expect-error Deliberately invalid input.
		const result = await action.call(createContext(), { name: 42 });
		assert.ok(isInputError(result.error));
		assert.deepEqual(result.error.issues, [
			{ code: 'custom', message: 'Expected a string', path: ['name'] },
		]);
		assert.deepEqual(result.error.fields, { name: ['Expected a string'] });
	});

	it('surfaces issues from a Zod validator as an input error', async () => {
		const action = define({
			input: z.object({ name: z.string() }),
			handler: (input) => input.name,
		});

		// @ts-expect-error Deliberately invalid input.
		const result = await action.call(createContext(), { name: 42 });
		assert.ok(isInputError(result.error));
		assert.equal(result.error.issues[0].code, 'invalid_type');
		assert.deepEqual(result.error.fields, {
			name: ['Invalid input: expected string, received number'],
		});
	});

	it('throws when the input is not a Standard Schema validator', async () => {
		assert.throws(
			() =>
				define({
					// @ts-expect-error Deliberately not a schema.
					input: { name: 'string' },
					handler: (input) => input,
				}),
			/`input` of an action is not a valid schema/,
		);
	});

	it('rejects FormData', async () => {
		const action = define({
			input: nonZodSchema,
			handler: (input) => input.name,
		});

		// @ts-expect-error A JSON action does not accept FormData.
		const result = await action.call(createContext(), new FormData());
		assert.equal(result.error?.code, 'UNSUPPORTED_MEDIA_TYPE');
	});
});

describe('Form action field conversion', () => {
	function submitForm(
		input: z.ZodObject,
		fields: Record<string, string | File | (string | File)[]>,
	) {
		const formData = new FormData();
		for (const [name, value] of Object.entries(fields)) {
			for (const item of Array.isArray(value) ? value : [value]) {
				formData.append(name, item);
			}
		}
		const action = defineAction({ accept: 'form', input, handler: (data) => data });
		return action.orThrow.call(createContext(), formData);
	}

	it('preserves strings', async () => {
		const input = z.object({ name: z.string(), email: z.string() });
		const fields = { name: 'Ben', email: 'test@test.test' };
		assert.deepEqual(await submitForm(input, fields), fields);
	});

	const ageInput = z.object({ age: z.number() });

	it('converts numbers', async () => {
		assert.deepEqual(await submitForm(ageInput, { age: '25' }), { age: 25 });
	});

	it('rejects invalid numbers', async () => {
		await assert.rejects(submitForm(ageInput, { age: 'twenty-five' }), ActionInputError);
	});

	it('converts checkboxes and boolean strings', async () => {
		const input = z.object({
			checked: z.boolean(),
			unchecked: z.boolean(),
			yes: z.boolean(),
			no: z.boolean(),
		});
		const result = await submitForm(input, { checked: 'yes', yes: 'true', no: 'false' });
		assert.deepEqual(result, { checked: true, unchecked: false, yes: true, no: false });
	});

	it('leaves omitted optional fields undefined', async () => {
		const input = z.object({
			name: z.string().optional(),
			email: z.string().optional(),
			age: z.number().optional(),
		});
		const result = await submitForm(input, { name: 'Ben' });
		assert.equal(result.name, 'Ben');
		assert.equal(result.email, undefined);
		assert.equal(result.age, undefined);
	});

	it('sets omitted nullable fields to null', async () => {
		const input = z.object({
			name: z.string().nullable(),
			email: z.string().nullable(),
			age: z.number().nullable(),
		});
		assert.deepEqual(await submitForm(input, { name: 'Ben' }), {
			name: 'Ben',
			email: null,
			age: null,
		});
	});

	it('applies Zod defaults', async () => {
		const input = z.object({
			name: z.string().default('test'),
			email: z.string().default('test@test.test'),
			favoriteNumbers: z.array(z.number()).default([1, 2]),
		});
		assert.deepEqual(await submitForm(input, {}), {
			name: 'test',
			email: 'test@test.test',
			favoriteNumbers: [1, 2],
		});
	});

	it('applies defaults through chained optional and nullish schemas', async () => {
		const input = z.object({
			name: z.string().default('test').optional(),
			email: z.string().optional().nullish(),
			favoriteNumbers: z.array(z.number()).default([1, 2]).nullish().optional(),
		});
		assert.deepEqual(await submitForm(input, { email: 'test@test.test' }), {
			name: 'test',
			email: 'test@test.test',
			favoriteNumbers: [1, 2],
		});
	});

	it('preserves files', async () => {
		const file = new File([''], 'test.txt');
		const result = await submitForm(z.object({ file: z.instanceof(File) }), { file });
		assert.ok(result.file instanceof File);
	});

	it('collects repeated strings', async () => {
		const input = z.object({ contact: z.array(z.string()) });
		const contact = ['Ben', 'Jane', 'John'];
		assert.deepEqual(await submitForm(input, { contact }), { contact });
	});

	it('converts repeated numbers', async () => {
		const input = z.object({ age: z.array(z.number()) });
		assert.deepEqual(await submitForm(input, { age: ['25', '30', '35'] }), { age: [25, 30, 35] });
	});

	const flagsInput = z.object({ flags: z.array(z.boolean()) });
	for (const flags of [
		[false, true, false],
		[true, true],
		[false, false],
		[true, false, true],
	]) {
		it(`converts repeated booleans in order: ${flags.join(', ')}`, async () => {
			assert.deepEqual(await submitForm(flagsInput, { flags: flags.map(String) }), { flags });
		});
	}

	it('collects repeated files', async () => {
		const input = z.object({ files: z.array(z.instanceof(File)) });
		const files = [new File([''], 'test1.txt'), new File([''], 'test2.txt')];
		assert.deepEqual(await submitForm(input, { files }), { files });
	});

	const nested = z.object({ b: z.enum(['hoge', 'huga']), c: z.string().optional() });

	it('parses nested objects from dot notation', async () => {
		const input = z.object({ a: z.string(), bc: nested });
		const result = await submitForm(input, { a: 'hello', 'bc.b': 'hoge', 'bc.c': 'world' });
		assert.deepEqual(result, { a: 'hello', bc: { b: 'hoge', c: 'world' } });
	});

	it('parses nested objects with superRefine', async () => {
		const input = z.object({
			a: z.string(),
			bc: nested.superRefine((data, ctx) => {
				if (data.b === 'huga' && !data.c?.trim()) {
					ctx.addIssue({ code: 'custom', path: ['c'], message: 'C is required when B is huga' });
				}
			}),
		});
		const result = await submitForm(input, { a: 'hello', 'bc.b': 'huga', 'bc.c': 'test' });
		assert.deepEqual(result, { a: 'hello', bc: { b: 'huga', c: 'test' } });
	});

	it('parses deeply nested objects', async () => {
		const input = z.object({ a: z.object({ b: z.object({ c: z.string(), d: z.number() }) }) });
		const result = await submitForm(input, { 'a.b.c': 'deep', 'a.b.d': '42' });
		assert.deepEqual(result, { a: { b: { c: 'deep', d: 42 } } });
	});

	const address = z.object({ street: z.string(), city: z.string() });
	const optionalAddress = z.object({ name: z.string(), address: address.optional() });

	it('leaves an omitted optional object undefined', async () => {
		const result = await submitForm(optionalAddress, { name: 'Ben' });
		assert.equal(result.name, 'Ben');
		assert.equal(result.address, undefined);
	});

	it('sets an omitted nullable object to null', async () => {
		const input = z.object({ name: z.string(), address: address.nullable() });
		assert.deepEqual(await submitForm(input, { name: 'Ben' }), { name: 'Ben', address: null });
	});

	it('parses an optional object when its fields are present', async () => {
		const result = await submitForm(optionalAddress, {
			name: 'Ben',
			'address.street': '123 Main',
			'address.city': 'Springfield',
		});
		assert.deepEqual(result, { name: 'Ben', address: { street: '123 Main', city: 'Springfield' } });
	});

	const settingsInput = z.object({
		name: z.string(),
		settings: z.object({ theme: z.string() }).default({ theme: 'dark' }),
	});

	it('uses the default for an omitted nested object', async () => {
		const result = await submitForm(settingsInput, { name: 'Ben' });
		assert.deepEqual(result, { name: 'Ben', settings: { theme: 'dark' } });
	});

	it('overrides a nested default when its fields are present', async () => {
		const result = await submitForm(settingsInput, { name: 'Ben', 'settings.theme': 'light' });
		assert.deepEqual(result, { name: 'Ben', settings: { theme: 'light' } });
	});

	const contactInput = z.object({
		name: z.string(),
		contact: z.discriminatedUnion('type', [
			z.object({ type: z.literal('email'), email: z.string() }),
			z.object({ type: z.literal('phone'), phone: z.string() }),
		]),
	});

	for (const [type, value] of Object.entries({ email: 'ben@test.test', phone: '555-1234' })) {
		it(`parses the ${type} variant of a nested discriminated union`, async () => {
			const result = await submitForm(contactInput, {
				name: 'Ben',
				'contact.type': type,
				[`contact.${type}`]: value,
			});
			assert.deepEqual(result, { name: 'Ben', contact: { type, [type]: value } });
		});
	}

	it('preserves unknown fields with a passthrough root schema', async () => {
		const input = z.object({ expected: z.number() }).passthrough();
		const result = await submitForm(input, { expected: '42', unexpected: '42' });
		assert.deepEqual(result, { expected: 42, unexpected: '42' });
	});
});

describe('defineAction with accept: form', () => {
	it('coerces FormData with a Zod input schema', async () => {
		const action = defineAction({
			accept: 'form',
			input: z.object({
				name: z.string(),
				age: z.number(),
				newsletter: z.boolean(),
				address: z.object({ city: z.string() }),
			}),
			handler: (input) => input,
		});

		const formData = new FormData();
		formData.set('name', 'Ben');
		formData.set('age', '25');
		formData.set('newsletter', 'true');
		formData.set('address.city', 'Paris');

		const result = await action.call(createContext(), formData);
		assert.equal(result.error, undefined);
		assert.deepEqual(result.data, {
			name: 'Ben',
			age: 25,
			newsletter: true,
			address: { city: 'Paris' },
		});
	});

	it('surfaces coerced validation issues as an input error', async () => {
		const action = defineAction({
			accept: 'form',
			input: z.object({ age: z.number() }),
			handler: (input) => input,
		});

		const formData = new FormData();
		formData.set('age', 'not-a-number');

		const result = await action.call(createContext(), formData);
		assert.ok(isInputError(result.error));
		assert.ok(result.error.fields.age);
	});

	it('keeps an omitted checkbox default when a sibling field shares its prefix', async () => {
		const action = defineAction({
			accept: 'form',
			input: z.object({ notify: z.boolean().default(true), notifyEmail: z.string() }),
			handler: ({ notify }) => notify,
		});
		const formData = new FormData();
		formData.set('notifyEmail', 'person@example.test');

		assert.equal(await action.orThrow.call(createContext(), formData), true);
	});

	it('coerces an empty numeric array element to zero', async () => {
		const action = defineAction({
			accept: 'form',
			input: z.object({ scores: z.array(z.number()) }),
			handler: ({ scores }) => scores,
		});
		const formData = new FormData();
		formData.append('scores', '5');
		formData.append('scores', '');

		assert.deepEqual(await action.orThrow.call(createContext(), formData), [5, 0]);
	});

	it('passes FormData straight through when no input schema is set', async () => {
		const action = defineAction({
			accept: 'form',
			handler: (input) => input instanceof FormData,
		});

		const result = await action.call(createContext(), new FormData());
		assert.equal(result.data, true);
	});

	it('throws when the input is not a Standard Schema validator', async () => {
		assert.throws(
			() =>
				defineAction({
					accept: 'form',
					// @ts-expect-error Deliberately not a schema.
					input: { name: 'string' },
					handler: (input) => input,
				}),
			/`input` of an action is not a valid schema/,
		);
	});

	it('throws when the input schema is not a Zod schema', async () => {
		assert.throws(
			() =>
				// @ts-expect-error Form actions only accept Zod schemas.
				defineAction({
					accept: 'form',
					input: nonZodSchema,
					handler: (input) => input,
				}),
			/only supports Zod 4 schemas, but received a `test` schema/,
		);
	});

	it('rejects JSON', async () => {
		const action = defineAction({
			accept: 'form',
			handler: (input) => input,
		});

		// @ts-expect-error A form action only accepts FormData.
		const result = await action.call(createContext(), { name: 'Ben' });
		assert.equal(result.error?.code, 'UNSUPPORTED_MEDIA_TYPE');
	});
});
