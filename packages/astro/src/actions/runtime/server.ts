import type { StandardSchemaV1 } from '@standard-schema/spec';
import { stringify as devalueStringify } from 'devalue';
import * as z from 'zod/v4/core';
import { shouldAppendForwardSlash } from '../../core/build/util.js';
import { REDIRECT_STATUS_CODES } from '../../core/constants.js';
import { getFetchStateFromAPIContext } from '../../core/fetch/fetch-state.js';
import { getAction } from '../load.js';
import {
	ActionCalledFromServerError,
	ActionNotFoundError,
	ActionsInvalidInputSchemaError,
	ActionsReturnedInvalidDataError,
} from '@astrojs/runtime/_internal/core/errors/errors-data.js';
import { AstroError } from '@astrojs/runtime/_internal/core/errors/errors.js';
import { isStandardSchema } from '../../core/errors/standard-schema.js';
import { removeTrailingForwardSlash } from '../../core/path.js';
import { BodySizeLimitError, readBodyWithLimit } from '../../core/request-body.js';
import {
	checkStandardSchema,
	isZod4,
	validateSchema,
} from '../../runtime/server/standard-schema.js';
import type { APIContext } from '../../types/public/index.js';
import { ACTION_QUERY_PARAMS, ACTION_RPC_ROUTE_PATTERN } from '../consts.js';
import {
	ActionError,
	ActionInputError,
	actionResultErrorStack,
	deserializeActionResult,
} from './client.js';
import type {
	ActionAccept,
	ActionAPIContext,
	ActionClient,
	ActionHandler,
	ActionsLocals,
	ErrorInferenceObject,
	MaybePromise,
	SafeResult,
	SerializedActionResult,
} from './types.js';

export interface DefineAction {
	/**
	 * Defines an action that accepts `FormData`. With a Zod 4 schema, Astro converts
	 * the submitted fields and passes the parsed data to your handler. Omit `input`
	 * to read and validate the submitted fields in your handler.
	 *
	 * @see https://docs.astro.build/en/guides/actions/#using-validators-with-form-inputs
	 *
	 * @example
	 * ```ts
	 * import { defineAction } from 'astro:actions';
	 *
	 * export const server = {
	 * 	comment: defineAction({
	 * 		accept: 'form',
	 * 		handler: (formData) => formData.get('comment'),
	 * 	}),
	 * };
	 * ```
	 */
	<TOutput, TInputSchema extends z.$ZodType = z.$ZodType<FormData>>(params: {
		accept: 'form';
		/** A Zod 4 schema for the submitted form fields. */
		input?: TInputSchema;
		handler: ActionHandler<TInputSchema, TOutput>;
	}): ActionClient<TOutput, 'form', TInputSchema> & string;
	/**
	 * Defines an action called with JSON, the default.
	 *
	 * Pass a [Standard Schema](https://standardschema.dev/) validator as `input` to validate
	 * the payload. The handler receives the parsed output. If validation fails, Astro returns
	 * an `ActionInputError` to the caller without running the handler.
	 *
	 * @see https://docs.astro.build/en/reference/modules/astro-actions/#input-validator
	 *
	 * @example
	 * With `experimental.standardSchema` enabled, validate a subscription with Valibot:
	 * ```ts
	 * import { defineAction } from 'astro:actions';
	 * import * as v from 'valibot';
	 *
	 * export const server = {
	 * 	subscribe: defineAction({
	 * 		input: v.object({ channel: v.string() }),
	 * 		handler: ({ channel }) => channel,
	 * 	}),
	 * };
	 * ```
	 */
	<TOutput, TInputSchema extends StandardSchemaV1 | undefined = undefined>(params: {
		accept?: 'json';
		/** Validators other than Zod 4 require `experimental.standardSchema`. */
		input?: TInputSchema;
		handler: ActionHandler<TInputSchema, TOutput>;
	}): ActionClient<TOutput, 'json', TInputSchema> & string;
	/**
	 * Defines an action that resolves `accept` at runtime.
	 *
	 * @see https://docs.astro.build/en/guides/actions/
	 */
	<
		TOutput,
		TAccept extends ActionAccept | undefined,
		TInputSchema extends z.$ZodType | undefined = TAccept extends 'form'
			? z.$ZodType<FormData>
			: undefined,
	>(params: {
		accept?: TAccept;
		input?: TInputSchema;
		handler: ActionHandler<TInputSchema, TOutput>;
	}): ActionClient<TOutput, TAccept, TInputSchema> & string;
}

