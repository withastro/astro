/** Converts an Astro slot name to the prop name a Solid component receives (`named-slot` → `namedSlot`). */
export const slotName = (str: string) =>
	str.trim().replace(/[-_]([a-z])/g, (_, w) => w.toUpperCase());
