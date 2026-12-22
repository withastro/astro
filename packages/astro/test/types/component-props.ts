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

	it('prefers declared props over HTML attributes with the same name', () => {
		type Row = new () => { $props: { readonly id: number; title?: string[] } };
		type Attributes = ManagedAttributes<Row>;
		type Props = ComponentProps<Row>;

		expectTypeOf<Attributes['id']>().toEqualTypeOf<number>();
		expectTypeOf<Props['id']>().toEqualTypeOf<number>();
		expectTypeOf<{ id: number; title: string[]; lang: string }>().toExtend<Attributes>();
		expectTypeOf<{ id: number; title: string[]; lang: string }>().toExtend<Props>();
	});

	it('adds HTML attributes to each variant of a Vue prop union', () => {
		type Variant = new () => {
			$props: { kind: 'note'; title: string[] } | { kind: 'row'; id: number };
		};
		type Row = { kind: 'row'; id: number; lang: string };
		type Note = { kind: 'note'; title: string[] };

		expectTypeOf<Row>().toExtend<ManagedAttributes<Variant>>();
		expectTypeOf<Note>().toExtend<ComponentProps<Variant>>();
		expectTypeOf<{ kind: 'row'; id: string }>().not.toExtend<ManagedAttributes<Variant>>();
	});

	it('keeps function components unchanged', () => {
		const Component = (_props: { title: string }) => null;

		expectTypeOf<ManagedAttributes<typeof Component>>().toBeAny();
		expectTypeOf<ComponentProps<typeof Component>>().toEqualTypeOf<{ title: string }>();
	});
});