export function createDefineAction(standardSchema: boolean): DefineAction {
	return function defineServerAction<TOutput>({
		accept,
		input: inputSchema,
		handler,
	}: {
		input?: StandardSchemaV1;
		accept?: ActionAccept;
		handler: ActionHandler<any, TOutput>;
	}): ActionClient<TOutput, ActionAccept, any> & string {
		if (inputSchema !== undefined && !isStandardSchema(inputSchema)) throwInvalidInputSchema();
		let serverHandler: (input: unknown, context: ActionAPIContext) => Promise<Awaited<TOutput>>;
		if (accept === 'form') {
			if (inputSchema !== undefined && !isZod4(inputSchema)) {
				throwInvalidInputSchema(inputSchema['~standard'].vendor);
			}
			serverHandler = getFormServerHandler(handler, inputSchema);
		} else {
			if (inputSchema) checkStandardSchema(inputSchema, standardSchema, 'This JSON action');
			serverHandler = getJsonServerHandler(handler, inputSchema);
		}

		async function safeServerHandler(this: ActionAPIContext, unparsedInput: unknown) {
			// The ActionAPIContext should always contain the `params` property
			if (typeof this === 'function' || !isActionAPIContext(this)) {
				throw new AstroError(ActionCalledFromServerError);
			}
			return callSafely(() => serverHandler(unparsedInput, this));
		}

		Object.assign(safeServerHandler, {
			orThrow(this: ActionAPIContext, unparsedInput: unknown) {
				if (typeof this === 'function') {
					throw new AstroError(ActionCalledFromServerError);
				}
				return serverHandler(unparsedInput, this);
			},
		});

		return safeServerHandler as ActionClient<TOutput, ActionAccept, any> & string;
	};
}

function throwInvalidInputSchema(vendor?: string): never {
	throw new AstroError({
		...ActionsInvalidInputSchemaError,
		message: ActionsInvalidInputSchemaError.message(vendor),
		hint: ActionsInvalidInputSchemaError.hint(vendor),
	});
}

function getFormServerHandler<TOutput, TInputSchema extends z.$ZodType>(
	handler: ActionHandler<TInputSchema, TOutput>,
	inputSchema?: TInputSchema,
) {
	return async (unparsedInput: unknown, context: ActionAPIContext): Promise<Awaited<TOutput>> => {
		if (!(unparsedInput instanceof FormData)) {
			throw new ActionError({
				code: 'UNSUPPORTED_MEDIA_TYPE',
				message: 'This action only accepts FormData.',
			});
		}

		if (!inputSchema) return await handler(unparsedInput, context);

		const { default: createZodFormInput } = await import('@standard-community/standard-form/zod');
		const toFormInput = await createZodFormInput();
		const parsed = await z.safeParseAsync(inputSchema, toFormInput(inputSchema, unparsedInput, {}));

		if (!parsed.success) {
			throw new ActionInputError(parsed.error.issues);
		}
		return await handler(parsed.data, context);
	};
}

function getJsonServerHandler<TOutput, TInputSchema extends StandardSchemaV1>(
	handler: ActionHandler<TInputSchema, TOutput>,
	inputSchema?: TInputSchema,
) {
	return async (unparsedInput: unknown, context: ActionAPIContext): Promise<Awaited<TOutput>> => {
		if (unparsedInput instanceof FormData) {
			throw new ActionError({
				code: 'UNSUPPORTED_MEDIA_TYPE',
				message: 'This action only accepts JSON.',
			});
		}

		if (!inputSchema) return await handler(unparsedInput, context);
		const parsed = await validateSchema(inputSchema, unparsedInput);
		if (parsed.issues) {
			if (isZod4(inputSchema)) throw new ActionInputError(parsed.issues);
			// Other validators can use the same issue codes as Zod. Passing only the Standard Schema
			// fields lets ActionInputError report these issues as `custom` without guessing their origin.
			throw new ActionInputError(parsed.issues.map(({ message, path }) => ({ message, path })));
		}
		return await handler(parsed.value, context);
	};
}

interface AstroActionContext {
	/** Information about an incoming action request. */
	action?: {
		/** Whether an action was called using an RPC function or by using an HTML form action. */
		calledFrom: 'rpc' | 'form';
		/** The name of the action. Useful to track the source of an action result during a redirect. */
		name: string;
		/** Programmatically call the action to get the result. */
		handler: () => Promise<SafeResult<any, any>>;
	};
	/**
	 * Manually set the action result accessed via `getActionResult()`.
	 * Calling this function from middleware will disable Astro's own action result handling.
	 */
	setActionResult(actionName: string, actionResult: SerializedActionResult): void;
	/**
	 * Serialize an action result to stored in a cookie or session.
	 * Also used to pass a result to Astro templates via `setActionResult()`.
	 */
	serializeActionResult: typeof serializeActionResult;
	/**
	 * Deserialize an action result to access data and error objects.
	 */
	deserializeActionResult: typeof deserializeActionResult;
}

