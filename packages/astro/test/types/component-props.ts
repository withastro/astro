/// <reference path="../../astro-jsx.d.ts" />
import { describe, it } from 'node:test';
import { expectTypeOf } from 'expect-type';
import type { ComponentProps } from '../../types.js';

// The shape `@vue/content-mapper` gives a `.vue` import: a constructor whose instance has `$props`.
declare const VueComponent: new (...args: any[]) => { $props: { readonly name: string } };

type ManagedAttributes<C> = astroHTML.JSX.LibraryManagedAttributes<C, any>;

describe('Vue component props', () => {
	it('types JSX props from the instance $props, with HTML attributes', () => {
		type Props = ManagedAttributes<typeof VueComponent>;

		expectTypeOf<{ name: string }>().toExtend<Props>();
		expectTypeOf<{ name: string; id: string; class: string }>().toExtend<Props>();
		expectTypeOf<{ name: number }>().not.toExtend<Props>();
		expectTypeOf<{}>().not.toExtend<Props>();
	});

	it('supports ComponentProps', () => {
		type Props = ComponentProps<typeof VueComponent>;

		expectTypeOf<Props['name']>().toEqualTypeOf<string>();
		expectTypeOf<{ name: string; id: string }>().toExtend<Props>();
		expectTypeOf<{ name: number }>().not.toExtend<Props>();
	});

	it('keeps function components unchanged', () => {
		const Component = (_props: { title: string }) => null;

		expectTypeOf<ManagedAttributes<typeof Component>>().toBeAny();
		expectTypeOf<ComponentProps<typeof Component>>().toEqualTypeOf<{ title: string }>();
	});
});
