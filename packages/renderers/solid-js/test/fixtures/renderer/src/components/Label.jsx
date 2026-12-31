import { createMemo } from 'solid-js';

function Inner(props) {
	const value = createMemo(async () => props.label);
	return <span>{value()}</span>;
}

function Fragment(props) {
	return <>{props.children}</>;
}

// Renders `Inner` one level deeper when `nested`, so its hydration key gets a
// longer child id than the same component rendered directly.
export default function Label(props) {
	return props.nested ? (
		<Fragment>
			<Inner label={props.label} />
		</Fragment>
	) : (
		<Inner label={props.label} />
	);
}
