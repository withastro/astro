import { Component, type ComponentChild, h } from 'preact';

class IslandRoot extends Component<{ id: number | string }> {
	_mask: [string, number] = [`P${this.props.id}`, 0];
	__m = this._mask;

	render() {
		return this.props.children;
	}
}

export function createIslandRoot(child: ComponentChild, id: number | string) {
	const root = h(IslandRoot, { id }, child);
	// Preact versions before 11.3 read the useId mask from the vnode.
	// Tracked upstream: https://github.com/preactjs/preact/issues/3781
	const mask: [number | string, number] = [id, 0];
	return Object.assign(root, { _mask: mask, __m: mask });
}