/**
 * Access information about Action requests from middleware.
 */
export function getActionContext(context: APIContext): AstroActionContext {
	const callerInfo = getCallerInfo(context);

	// Prevents action results from being handled on a rewrite.
	// Also prevents our *own* fallback middleware from running
	// if the user's middleware has already handled the result.
	const actionResultAlreadySet = Boolean((context.locals as ActionsLocals)._actionPayload);

	let action: AstroActionContext['action'] = undefined;

	if (callerInfo && context.request.method === 'POST' && !actionResultAlreadySet) {
		const { manifest } = getFetchStateFromAPIContext(context);
		// Middleware may authorize on `action.name`, so it must be exactly the name passed to
		// `getAction()` below. When the client appends a trailing slash to action paths, that
		// slash is not part of the name and is removed for both.
		const actionName = shouldAppendForwardSlash(manifest.trailingSlash, manifest.buildFormat)
			? removeTrailingForwardSlash(callerInfo.name)
			: callerInfo.name;
		action = {
			calledFrom: callerInfo.from,
			name: actionName,
			handler: async () => {
				let baseAction;
				try {
					baseAction = await getAction(manifest, actionName);
				} catch (error) {
					// Check if this is an ActionNotFoundError by comparing the name property
					// We use this approach instead of instanceof because the error might be
					// a different instance of the AstroError class depending on the environment
					if (
						error instanceof Error &&
						'name' in error &&
						typeof error.name === 'string' &&
						error.name === ActionNotFoundError.name
					) {
						return { data: undefined, error: new ActionError({ code: 'NOT_FOUND' }) };
					}
					// decodeURIComponent in getAction throws URIError for malformed
					// percent-encoded action names (e.g. a lone "%").
					if (error instanceof URIError) {
						return { data: undefined, error: new ActionError({ code: 'NOT_FOUND' }) };
					}
					throw error;
				}

				const bodySizeLimit = manifest.actionBodySizeLimit;
				let input;
				try {
					input = await parseRequestBody(context.request, bodySizeLimit);
				} catch (e) {
					if (e instanceof ActionError) {
						return { data: undefined, error: e };
					}
					if (e instanceof TypeError) {
						return { data: undefined, error: new ActionError({ code: 'UNSUPPORTED_MEDIA_TYPE' }) };
					}
					if (e instanceof SyntaxError) {
						return {
							data: undefined,
							error: new ActionError({ code: 'BAD_REQUEST', message: 'Invalid JSON request body' }),
						};
					}
					throw e;
				}

				const omitKeys = ['props', 'getActionResult', 'callAction', 'redirect'];

				// Clones the context, preserving accessors and methods but omitting
				// the properties that are not needed in the action handler.
				const actionAPIContext = Object.create(
					Object.getPrototypeOf(context),
					Object.fromEntries(
						Object.entries(Object.getOwnPropertyDescriptors(context)).filter(
							([key]) => !omitKeys.includes(key),
						),
					),
				);

				Reflect.set(actionAPIContext, ACTION_API_CONTEXT_SYMBOL, true);
				const handler = baseAction.bind(actionAPIContext satisfies ActionAPIContext);
				return handler(input);
			},
		};
	}

	function setActionResult(actionName: string, actionResult: SerializedActionResult) {
		(context.locals as ActionsLocals)._actionPayload = {
			actionResult,
			actionName,
		};
	}
	return {
		action,
		setActionResult,
		serializeActionResult,
		deserializeActionResult,
	};
}

