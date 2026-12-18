import type { StandardSchemaV1 } from '@standard-schema/spec';
import { $ZodType, safeParseAsync } from 'zod/v4/core';
import { AstroError, AstroErrorData } from '@astrojs/runtime/_internal/core/errors/index.js';
import { isStandardSchema } from '../../core/errors/standard-schema.js';

export function isZod4(schema: StandardSchemaV1): schema is $ZodType {
	return schema instanceof $ZodType && schema._zod.version.major === 4;
}

export function checkStandardSchema(schema: StandardSchemaV1, enabled: boolean, subject: string) {
	if (enabled || isZod4(schema)) return;
	const vendor = schema['~standard'].vendor;
	const name = vendor === 'valibot' ? 'Valibot' : vendor === 'arktype' ? 'ArkType' : vendor;
	throw new AstroError({
		...AstroErrorData.StandardSchemaNotEnabled,
		message: AstroErrorData.StandardSchemaNotEnabled.message(subject, name),
	});
}

export function checkCollectionSchema(
	schema: unknown,
	collection: string,
	enabled: boolean,
): asserts schema is StandardSchemaV1 {
	if (!isStandardSchema(schema)) {
		throw new AstroError({
			...AstroErrorData.InvalidCollectionSchemaError,
			message: AstroErrorData.InvalidCollectionSchemaError.message(collection),
		});
	}
	checkStandardSchema(schema, enabled, `The \`${collection}\` collection`);
}

export async function validateSchema(
	schema: StandardSchemaV1,
	data: unknown,
): Promise<StandardSchemaV1.Result<unknown>> {
	if (isZod4(schema)) {
		const result = await safeParseAsync(schema, data);
		return result.success ? { value: result.data } : { issues: result.error.issues };
	}
	return schema['~standard'].validate(data);
}
