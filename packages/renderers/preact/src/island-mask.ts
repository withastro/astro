import { Component, type ComponentChildren, h, type VNode } from 'preact';

type MaskId = number | string;
type Mask = [MaskId, number];
type MaskOwner = { _mask?: Mask; __m?: Mask };

type IslandMaskProps = { mask: Mask; children?: ComponentChildren };

// Preact >= 11.3 reads the useId mask from the owning component instance rather than the vnode,
// and expects `mask[0]` to already contain the `P` prefix.
class IslandMask extends Component<IslandMaskProps> {
	constructor(props: IslandMaskProps) {
		super(props);
		(this as MaskOwner)._mask = props.mask;
		(this as MaskOwner).__m = props.mask;
	}

	render() {
		return this.props.children;
	}
}

/**
 * Seeds a per-island `useId` mask so that IDs generated in different islands don't collide.
 * Returns the vnode to render in place of `vNode`.
 */
export function withIslandMask(vNode: VNode<any>, maskId: MaskId): VNode<any> {
	// Preact's useId derives IDs from an internal mask (`_mask`/`__m`). Astro renders each
	// island as a separate root, so without seeding a unique mask per island, multiple
	// islands generate colliding IDs. Preact <= 11.2 reads the mask from the root vnode and
	// prepends `P`; Preact >= 11.3 reads it from the IslandMask instance.
	// Tracked upstream: https://github.com/preactjs/preact/issues/3781
	// See https://github.com/withastro/astro/issues/19018
	const mask: Mask = [maskId, 0];
	(vNode as VNode<any> & MaskOwner)._mask = mask;
	(vNode as VNode<any> & MaskOwner).__m = mask;
	return h(IslandMask, { mask: [`P${maskId}`, 0] }, vNode);
}