function getCallerInfo(ctx: APIContext) {
	if (ctx.routePattern === ACTION_RPC_ROUTE_PATTERN) {
		// Read the name from the path as sent, which keeps the client's encoding of each key.
		// `ctx.url.pathname` is decoded and partly re-encoded during routing, so it would not
		// match the only encoding `getAction()` accepts.
		const pathname = new URL(ctx.request.url).pathname;
		return { from: 'rpc', name: pathname.replace(/^.*\/_actions\//, '') } as const;
	}
	const queryParam = ctx.url.searchParams.get(ACTION_QUERY_PARAMS.actionName);
	if (queryParam) {
		return { from: 'form', name: queryParam } as const;
	}
	return undefined;
}

async function parseRequestBody(request: Request, bodySizeLimit: number) {
	const contentType = request.headers.get('content-type');
	const contentLengthHeader = request.headers.get('content-length');
	const contentLength = contentLengthHeader ? Number.parseInt(contentLengthHeader, 10) : undefined;
	const hasContentLength = typeof contentLength === 'number' && Number.isFinite(contentLength);

	if (!contentType) return undefined;
	if (hasContentLength && contentLength > bodySizeLimit) {
		throw new ActionError({
			code: 'CONTENT_TOO_LARGE',
			message: `Request body exceeds ${bodySizeLimit} bytes`,
		});
	}
	try {
		if (hasContentType(contentType, formContentTypes)) {
			if (!hasContentLength) {
				const body = await readBodyWithLimit(request.clone(), bodySizeLimit);
				const formRequest = new Request(request.url, {
					method: request.method,
					headers: request.headers,
					body: toArrayBuffer(body),
				});
				return await formRequest.formData();
			}
			return await request.clone().formData();
		}
		if (hasContentType(contentType, ['application/json'])) {
			if (contentLength === 0) return undefined;
			if (!hasContentLength) {
				const body = await readBodyWithLimit(request.clone(), bodySizeLimit);
				if (body.byteLength === 0) return undefined;
				return JSON.parse(new TextDecoder().decode(body));
			}
			return await request.clone().json();
		}
	} catch (e) {
		if (e instanceof BodySizeLimitError) {
			throw new ActionError({
				code: 'CONTENT_TOO_LARGE',
				message: `Request body exceeds ${bodySizeLimit} bytes`,
			});
		}
		throw e;
	}
	throw new TypeError('Unsupported content type');
}

export const ACTION_API_CONTEXT_SYMBOL = Symbol.for('astro.actionAPIContext');

const formContentTypes = ['application/x-www-form-urlencoded', 'multipart/form-data'];

function hasContentType(contentType: string, expected: string[]) {
	// Split off parameters like charset or boundary
	// https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Content-Type#content-type_in_html_forms
	const type = contentType.split(';')[0].toLowerCase();

	return expected.some((t) => type === t);
}

function isActionAPIContext(ctx: ActionAPIContext): boolean {
	const symbol = Reflect.get(ctx, ACTION_API_CONTEXT_SYMBOL);
	return symbol === true;
}

async function callSafely<TOutput>(
	handler: () => MaybePromise<TOutput>,
): Promise<SafeResult<ErrorInferenceObject, TOutput>> {
	try {
		const data = await handler();
		return { data, error: undefined };
	} catch (e) {
		if (e instanceof ActionError) {
			return { data: undefined, error: e };
		}
		return {
			data: undefined,
			error: new ActionError({
				message: e instanceof Error ? e.message : 'Unknown error',
				code: 'INTERNAL_SERVER_ERROR',
			}),
		};
	}
}

export function serializeActionResult(res: SafeResult<any, any>): SerializedActionResult {
	if (res.error) {
		if (import.meta.env?.DEV) {
			actionResultErrorStack.set(res.error.stack);
		}

		let body: Record<string, any>;
		if (res.error instanceof ActionInputError) {
			body = {
				type: res.error.type,
				issues: res.error.issues,
				fields: res.error.fields,
			};
		} else {
			body = {
				...res.error,
				message: res.error.message,
			};
		}

		return {
			type: 'error',
			status: res.error.status,
			contentType: 'application/json',
			body: JSON.stringify(body),
		};
	}
	if (res.data === undefined) {
		return {
			type: 'empty',
			status: 204,
		};
	}
	let body;
	try {
		body = devalueStringify(res.data, {
			// Add support for URL objects
			URL: (value) => value instanceof URL && value.href,
		});
	} catch (e) {
		let hint = ActionsReturnedInvalidDataError.hint;
		if (res.data instanceof Response) {
			hint = REDIRECT_STATUS_CODES.includes(res.data.status as any)
				? 'If you need to redirect when the action succeeds, trigger a redirect where the action is called. See the Actions guide for server and client redirect examples: https://docs.astro.build/en/guides/actions.'
				: 'If you need to return a Response object, try using a server endpoint instead. See https://docs.astro.build/en/guides/endpoints/#server-endpoints-api-routes';
		}
		throw new AstroError({
			...ActionsReturnedInvalidDataError,
			message: ActionsReturnedInvalidDataError.message(String(e)),
			hint,
		});
	}
	return {
		type: 'data',
		status: 200,
		contentType: 'application/json+devalue',
		body,
	};
}
function toArrayBuffer(buffer: Uint8Array): ArrayBuffer {
	const copy = new Uint8Array(buffer.byteLength);
	copy.set(buffer);
	return copy.buffer;
}
