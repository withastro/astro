import { useState } from 'preact/hooks';

export function DeferredContent() {
	const [ready, setReady] = useState(false);
	if (ready) return <div style={{ position: 'fixed', top: '40px', left: '60px' }}>Loaded content</div>;
	return <button onClick={() => setReady(true)}>Show content</button>;
}
