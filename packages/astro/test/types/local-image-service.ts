import { describe, it } from 'node:test';
import { expectTypeOf } from 'expect-type';
import { baseService, type LocalImageService } from '../../dist/assets/services/service.js';

describe('LocalImageService', () => {
	it('accepts an async parseURL that returns the awaited result of baseService.parseURL', () => {
		const parseURL = async (...args: Parameters<LocalImageService['parseURL']>) => {
			return await baseService.parseURL(...args);
		};

		expectTypeOf(parseURL).toExtend<LocalImageService['parseURL']>();
	});
});
